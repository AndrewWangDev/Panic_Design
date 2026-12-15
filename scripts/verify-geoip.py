"""Validate generated offline DB-IP City Lite shards, coverage, attribution, and asset limits.

Usage:
  python scripts/verify-geoip.py [--geoip-dir public/geoip] [--public-dir public] [--mmdb path/to/file.mmdb] [--check-attribution]
"""
from __future__ import annotations

import argparse
import gzip
import ipaddress
import json
import math
import re
import struct
import sys
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Iterable, Sequence

REPO_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_GEOIP_DIR = REPO_ROOT / "public" / "geoip"
DEFAULT_PUBLIC_DIR = REPO_ROOT / "public"

# Cloudflare Workers Static Assets hard limits and conservative safety guardrails
CLOUDFLARE_MAX_ASSET_BYTES = 25 * 1024 * 1024  # 25 MiB per file (all plans)
CLOUDFLARE_FREE_MAX_ASSETS = 20_000            # 20,000 files per Worker version (Free plan)
MAX_GEOIP_FILES = 10_000
MAX_PUBLIC_ASSETS = 15_000                     # Leave >= 5,000 slots for Next.js static assets
MAX_SHARD_COMPRESSED_BYTES = 5 * 1024 * 1024   # 5 MiB guardrail per compressed shard
MAX_PREFIXES_JSON_BYTES = 1 * 1024 * 1024      # 1 MiB guardrail for bundled prefixes.json
MIN_TOTAL_SHARD_BYTES = 10 * 1024 * 1024       # 10 MiB lower bound for full DB-IP City Lite
MAX_TOTAL_SHARD_BYTES = 150 * 1024 * 1024      # 150 MiB upper bound

MIN_IPV4_SHARDS = 150
MIN_IPV6_SHARDS = 500
MIN_IPV4_RANGES = 500_000
MIN_IPV6_RANGES = 500_000

SHARD_NAME_RE = re.compile(r"^v([46])-([0-9a-f]{2,})\.bin$")
PREFIX_KEY_RE = re.compile(r"^v([46])-([0-9a-f]{2,})$")
LICENSE_SOURCE_RE = re.compile(
    r"^Source:\s+DB-IP IP to City Lite,\s+"
    r"(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{4})$",
    re.MULTILINE,
)

MONTH_NAME_TO_NUMBER = {
    "January": 1,
    "February": 2,
    "March": 3,
    "April": 4,
    "May": 5,
    "June": 6,
    "July": 7,
    "August": 8,
    "September": 9,
    "October": 10,
    "November": 11,
    "December": 12,
}

DEFAULT_IPV4_PROBES = ("1.1.1.1", "8.8.8.8", "104.21.59.19")
DEFAULT_IPV6_PROBES = ("2606:4700:4700::1111", "2400:3200::1")


@dataclass(frozen=True)
class ValidationThresholds:
    min_ipv4_shards: int = MIN_IPV4_SHARDS
    min_ipv6_shards: int = MIN_IPV6_SHARDS
    min_ipv4_ranges: int = MIN_IPV4_RANGES
    min_ipv6_ranges: int = MIN_IPV6_RANGES
    min_total_shard_bytes: int = MIN_TOTAL_SHARD_BYTES
    max_total_shard_bytes: int = MAX_TOTAL_SHARD_BYTES
    max_shard_compressed_bytes: int = MAX_SHARD_COMPRESSED_BYTES
    max_geoip_files: int = MAX_GEOIP_FILES
    max_public_assets: int = MAX_PUBLIC_ASSETS
    ipv4_probes: tuple[str, ...] = DEFAULT_IPV4_PROBES
    ipv6_probes: tuple[str, ...] = DEFAULT_IPV6_PROBES
    require_alias_consistency: bool = True


@dataclass
class VerificationSummary:
    ipv4Shards: int
    ipv6Shards: int
    totalShards: int
    ipv4Ranges: int
    ipv6Ranges: int
    subdividedPrefixes: int
    totalShardBytes: int
    largestShard: str
    largestShardBytes: int
    maxUncompressedShardBytes: int
    geoipFileCount: int
    totalPublicAssetCount: int
    differentialIpv4Checked: int = 0
    differentialIpv6Checked: int = 0
    differentialGapsChecked: int = 0


def is_valid_coords(lon: object, lat: object) -> bool:
    if not (isinstance(lon, (int, float)) and isinstance(lat, (int, float))):
        return False
    if not (math.isfinite(lon) and math.isfinite(lat)):
        return False
    if abs(lon) > 180 or abs(lat) > 90:
        return False
    return (lon, lat) != (0, 0)


def normalize_geo_address(ip_literal: str) -> bytes | None:
    """Mirror src/lib/security.ts geoAddress() normalization."""
    cleaned = ip_literal.strip()
    if cleaned.startswith("[") and cleaned.endswith("]"):
        cleaned = cleaned[1:-1]
    try:
        addr = ipaddress.ip_address(cleaned)
    except ValueError:
        return None
    if addr.version == 4:
        return addr.packed
    raw = addr.packed
    words = struct.unpack(">8H", raw)
    if all(w == 0 for w in words[:5]) and words[5] in (0, 0xFFFF):
        return raw[12:16]
    if words[0] == 0x2002:
        return raw[2:6]
    if words[0] == 0x2001 and words[1] == 0:
        return raw[4:8]
    return raw


def select_shard_key(address: bytes, subdivided: set[str]) -> str:
    hex_addr = address.hex()
    version = 4 if len(address) == 4 else 6
    shard = f"v{version}-{hex_addr[:2]}"
    for idx in range(2, len(hex_addr)):
        if shard not in subdivided:
            break
        shard += hex_addr[idx]
    return shard


def lookup_in_buffer(buf: bytes, address: bytes) -> tuple[float, float] | None:
    width = len(address)
    stride = 2 * width + 16
    if len(buf) == 0 or len(buf) % stride != 0:
        return None
    low = 0
    high = (len(buf) // stride) - 1
    while low <= high:
        mid = (low + high) // 2
        offset = mid * stride
        start = buf[offset:offset + width]
        if address < start:
            high = mid - 1
        elif address > buf[offset + width:offset + 2 * width]:
            low = mid + 1
        else:
            lon, lat = struct.unpack_from(">dd", buf, offset + 2 * width)
            return (lon, lat) if is_valid_coords(lon, lat) else None
    return None


class ShardReader:
    def __init__(self, geoip_dir: Path, subdivided: set[str], max_cache: int = 32):
        self.geoip_dir = geoip_dir
        self.subdivided = subdivided
        self.max_cache = max_cache
        self._cache: dict[str, bytes | None] = {}

    def _load(self, shard_key: str) -> bytes | None:
        if shard_key in self._cache:
            return self._cache[shard_key]
        path = self.geoip_dir / f"{shard_key}.bin"
        if not path.is_file():
            data = None
        else:
            data = gzip.decompress(path.read_bytes())
        if len(self._cache) >= self.max_cache:
            self._cache.pop(next(iter(self._cache)))
        self._cache[shard_key] = data
        return data

    def lookup(self, ip_literal: str) -> tuple[float, float] | None:
        address = normalize_geo_address(ip_literal)
        if address is None:
            return None
        shard_key = select_shard_key(address, self.subdivided)
        buf = self._load(shard_key)
        if buf is None:
            return None
        return lookup_in_buffer(buf, address)


def extract_mmdb_coords(record: object) -> tuple[float, float] | None:
    if not isinstance(record, dict):
        return None
    location = record.get("location")
    if not isinstance(location, dict):
        return None
    lon = location.get("longitude")
    lat = location.get("latitude")
    if not is_valid_coords(lon, lat):
        return None
    return (float(lon), float(lat))


def _prefix_bounds(version: int, hex_prefix: str) -> tuple[int, int]:
    total_bits = 32 if version == 4 else 128
    shift = total_bits - len(hex_prefix) * 4
    if shift < 0:
        raise ValueError(f"Prefix {hex_prefix!r} exceeds IPv{version} address width")
    prefix_int = int(hex_prefix, 16)
    low = prefix_int << shift
    high = ((prefix_int + 1) << shift) - 1
    return low, high


def verify_attribution_and_metadata(
    geoip_dir: Path,
    *,
    ipv4_shards: int,
    ipv6_shards: int,
    total_shards: int,
    subdivided_count: int,
    total_shard_bytes: int,
    largest_shard: str,
    largest_shard_bytes: int,
) -> None:
    license_path = geoip_dir / "LICENSE.txt"
    if not license_path.is_file():
        raise ValueError(f"Missing attribution file: {license_path}")
    license_text = license_path.read_text(encoding="utf-8")
    required_fragments = (
        "IP Geolocation by DB-IP (https://db-ip.com)",
        "https://db-ip.com/db/download/ip-to-city-lite",
        "Creative Commons Attribution 4.0 International (CC BY 4.0)",
        "https://creativecommons.org/licenses/by/4.0/",
    )
    for fragment in required_fragments:
        if fragment not in license_text:
            raise ValueError(f"LICENSE.txt is missing required CC BY 4.0 attribution text: {fragment!r}")
    source_match = LICENSE_SOURCE_RE.search(license_text)
    if not source_match:
        raise ValueError("LICENSE.txt is missing a valid 'Source: DB-IP IP to City Lite, <Month YYYY>' line")
    license_label = f"{source_match.group(1)} {source_match.group(2)}"
    license_release = f"{source_match.group(2)}-{MONTH_NAME_TO_NUMBER[source_match.group(1)]:02d}"

    metadata_path = geoip_dir / "metadata.json"
    if metadata_path.is_file():
        meta = json.loads(metadata_path.read_text(encoding="utf-8"))
        if not isinstance(meta, dict):
            raise ValueError("metadata.json must be a JSON object")
        if meta.get("license") != "CC BY 4.0":
            raise ValueError(f"metadata.json license must be 'CC BY 4.0', got {meta.get('license')!r}")
        if meta.get("release") != license_release:
            raise ValueError(
                f"metadata.json release ({meta.get('release')!r}) does not match LICENSE.txt ({license_release!r})"
            )
        if meta.get("releaseLabel") != license_label:
            raise ValueError(
                f"metadata.json releaseLabel ({meta.get('releaseLabel')!r}) "
                f"does not match LICENSE.txt ({license_label!r})"
            )
        expected_stats = {
            "ipv4Shards": ipv4_shards,
            "ipv6Shards": ipv6_shards,
            "totalShards": total_shards,
            "subdividedPrefixes": subdivided_count,
            "totalShardBytes": total_shard_bytes,
            "largestShard": largest_shard,
            "largestShardBytes": largest_shard_bytes,
        }
        for key, expected_val in expected_stats.items():
            if meta.get(key) != expected_val:
                raise ValueError(
                    f"metadata.json field {key!r} mismatch: expected {expected_val!r}, got {meta.get(key)!r}"
                )


def verify_mmdb_differential(
    geoip_dir: Path,
    subdivided: set[str],
    mmdb_path: Path,
    sample_stride: int = 250,
    extra_probes: Sequence[str] = (),
) -> tuple[int, int, int]:
    import maxminddb

    reader_shards = ShardReader(geoip_dir, subdivided)
    ipv4_checked = 0
    ipv6_checked = 0
    gaps_checked = 0

    with maxminddb.open_database(str(mmdb_path)) as db:
        if db.metadata().database_type != "DBIP-City-Lite":
            raise ValueError(f"Expected DBIP-City-Lite MMDB, got {db.metadata().database_type!r}")

        def assert_match(ip_str: str) -> None:
            expected = extract_mmdb_coords(db.get(ip_str))
            actual = reader_shards.lookup(ip_str)
            if actual != expected:
                raise ValueError(
                    f"Differential mismatch for {ip_str}: expected {expected!r} from MMDB, got {actual!r} from shards"
                )

        for probe in extra_probes:
            assert_match(probe)
            if ":" in probe:
                ipv6_checked += 1
            else:
                ipv4_checked += 1

        prev_v4_end: int | None = None
        prev_v6_end: int | None = None

        for idx, (network, record) in enumerate(db):
            first = int(network.network_address)
            last = first + (1 << (network.max_prefixlen - network.prefixlen)) - 1
            coords = extract_mmdb_coords(record)

            if network.version == 4:
                has_gap = prev_v4_end is not None and first > prev_v4_end + 1
                gap_ip = str(ipaddress.IPv4Address(prev_v4_end + 1)) if has_gap else None
                prev_v4_end = last
            else:
                has_gap = prev_v6_end is not None and first > prev_v6_end + 1
                gap_ip = str(ipaddress.IPv6Address(prev_v6_end + 1)) if has_gap else None
                prev_v6_end = last

            if idx % sample_stride != 0 and coords is not None and not has_gap:
                continue
            if idx % sample_stride != 0 and coords is None and idx % (sample_stride * 4) != 0:
                continue

            ip_cls = ipaddress.IPv4Address if network.version == 4 else ipaddress.IPv6Address
            sample_ints = [first]
            if last > first:
                sample_ints.append(last)
            if last - first > 2:
                sample_ints.append((first + last) // 2)

            for addr_int in sample_ints:
                ip_str = str(ip_cls(addr_int))
                assert_match(ip_str)
                if network.version == 4:
                    ipv4_checked += 1
                else:
                    ipv6_checked += 1

            if gap_ip is not None and (idx % sample_stride == 0 or gaps_checked < 50):
                assert_match(gap_ip)
                gaps_checked += 1

    if ipv4_checked == 0 or ipv6_checked == 0:
        raise ValueError(f"Insufficient differential coverage: ipv4={ipv4_checked}, ipv6={ipv6_checked}")
    return ipv4_checked, ipv6_checked, gaps_checked


def verify_geoip_dir(
    geoip_dir: Path = DEFAULT_GEOIP_DIR,
    *,
    public_dir: Path | None = DEFAULT_PUBLIC_DIR,
    mmdb_path: Path | None = None,
    sample_stride: int = 250,
    check_attribution: bool = False,
    thresholds: ValidationThresholds = ValidationThresholds(),
) -> VerificationSummary:
    geoip_dir = geoip_dir.resolve()
    if not geoip_dir.is_dir():
        raise ValueError(f"GeoIP directory does not exist: {geoip_dir}")

    prefixes_path = geoip_dir / "prefixes.json"
    if not prefixes_path.is_file():
        raise ValueError(f"Missing prefixes.json in {geoip_dir}")
    prefixes_size = prefixes_path.stat().st_size
    if prefixes_size > MAX_PREFIXES_JSON_BYTES:
        raise ValueError(f"prefixes.json exceeds limit ({prefixes_size} > {MAX_PREFIXES_JSON_BYTES} bytes)")

    prefixes_raw = json.loads(prefixes_path.read_text(encoding="utf-8"))
    if not isinstance(prefixes_raw, list) or not all(isinstance(p, str) for p in prefixes_raw):
        raise ValueError("prefixes.json must be a JSON array of strings")
    subdivided_set: set[str] = set()
    for prefix_key in prefixes_raw:
        if not PREFIX_KEY_RE.match(prefix_key):
            raise ValueError(f"Invalid prefix key in prefixes.json: {prefix_key!r}")
        if prefix_key in subdivided_set:
            raise ValueError(f"Duplicate prefix key in prefixes.json: {prefix_key!r}")
        subdivided_set.add(prefix_key)

    geoip_files = [p for p in geoip_dir.iterdir() if p.is_file() and not p.name.startswith(".")]
    if len(geoip_files) > thresholds.max_geoip_files:
        raise ValueError(
            f"GeoIP file count {len(geoip_files)} exceeds guardrail {thresholds.max_geoip_files}"
        )

    shard_paths = sorted(p for p in geoip_files if p.suffix == ".bin")
    if not shard_paths:
        raise ValueError(f"No .bin shard files found in {geoip_dir}")

    shard_keys: set[str] = set()
    ipv4_shards = 0
    ipv6_shards = 0
    ipv4_ranges = 0
    ipv6_ranges = 0
    total_shard_bytes = 0
    largest_shard = ""
    largest_shard_bytes = 0
    max_uncompressed_bytes = 0

    for shard_path in shard_paths:
        match = SHARD_NAME_RE.match(shard_path.name)
        if not match:
            raise ValueError(f"Unexpected shard filename: {shard_path.name}")
        version = int(match.group(1))
        hex_prefix = match.group(2)
        shard_key = f"v{version}-{hex_prefix}"
        if shard_key in subdivided_set:
            raise ValueError(f"Shard {shard_path.name} conflicts with subdivided prefix {shard_key!r}")
        shard_keys.add(shard_key)

        compressed_bytes = shard_path.stat().st_size
        if compressed_bytes == 0:
            raise ValueError(f"Empty shard file: {shard_path.name}")
        if compressed_bytes > CLOUDFLARE_MAX_ASSET_BYTES:
            raise ValueError(
                f"Shard {shard_path.name} ({compressed_bytes} bytes) exceeds Cloudflare 25 MiB asset limit"
            )
        if compressed_bytes > thresholds.max_shard_compressed_bytes:
            raise ValueError(
                f"Shard {shard_path.name} ({compressed_bytes} bytes) exceeds guardrail "
                f"({thresholds.max_shard_compressed_bytes} bytes)"
            )
        total_shard_bytes += compressed_bytes
        if compressed_bytes > largest_shard_bytes:
            largest_shard = shard_path.name
            largest_shard_bytes = compressed_bytes

        try:
            raw = gzip.decompress(shard_path.read_bytes())
        except Exception as exc:
            raise ValueError(f"Failed to gzip-decompress {shard_path.name}: {exc}") from exc

        if len(raw) == 0:
            raise ValueError(f"Decompressed shard {shard_path.name} is empty")
        if len(raw) > max_uncompressed_bytes:
            max_uncompressed_bytes = len(raw)

        width = 4 if version == 4 else 16
        stride = 2 * width + 16
        if len(raw) % stride != 0:
            raise ValueError(
                f"Decompressed shard {shard_path.name} length {len(raw)} is not a multiple of stride {stride}"
            )

        prefix_low, prefix_high = _prefix_bounds(version, hex_prefix)
        prev_end = -1
        record_count = 0
        for start_bytes, end_bytes, lon, lat in struct.iter_unpack(f">{width}s{width}sdd", raw):
            start_int = int.from_bytes(start_bytes, "big")
            end_int = int.from_bytes(end_bytes, "big")
            if start_int > end_int:
                raise ValueError(f"Inverted range in {shard_path.name}: {start_int} > {end_int}")
            if start_int <= prev_end:
                raise ValueError(f"Overlapping or unsorted range in {shard_path.name}: {start_int} <= {prev_end}")
            if start_int < prefix_low or end_int > prefix_high:
                raise ValueError(
                    f"Range [{start_int}, {end_int}] in {shard_path.name} escapes prefix bounds "
                    f"[{prefix_low}, {prefix_high}]"
                )
            if not is_valid_coords(lon, lat):
                raise ValueError(f"Invalid coordinates ({lon}, {lat}) in {shard_path.name}")
            prev_end = end_int
            record_count += 1

        if version == 4:
            ipv4_shards += 1
            ipv4_ranges += record_count
        else:
            ipv6_shards += 1
            ipv6_ranges += record_count

    # Verify prefix hierarchy consistency (no orphan subdivided prefixes, no overlapping shard ancestors)
    all_keys = shard_keys | subdivided_set
    for prefix_key in subdivided_set:
        has_child = any(k.startswith(prefix_key) and len(k) > len(prefix_key) for k in all_keys)
        if not has_child:
            raise ValueError(f"Subdivided prefix {prefix_key!r} has no child shards")

    for shard_key in shard_keys:
        version_prefix, hex_prefix = shard_key.split("-", 1)
        for length in range(2, len(hex_prefix)):
            ancestor = f"{version_prefix}-{hex_prefix[:length]}"
            if ancestor in shard_keys:
                raise ValueError(f"Overlapping shard hierarchy: both {ancestor}.bin and {shard_key}.bin exist")
            if ancestor not in subdivided_set:
                raise ValueError(f"Missing intermediate subdivided prefix {ancestor!r} for {shard_key}.bin")

    # Coverage thresholds
    if ipv4_shards < thresholds.min_ipv4_shards:
        raise ValueError(f"IPv4 shard count {ipv4_shards} is below minimum {thresholds.min_ipv4_shards}")
    if ipv6_shards < thresholds.min_ipv6_shards:
        raise ValueError(f"IPv6 shard count {ipv6_shards} is below minimum {thresholds.min_ipv6_shards}")
    if ipv4_ranges < thresholds.min_ipv4_ranges:
        raise ValueError(f"IPv4 range count {ipv4_ranges} is below minimum {thresholds.min_ipv4_ranges}")
    if ipv6_ranges < thresholds.min_ipv6_ranges:
        raise ValueError(f"IPv6 range count {ipv6_ranges} is below minimum {thresholds.min_ipv6_ranges}")
    if total_shard_bytes < thresholds.min_total_shard_bytes:
        raise ValueError(
            f"Total compressed shard bytes {total_shard_bytes} is below minimum {thresholds.min_total_shard_bytes}"
        )
    if total_shard_bytes > thresholds.max_total_shard_bytes:
        raise ValueError(
            f"Total compressed shard bytes {total_shard_bytes} exceeds maximum {thresholds.max_total_shard_bytes}"
        )

    # Cloudflare Workers total static asset count & single-file size checks
    total_public_assets = len(geoip_files)
    if public_dir is not None and public_dir.is_dir():
        public_resolved = public_dir.resolve()
        existing_geoip_dir = (public_resolved / "geoip").resolve()
        non_geoip_files = []
        for path in public_resolved.rglob("*"):
            if not path.is_file() or path.name.startswith("."):
                continue
            try:
                path.resolve().relative_to(existing_geoip_dir)
                continue
            except ValueError:
                pass
            size = path.stat().st_size
            if size > CLOUDFLARE_MAX_ASSET_BYTES:
                raise ValueError(f"Public asset {path} ({size} bytes) exceeds Cloudflare 25 MiB limit")
            non_geoip_files.append(path)
        total_public_assets = len(non_geoip_files) + len(geoip_files)
        if total_public_assets > thresholds.max_public_assets:
            raise ValueError(
                f"Projected public asset count {total_public_assets} exceeds guardrail "
                f"{thresholds.max_public_assets} (Cloudflare Free Plan limit: {CLOUDFLARE_FREE_MAX_ASSETS})"
            )

    # Probe lookups for real-world IPv4/IPv6 reachability and IPv4-in-IPv6 alias equivalence
    shard_reader = ShardReader(geoip_dir, subdivided_set)
    for ip in thresholds.ipv4_probes:
        if shard_reader.lookup(ip) is None:
            raise ValueError(f"Probe IPv4 address {ip} failed to resolve to valid coordinates")
    for ip in thresholds.ipv6_probes:
        if shard_reader.lookup(ip) is None:
            raise ValueError(f"Probe IPv6 address {ip} failed to resolve to valid coordinates")
    if thresholds.require_alias_consistency and "104.21.59.19" in thresholds.ipv4_probes:
        v4_coords = shard_reader.lookup("104.21.59.19")
        mapped_coords = shard_reader.lookup("::ffff:104.21.59.19")
        six_to_four_coords = shard_reader.lookup("2002:6815:3b13::")
        if v4_coords is None or mapped_coords != v4_coords or six_to_four_coords != v4_coords:
            raise ValueError(
                f"IPv4 alias lookup mismatch: v4={v4_coords}, mapped={mapped_coords}, 6to4={six_to_four_coords}"
            )

    if check_attribution:
        verify_attribution_and_metadata(
            geoip_dir,
            ipv4_shards=ipv4_shards,
            ipv6_shards=ipv6_shards,
            total_shards=len(shard_paths),
            subdivided_count=len(subdivided_set),
            total_shard_bytes=total_shard_bytes,
            largest_shard=largest_shard,
            largest_shard_bytes=largest_shard_bytes,
        )

    diff_v4 = 0
    diff_v6 = 0
    diff_gaps = 0
    if mmdb_path is not None:
        extra_probes: Iterable[str] = (*thresholds.ipv4_probes, *thresholds.ipv6_probes)
        diff_v4, diff_v6, diff_gaps = verify_mmdb_differential(
            geoip_dir,
            subdivided_set,
            mmdb_path,
            sample_stride=sample_stride,
            extra_probes=tuple(extra_probes),
        )

    return VerificationSummary(
        ipv4Shards=ipv4_shards,
        ipv6Shards=ipv6_shards,
        totalShards=len(shard_paths),
        ipv4Ranges=ipv4_ranges,
        ipv6Ranges=ipv6_ranges,
        subdividedPrefixes=len(subdivided_set),
        totalShardBytes=total_shard_bytes,
        largestShard=largest_shard,
        largestShardBytes=largest_shard_bytes,
        maxUncompressedShardBytes=max_uncompressed_bytes,
        geoipFileCount=len(geoip_files),
        totalPublicAssetCount=total_public_assets,
        differentialIpv4Checked=diff_v4,
        differentialIpv6Checked=diff_v6,
        differentialGapsChecked=diff_gaps,
    )


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--geoip-dir", type=Path, default=DEFAULT_GEOIP_DIR)
    parser.add_argument("--public-dir", type=Path, default=DEFAULT_PUBLIC_DIR)
    parser.add_argument("--mmdb", type=Path, default=None)
    parser.add_argument("--sample-stride", type=int, default=250)
    parser.add_argument("--check-attribution", action="store_true")
    parser.add_argument("--json-summary", type=Path, default=None)
    args = parser.parse_args()

    summary = verify_geoip_dir(
        args.geoip_dir,
        public_dir=args.public_dir,
        mmdb_path=args.mmdb,
        sample_stride=args.sample_stride,
        check_attribution=args.check_attribution,
    )
    summary_dict = asdict(summary)
    if args.json_summary is not None:
        args.json_summary.write_text(json.dumps(summary_dict, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(summary_dict, indent=2))
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:
        print(f"GeoIP verification failed: {exc}", file=sys.stderr)
        raise SystemExit(1)

"""Download, verify, regenerate, and atomically update DB-IP City Lite shards.

Usage:
  python scripts/update-geoip.py [--release YYYY-MM] [--force] [--github-output PATH] [--summary-markdown PATH]
"""
from __future__ import annotations

import argparse
import calendar
import gzip
import hashlib
import importlib.util
import json
import os
import re
import shutil
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass
from pathlib import Path

SCRIPTS_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPTS_DIR.parent
DEFAULT_GEOIP_DIR = REPO_ROOT / "public" / "geoip"
DEFAULT_PUBLIC_DIR = REPO_ROOT / "public"

DBIP_DOWNLOAD_PAGE_URL = "https://db-ip.com/db/download/ip-to-city-lite"
DBIP_MMDB_URL_TEMPLATE = "https://download.db-ip.com/free/dbip-city-lite-{release}.mmdb.gz"
ALLOWED_DOWNLOAD_URL_RE = re.compile(
    r"^https://download\.db-ip\.com/free/dbip-city-lite-(\d{4}-\d{2})\.mmdb\.gz$"
)
RELEASE_RE = re.compile(r"^(\d{4})-(\d{2})$")
CARD_RE = re.compile(r"<div class=\"card\">(.*?)</div>\s*</div>", re.DOTALL | re.IGNORECASE)
MD5_RE = re.compile(r"<dt>\s*MD5SUM\s*</dt>\s*<dd[^>]*>\s*([0-9a-fA-F]{32})\s*</dd>", re.IGNORECASE)
SHA1_RE = re.compile(r"<dt>\s*SHA1SUM\s*</dt>\s*<dd[^>]*>\s*([0-9a-fA-F]{40})\s*</dd>", re.IGNORECASE)
RELEASE_FIELD_RE = re.compile(r"<dt>\s*Release\s*</dt>\s*<dd[^>]*>\s*([^<]+?)\s*</dd>", re.IGNORECASE)
FORMAT_MMDB_RE = re.compile(r"<dt>\s*Format\s*</dt>\s*<dd[^>]*>\s*MMDB\s*</dd>", re.IGNORECASE)
HREF_MMDB_RE = re.compile(
    r"href=['\"](https://download\.db-ip\.com/free/dbip-city-lite-\d{4}-\d{2}\.mmdb\.gz)['\"]",
    re.IGNORECASE,
)

MAX_COMPRESSED_ARCHIVE_BYTES = 512 * 1024 * 1024  # 512 MiB
MAX_UNCOMPRESSED_MMDB_BYTES = 1024 * 1024 * 1024  # 1 GiB
HTTP_TIMEOUT_SECONDS = 60
MAX_DOWNLOAD_RETRIES = 3
USER_AGENT = "PanicDesign-GeoIP-Updater/1.0 (+https://github.com/AndrewWangDev/Panic_Design)"


def _load_script_module(module_name: str, file_path: Path):
    spec = importlib.util.spec_from_file_location(module_name, file_path)
    if spec is None or spec.loader is None:
        raise RuntimeError(f"Unable to load module from {file_path}")
    module = importlib.util.module_from_spec(spec)
    sys.modules[module_name] = module
    spec.loader.exec_module(module)
    return module


build_geoip = _load_script_module("panic_build_geoip", SCRIPTS_DIR / "build-geoip.py")
verify_geoip = _load_script_module("panic_verify_geoip", SCRIPTS_DIR / "verify-geoip.py")


@dataclass(frozen=True)
class ReleaseInfo:
    release: str
    release_label: str
    download_url: str
    expected_md5: str | None
    expected_sha1: str | None


def format_release_label(release: str) -> str:
    match = RELEASE_RE.match(release)
    if not match:
        raise ValueError(f"Invalid release format {release!r}; expected YYYY-MM")
    year = int(match.group(1))
    month = int(match.group(2))
    if month < 1 or month > 12:
        raise ValueError(f"Invalid release month in {release!r}")
    return f"{calendar.month_name[month]} {year}"


def parse_download_page(html: str) -> ReleaseInfo:
    """Extract the official DB-IP City Lite MMDB release URL and checksums from the download page."""
    mmdb_card: str | None = None
    for match in CARD_RE.finditer(html):
        block = match.group(1)
        if FORMAT_MMDB_RE.search(block) and HREF_MMDB_RE.search(block):
            mmdb_card = block
            break

    if mmdb_card is None:
        raise ValueError("Unable to locate the MMDB release card on DB-IP download page")

    href_match = HREF_MMDB_RE.search(mmdb_card)
    md5_match = MD5_RE.search(mmdb_card)
    sha1_match = SHA1_RE.search(mmdb_card)
    if not href_match:
        raise ValueError("Missing MMDB download URL in DB-IP MMDB card")
    if not md5_match or not sha1_match:
        raise ValueError("Missing MD5SUM or SHA1SUM in DB-IP MMDB card")

    download_url = href_match.group(1)
    url_match = ALLOWED_DOWNLOAD_URL_RE.match(download_url)
    if not url_match:
        raise ValueError(f"Untrusted DB-IP download URL: {download_url!r}")

    release = url_match.group(1)
    expected_label = format_release_label(release)
    page_label_match = RELEASE_FIELD_RE.search(mmdb_card)
    if page_label_match:
        page_label = " ".join(page_label_match.group(1).split())
        if page_label.lower() != expected_label.lower():
            raise ValueError(
                f"DB-IP page release label {page_label!r} does not match URL release {release!r} ({expected_label!r})"
            )

    return ReleaseInfo(
        release=release,
        release_label=expected_label,
        download_url=download_url,
        expected_md5=md5_match.group(1).lower(),
        expected_sha1=sha1_match.group(1).lower(),
    )


def render_license_txt(release_label: str) -> str:
    return (
        "IP Geolocation by DB-IP (https://db-ip.com)\n"
        f"Source: DB-IP IP to City Lite, {release_label}\n"
        f"{DBIP_DOWNLOAD_PAGE_URL}\n"
        "\n"
        "Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)\n"
        "https://creativecommons.org/licenses/by/4.0/\n"
        "\n"
        "These assets retain IP ranges and coordinates from the source MMDB.\n"
        "Adjacent ranges with identical coordinates are merged and divided into prefix shards.\n"
    )


def read_current_release(geoip_dir: Path) -> str | None:
    metadata_path = geoip_dir / "metadata.json"
    if metadata_path.is_file():
        try:
            data = json.loads(metadata_path.read_text(encoding="utf-8"))
            if isinstance(data, dict) and isinstance(data.get("release"), str) and RELEASE_RE.match(data["release"]):
                return data["release"]
        except Exception:
            pass

    license_path = geoip_dir / "LICENSE.txt"
    if license_path.is_file():
        text = license_path.read_text(encoding="utf-8")
        match = verify_geoip.LICENSE_SOURCE_RE.search(text)
        if match:
            month_num = verify_geoip.MONTH_NAME_TO_NUMBER[match.group(1)]
            return f"{match.group(2)}-{month_num:02d}"
    return None


ALLOWED_PAGE_HOSTS = frozenset({"db-ip.com", "www.db-ip.com"})
ALLOWED_DOWNLOAD_HOSTS = frozenset({"download.db-ip.com"})


def _validate_trusted_url(url: str, allowed_hosts: frozenset[str]) -> None:
    parsed = urllib.parse.urlsplit(url)
    if parsed.scheme.lower() != "https":
        raise ValueError(f"Refusing non-HTTPS URL: {url!r}")
    if parsed.username or parsed.password:
        raise ValueError(f"Refusing URL with embedded credentials: {url!r}")
    host = (parsed.hostname or "").lower()
    if host not in allowed_hosts:
        raise ValueError(f"Refusing untrusted host {host!r} in URL: {url!r}")
    if parsed.port not in (None, 443):
        raise ValueError(f"Refusing non-standard port {parsed.port!r} in URL: {url!r}")


class _TrustedRedirectHandler(urllib.request.HTTPRedirectHandler):
    def __init__(self, allowed_hosts: frozenset[str]):
        super().__init__()
        self._allowed_hosts = allowed_hosts

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        resolved = urllib.parse.urljoin(req.full_url, newurl)
        _validate_trusted_url(resolved, self._allowed_hosts)
        return super().redirect_request(req, fp, code, msg, headers, resolved)


def _http_open_with_retry(
    url: str,
    timeout: int = HTTP_TIMEOUT_SECONDS,
    *,
    allowed_hosts: frozenset[str] = ALLOWED_DOWNLOAD_HOSTS,
):
    _validate_trusted_url(url, allowed_hosts)
    opener = urllib.request.build_opener(_TrustedRedirectHandler(allowed_hosts))
    last_exc: Exception | None = None
    for attempt in range(1, MAX_DOWNLOAD_RETRIES + 1):
        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
        try:
            resp = opener.open(req, timeout=timeout)
            final_url = resp.geturl() if hasattr(resp, "geturl") else url
            _validate_trusted_url(final_url, allowed_hosts)
            return resp
        except urllib.error.HTTPError as exc:
            last_exc = exc
            if exc.code not in (429, 500, 502, 503, 504) or attempt == MAX_DOWNLOAD_RETRIES:
                raise
            retry_after = exc.headers.get("Retry-After") if exc.headers else None
            delay = min(30, int(retry_after)) if (retry_after and retry_after.isdigit()) else 2 ** attempt
            time.sleep(delay)
        except urllib.error.URLError as exc:
            last_exc = exc
            if attempt == MAX_DOWNLOAD_RETRIES:
                raise
            time.sleep(2 ** attempt)
    assert last_exc is not None
    raise last_exc


def fetch_latest_release_info(page_url: str = DBIP_DOWNLOAD_PAGE_URL) -> ReleaseInfo:
    with _http_open_with_retry(page_url, allowed_hosts=ALLOWED_PAGE_HOSTS) as resp:
        html = resp.read(2 * 1024 * 1024).decode("utf-8", errors="replace")
    return parse_download_page(html)


def resolve_target_release(
    requested_release: str | None,
    *,
    allow_unverified_historical: bool = False,
) -> ReleaseInfo:
    if requested_release is None:
        return fetch_latest_release_info()

    release_label = format_release_label(requested_release)
    download_url = DBIP_MMDB_URL_TEMPLATE.format(release=requested_release)
    # Do not swallow network/parse errors: distinguish upstream failure from a genuine historical release.
    latest = fetch_latest_release_info()
    if latest.release == requested_release:
        return latest

    if not allow_unverified_historical:
        raise ValueError(
            f"Requested release {requested_release!r} does not match the latest DB-IP page release "
            f"{latest.release!r} and has no official published checksum on the download page. "
            "Pass --allow-unverified-historical to proceed explicitly without upstream MD5/SHA-1 verification."
        )

    return ReleaseInfo(
        release=requested_release,
        release_label=release_label,
        download_url=download_url,
        expected_md5=None,
        expected_sha1=None,
    )


def download_archive(release_info: ReleaseInfo, dest_gz: Path) -> int:
    if not ALLOWED_DOWNLOAD_URL_RE.match(release_info.download_url):
        raise ValueError(f"Refusing to download from untrusted URL: {release_info.download_url!r}")

    total_bytes = 0
    try:
        with _http_open_with_retry(release_info.download_url) as resp, dest_gz.open("wb") as out:
            while True:
                chunk = resp.read(256 * 1024)
                if not chunk:
                    break
                total_bytes += len(chunk)
                if total_bytes > MAX_COMPRESSED_ARCHIVE_BYTES:
                    raise ValueError(
                        f"Downloaded archive exceeded {MAX_COMPRESSED_ARCHIVE_BYTES} byte safety limit"
                    )
                out.write(chunk)

        if total_bytes == 0:
            raise ValueError("Downloaded DB-IP archive is empty")
    except Exception:
        dest_gz.unlink(missing_ok=True)
        raise

    return total_bytes


def decompress_and_verify_mmdb(
    src_gz: Path,
    dest_mmdb: Path,
    release_info: ReleaseInfo,
    *,
    require_checksums: bool = True,
) -> tuple[str, str, int]:
    """Stream-decompress a gzip archive within size bounds, then verify MMDB SHA-1 and MD5."""
    if require_checksums and (release_info.expected_sha1 is None or release_info.expected_md5 is None):
        raise ValueError(
            f"Missing expected MMDB checksums for {release_info.release!r} (Fail-Closed); "
            "pass --allow-unverified-historical to explicitly override for historical releases."
        )

    sha1 = hashlib.sha1()
    md5 = hashlib.md5()
    total_bytes = 0

    try:
        with gzip.open(src_gz, "rb") as gz_in, dest_mmdb.open("wb") as out:
            while True:
                chunk = gz_in.read(256 * 1024)
                if not chunk:
                    break
                total_bytes += len(chunk)
                if total_bytes > MAX_UNCOMPRESSED_MMDB_BYTES:
                    raise ValueError(
                        f"Decompressed MMDB exceeded {MAX_UNCOMPRESSED_MMDB_BYTES} byte safety limit"
                    )
                sha1.update(chunk)
                md5.update(chunk)
                out.write(chunk)

        if total_bytes == 0:
            raise ValueError("Decompressed MMDB file is empty")

        actual_sha1 = sha1.hexdigest().lower()
        actual_md5 = md5.hexdigest().lower()

        if release_info.expected_sha1 is not None and actual_sha1 != release_info.expected_sha1.lower():
            raise ValueError(
                f"MMDB SHA1 mismatch for {release_info.download_url}: "
                f"expected {release_info.expected_sha1}, got {actual_sha1}"
            )
        if release_info.expected_md5 is not None and actual_md5 != release_info.expected_md5.lower():
            raise ValueError(
                f"MMDB MD5 mismatch for {release_info.download_url}: "
                f"expected {release_info.expected_md5}, got {actual_md5}"
            )
    except Exception:
        dest_mmdb.unlink(missing_ok=True)
        raise

    return actual_sha1, actual_md5, total_bytes


def atomic_sync_directory(stage_dir: Path, target_dir: Path) -> None:
    """Replace target_dir GeoIP files from a fully validated stage_dir without leaving partial writes."""
    target_dir.mkdir(parents=True, exist_ok=True)
    staged_files = {p.name: p for p in stage_dir.iterdir() if p.is_file() and not p.name.startswith(".")}
    for name, src in staged_files.items():
        temp_copy = target_dir / f".{stage_dir.name}-{name}"
        try:
            shutil.copyfile(src, temp_copy)
            temp_copy.replace(target_dir / name)
        finally:
            temp_copy.unlink(missing_ok=True)
    for stale in target_dir.glob("v[46]-*.bin"):
        if stale.name not in staged_files:
            stale.unlink()


def build_metadata(
    release_info: ReleaseInfo,
    build_stats: dict,
    *,
    mmdb_sha1: str,
    mmdb_md5: str,
) -> dict:
    return {
        "provider": "DB-IP",
        "dataset": "DB-IP IP to City Lite",
        "databaseType": build_stats["databaseType"],
        "release": release_info.release,
        "releaseLabel": release_info.release_label,
        "buildEpoch": build_stats["buildEpoch"],
        "license": "CC BY 4.0",
        "licenseUrl": "https://creativecommons.org/licenses/by/4.0/",
        "sourcePage": DBIP_DOWNLOAD_PAGE_URL,
        "downloadUrl": release_info.download_url,
        "mmdbSha1": mmdb_sha1,
        "mmdbMd5": mmdb_md5,
        "ipv4Shards": build_stats["ipv4Shards"],
        "ipv6Shards": build_stats["ipv6Shards"],
        "totalShards": build_stats["totalShards"],
        "subdividedPrefixes": build_stats["subdividedPrefixes"],
        "totalShardBytes": build_stats["totalShardBytes"],
        "largestShard": build_stats["largestShard"],
        "largestShardBytes": build_stats["largestShardBytes"],
    }


def apply_validated_update(
    mmdb_path: Path,
    release_info: ReleaseInfo,
    *,
    mmdb_sha1: str,
    mmdb_md5: str,
    geoip_dir: Path = DEFAULT_GEOIP_DIR,
    public_dir: Path | None = DEFAULT_PUBLIC_DIR,
    sample_stride: int = 250,
    thresholds: verify_geoip.ValidationThresholds = verify_geoip.ValidationThresholds(),
) -> tuple[dict, verify_geoip.VerificationSummary]:
    """Build into an isolated staging dir, run all validations, and swap into geoip_dir only on success."""
    geoip_dir = geoip_dir.resolve()
    geoip_dir.parent.mkdir(parents=True, exist_ok=True)

    with tempfile.TemporaryDirectory(prefix="geoip-stage-", dir=geoip_dir.parent) as tmp_stage:
        stage_dir = Path(tmp_stage)
        build_stats = build_geoip.build_shards(mmdb_path, stage_dir)
        metadata = build_metadata(
            release_info,
            build_stats,
            mmdb_sha1=mmdb_sha1,
            mmdb_md5=mmdb_md5,
        )
        (stage_dir / "LICENSE.txt").write_text(render_license_txt(release_info.release_label), encoding="utf-8")
        (stage_dir / "metadata.json").write_text(json.dumps(metadata, indent=2) + "\n", encoding="utf-8")

        summary = verify_geoip.verify_geoip_dir(
            stage_dir,
            public_dir=public_dir,
            mmdb_path=mmdb_path,
            sample_stride=sample_stride,
            check_attribution=True,
            thresholds=thresholds,
        )

        # Only reach here when every build, integrity, coverage, asset limit, and differential check passed.
        atomic_sync_directory(stage_dir, geoip_dir)

    # Confirm final persisted directory is consistent.
    verify_geoip.verify_geoip_dir(
        geoip_dir,
        public_dir=public_dir,
        mmdb_path=None,
        check_attribution=True,
        thresholds=thresholds,
    )
    return metadata, summary


def render_pr_summary(
    *,
    previous_release: str | None,
    metadata: dict,
    summary: verify_geoip.VerificationSummary,
    checksum_verified: bool,
) -> str:
    total_mib = metadata["totalShardBytes"] / (1024 * 1024)
    largest_kib = metadata["largestShardBytes"] / 1024
    checksum_note = (
        "Verified decompressed `.mmdb` against official DB-IP download page `SHA1SUM` and `MD5SUM`"
        if checksum_verified
        else "Historical release requested manually (no upstream checksum listed on latest download page); verified via gzip, MMDB header, and differential suite"
    )
    return "\n".join([
        f"## Automated GeoIP Dataset Update ({metadata['releaseLabel']})",
        "",
        "Refreshes the bundled offline DB-IP City Lite shards under `public/geoip/` without changing runtime architecture.",
        "",
        "| Field | Value |",
        "| :--- | :--- |",
        f"| Previous release | `{previous_release or 'unknown'}` |",
        f"| New release | `{metadata['release']}` ({metadata['releaseLabel']}) |",
        f"| Source archive | `{metadata['downloadUrl']}` |",
        f"| MMDB SHA-1 | `{metadata['mmdbSha1']}` |",
        f"| Checksum verification | {checksum_note} |",
        f"| IPv4 / IPv6 shards | `{metadata['ipv4Shards']}` / `{metadata['ipv6Shards']}` (total `{metadata['totalShards']}`) |",
        f"| IPv4 / IPv6 ranges | `{summary.ipv4Ranges:,}` / `{summary.ipv6Ranges:,}` |",
        f"| Subdivided prefixes | `{metadata['subdividedPrefixes']}` |",
        f"| Compressed shard total | `{metadata['totalShardBytes']:,}` bytes ({total_mib:.2f} MiB) |",
        f"| Largest shard | `{metadata['largestShard']}` (`{metadata['largestShardBytes']:,}` bytes / {largest_kib:.1f} KiB; limit 25 MiB) |",
        f"| Projected `public/` asset count | `{summary.totalPublicAssetCount:,}` / `20,000` (Cloudflare Workers Free Plan limit) |",
        f"| Differential samples verified | `{summary.differentialIpv4Checked:,}` IPv4 + `{summary.differentialIpv6Checked:,}` IPv6 + `{summary.differentialGapsChecked:,}` gaps (100% match) |",
        "| Attribution | Updated `public/geoip/LICENSE.txt` (CC BY 4.0) and `public/geoip/metadata.json` |",
        "",
        "### Review Checklist",
        "- [ ] `CI Quality Gate` (`lint`, `test`, `build`) passes on this PR.",
        "- [ ] `public/geoip/LICENSE.txt` retains DB-IP CC BY 4.0 attribution and matches the new release month.",
        "- [ ] No raw `.mmdb` or `.mmdb.gz` files are committed.",
        "- [ ] Production deployment remains manual after PR merge.",
        "",
    ])


def write_github_outputs(output_path: Path | None, values: dict[str, str]) -> None:
    if output_path is None:
        return
    with output_path.open("a", encoding="utf-8") as fh:
        for key, value in values.items():
            fh.write(f"{key}={value}\n")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--release", default=None, help="Specific YYYY-MM release to fetch (default: latest from DB-IP)")
    parser.add_argument("--allow-unverified-historical", action="store_true", help="Explicitly permit downloading a historical release that has no published checksum on the latest DB-IP download page")
    parser.add_argument("--force", action="store_true", help="Rebuild even if current metadata already matches target release")
    parser.add_argument("--geoip-dir", type=Path, default=DEFAULT_GEOIP_DIR)
    parser.add_argument("--public-dir", type=Path, default=DEFAULT_PUBLIC_DIR)
    parser.add_argument("--sample-stride", type=int, default=250)
    parser.add_argument("--github-output", type=Path, default=None)
    parser.add_argument("--summary-markdown", type=Path, default=None)
    args = parser.parse_args()

    requested_release = args.release.strip() if isinstance(args.release, str) and args.release.strip() else None
    current_release = read_current_release(args.geoip_dir)
    release_info = resolve_target_release(
        requested_release,
        allow_unverified_historical=bool(args.allow_unverified_historical),
    )

    metadata_exists = (args.geoip_dir / "metadata.json").is_file()
    if not args.force and current_release == release_info.release and metadata_exists:
        print(f"GeoIP dataset is already up to date ({release_info.release} / {release_info.release_label}).")
        write_github_outputs(args.github_output, {
            "updated": "false",
            "release": release_info.release,
            "release_label": release_info.release_label,
            "previous_release": current_release or "",
        })
        return 0

    with tempfile.TemporaryDirectory(prefix="geoip-download-") as dl_tmp:
        dl_dir = Path(dl_tmp)
        archive_path = dl_dir / f"dbip-city-lite-{release_info.release}.mmdb.gz"
        mmdb_path = dl_dir / f"dbip-city-lite-{release_info.release}.mmdb"

        print(f"Downloading {release_info.download_url} ...")
        archive_bytes = download_archive(release_info, archive_path)
        print(f"Downloaded compressed archive ({archive_bytes:,} bytes); decompressing and verifying MMDB checksums...")

        mmdb_sha1, mmdb_md5, mmdb_bytes = decompress_and_verify_mmdb(
            archive_path,
            mmdb_path,
            release_info,
            require_checksums=not bool(args.allow_unverified_historical),
        )
        print(
            f"Verified decompressed MMDB ({mmdb_bytes:,} bytes, SHA1={mmdb_sha1}, MD5={mmdb_md5}); "
            "building and validating in isolated staging directory..."
        )

        metadata, summary = apply_validated_update(
            mmdb_path,
            release_info,
            mmdb_sha1=mmdb_sha1,
            mmdb_md5=mmdb_md5,
            geoip_dir=args.geoip_dir,
            public_dir=args.public_dir,
            sample_stride=args.sample_stride,
        )

    print(
        f"Updated GeoIP dataset to {metadata['release']} ({metadata['releaseLabel']}): "
        f"{metadata['totalShards']} shards ({metadata['totalShardBytes']:,} bytes), "
        f"differential verified {summary.differentialIpv4Checked:,} IPv4 + "
        f"{summary.differentialIpv6Checked:,} IPv6 + {summary.differentialGapsChecked:,} gaps."
    )

    if args.summary_markdown is not None:
        args.summary_markdown.write_text(
            render_pr_summary(
                previous_release=current_release,
                metadata=metadata,
                summary=summary,
                checksum_verified=release_info.expected_sha1 is not None,
            ),
            encoding="utf-8",
        )

    write_github_outputs(args.github_output, {
        "updated": "true",
        "release": metadata["release"],
        "release_label": metadata["releaseLabel"],
        "previous_release": current_release or "",
    })
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:
        print(f"GeoIP update failed (existing dataset preserved): {exc}", file=sys.stderr)
        raise SystemExit(1)

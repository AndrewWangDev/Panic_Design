"""Build DB-IP City Lite assets with the build-time Python package maxminddb.

Usage: python scripts/build-geoip.py path/to/dbip-city-lite.mmdb [--output DIR]

Each gzip-packed shard contains inclusive start/end IPs in network byte order, then two
big-endian doubles (longitude, latitude). Only oversized prefixes subdivide.
The small list of subdivided prefixes is bundled into the Worker.
"""
import argparse
import gzip
import itertools
import json
import math
import shutil
import struct
import tempfile
from pathlib import Path

import maxminddb


OUTPUT = Path(__file__).resolve().parents[1] / "public" / "geoip"
TARGET_BYTES = 2 * 1024 * 1024
COORDS = struct.Struct(">dd")


def intervals(reader):
    pending = None
    for network, record in reader:
        location = record.get("location", {})
        coords = (location.get("longitude"), location.get("latitude"))
        if not all(isinstance(n, (int, float)) and math.isfinite(n) and abs(n) <= limit
                   for n, limit in zip(coords, (180, 90))) or coords == (0, 0):
            continue
        first = int(network.network_address)
        last = first + (1 << (network.max_prefixlen - network.prefixlen)) - 1
        if pending:
            version, start, end, previous = pending
            if version == network.version and end + 1 == first and previous == coords:
                pending = (version, start, last, coords)
                continue
            yield pending
        pending = (network.version, first, last, coords)
    if pending:
        yield pending


def split_ranges(ranges, width, digits):
    shift = width * 8 - digits * 4
    for first, last, coords in ranges:
        while first <= last:
            prefix = first >> shift
            end = min(last, ((prefix + 1) << shift) - 1)
            yield prefix, first, end, coords
            first = end + 1


def unpack_ranges(data, width):
    for start, end, coords in struct.iter_unpack(f">{width}s{width}s16s", data):
        yield int.from_bytes(start, "big"), int.from_bytes(end, "big"), coords


def write_shards(directory, version, ranges, digits, subdivided):
    width = 4 if version == 4 else 16
    chunks = split_ranges(ranges, width, digits)
    for prefix, records in itertools.groupby(chunks, key=lambda row: row[0]):
        key = f"v{version}-{prefix:0{digits}x}"
        data = bytearray()
        for _, first, last, coords in records:
            data.extend(first.to_bytes(width, "big"))
            data.extend(last.to_bytes(width, "big"))
            data.extend(coords)
        if len(data) <= TARGET_BYTES:
            (directory / f"{key}.bin").write_bytes(gzip.compress(data, compresslevel=6, mtime=0))
        else:
            subdivided.append(key)
            write_shards(directory, version, unpack_ranges(data, width), digits + 1, subdivided)


def build_shards(mmdb_path: Path, output_dir: Path = OUTPUT) -> dict:
    output_dir = output_dir.resolve()
    output_dir.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=output_dir.parent) as tmp:
        stage = Path(tmp)
        subdivided = []
        with maxminddb.open_database(str(mmdb_path)) as reader:
            metadata = reader.metadata()
            if metadata.database_type != "DBIP-City-Lite":
                raise ValueError(f"Expected DB-IP City Lite MMDB, got {metadata.database_type!r}")
            build_epoch = int(metadata.build_epoch)
            database_type = str(metadata.database_type)
            for version, group in itertools.groupby(intervals(reader), key=lambda row: row[0]):
                ranges = ((first, last, COORDS.pack(*coords)) for _, first, last, coords in group)
                write_shards(stage, version, ranges, 2, subdivided)
        shards = {file.name: file.stat().st_size for file in stage.glob("*.bin")}
        ipv4_shards = sum(1 for name in shards if name.startswith("v4-"))
        ipv6_shards = sum(1 for name in shards if name.startswith("v6-"))
        if ipv4_shards == 0 or ipv6_shards == 0:
            raise ValueError("Missing IPv4 or IPv6 data")
        largest = max(shards, key=shards.get)
        total_bytes = sum(shards.values())
        (stage / "prefixes.json").write_text(json.dumps(subdivided) + "\n", encoding="utf-8")
        for asset in stage.iterdir():
            # Inherit public directory permissions, including on Windows where
            # a rename from TemporaryDirectory preserves its owner-only ACL.
            copy = output_dir / f".{stage.name}-{asset.name}"
            try:
                shutil.copyfile(asset, copy)
                copy.replace(output_dir / asset.name)
            finally:
                copy.unlink(missing_ok=True)
        for stale in output_dir.glob("v[46]-*.bin"):
            if stale.name not in shards:
                stale.unlink()
        return {
            "databaseType": database_type,
            "buildEpoch": build_epoch,
            "ipv4Shards": ipv4_shards,
            "ipv6Shards": ipv6_shards,
            "totalShards": len(shards),
            "subdividedPrefixes": len(subdivided),
            "totalShardBytes": total_bytes,
            "largestShard": largest,
            "largestShardBytes": shards[largest],
        }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mmdb", type=Path)
    parser.add_argument("--output", type=Path, default=OUTPUT, help="Output directory for generated GeoIP shards")
    args = parser.parse_args()
    stats = build_shards(args.mmdb, args.output)
    print(
        f"{stats['totalShards']} shards, {stats['totalShardBytes']} bytes, "
        f"largest {stats['largestShard']}: {stats['largestShardBytes']} bytes"
    )


if __name__ == "__main__":
    main()

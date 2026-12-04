"""Build DB-IP City Lite assets with the build-time Python package maxminddb.

Usage: python scripts/build-geoip.py path/to/dbip-city-lite.mmdb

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


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mmdb", type=Path)
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(dir=OUTPUT.parent.parent) as tmp:
        stage = Path(tmp)
        subdivided = []
        with maxminddb.open_database(str(args.mmdb)) as reader:
            if reader.metadata().database_type != "DBIP-City-Lite":
                raise ValueError("Expected DB-IP City Lite MMDB")
            for version, group in itertools.groupby(intervals(reader), key=lambda row: row[0]):
                ranges = ((first, last, COORDS.pack(*coords)) for _, first, last, coords in group)
                write_shards(stage, version, ranges, 2, subdivided)
        shards = {file.name: file.stat().st_size for file in stage.glob("*.bin")}
        if not all(any(name.startswith(f"v{v}-") for name in shards) for v in (4, 6)):
            raise ValueError("Missing IPv4 or IPv6 data")
        largest = max(shards, key=shards.get)
        print(f"{len(shards)} shards, {sum(shards.values())} bytes, largest {largest}: {shards[largest]} bytes")
        (stage / "prefixes.json").write_text(json.dumps(subdivided) + "\n", encoding="utf-8")
        OUTPUT.mkdir(exist_ok=True)
        for asset in stage.iterdir():
            # Inherit public directory permissions, including on Windows where
            # a rename from TemporaryDirectory preserves its owner-only ACL.
            copy = OUTPUT / f".{stage.name}-{asset.name}"
            try:
                shutil.copyfile(asset, copy)
                copy.replace(OUTPUT / asset.name)
            finally:
                copy.unlink(missing_ok=True)
        for stale in OUTPUT.glob("v[46]-*.bin"):
            if stale.name not in shards:
                stale.unlink()


if __name__ == "__main__":
    main()

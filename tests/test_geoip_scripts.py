import gzip
import hashlib
import importlib.util
import ipaddress
import json
import struct
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

REPO_ROOT = Path(__file__).resolve().parents[1]
SCRIPTS_DIR = REPO_ROOT / "scripts"


def load_module(name: str, path: Path):
    spec = importlib.util.spec_from_file_location(name, path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


verify_geoip = load_module("test_verify_geoip", SCRIPTS_DIR / "verify-geoip.py")
update_geoip = load_module("test_update_geoip", SCRIPTS_DIR / "update-geoip.py")


SAMPLE_DBIP_HTML = """
<div class="row">
  <div class="col-6">
    <div class="card">
      <dl class="card-body">
        <dt>Format</dt>
        <dd>CSV</dd>
        <dt>Release</dt>
        <dd>January 2027</dd>
        <dt>MD5SUM</dt>
        <dd class="small">11111111111111111111111111111111</dd>
        <dt>SHA1SUM</dt>
        <dd class="small">2222222222222222222222222222222222222222</dd>
      </dl>
      <div class="px-1 mb-1">
        <a href='https://download.db-ip.com/free/dbip-city-lite-2027-01.csv.gz'>Download CSV</a>
      </div>
    </div>
  </div>
  <div class="col-6">
    <div class="card">
      <dl class="card-body">
        <dt>Format</dt>
        <dd>MMDB</dd>
        <dt>Release</dt>
        <dd>January 2027</dd>
        <dt>MD5SUM</dt>
        <dd class="small">aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa</dd>
        <dt>SHA1SUM</dt>
        <dd class="small">bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb</dd>
      </dl>
      <div class="px-1 mb-1">
        <a href='https://download.db-ip.com/free/dbip-city-lite-2027-01.mmdb.gz'>Download MMDB</a>
      </div>
    </div>
  </div>
</div>
"""


def write_synthetic_shard(path: Path, version: int, rows: list[tuple[str, str, float, float]]) -> None:
    width = 4 if version == 4 else 16
    buf = bytearray()
    for start_ip, end_ip, lon, lat in rows:
        buf.extend(ipaddress.ip_address(start_ip).packed)
        buf.extend(ipaddress.ip_address(end_ip).packed)
        buf.extend(struct.pack(">dd", lon, lat))
    assert len(buf) == len(rows) * (2 * width + 16)
    path.write_bytes(gzip.compress(bytes(buf), compresslevel=6, mtime=0))


def build_minimal_geoip_dir(root: Path, release: str = "2027-01") -> Path:
    root.mkdir(parents=True, exist_ok=True)
    write_synthetic_shard(
        root / "v4-68.bin",
        4,
        [("104.21.59.0", "104.21.59.255", -74.1724, 40.7357)],
    )
    write_synthetic_shard(
        root / "v6-26.bin",
        6,
        [("2606:4700:4700::", "2606:4700:4700::ffff", -73.5674, 45.5019)],
    )
    (root / "prefixes.json").write_text("[]\n", encoding="utf-8")
    label = update_geoip.format_release_label(release)
    (root / "LICENSE.txt").write_text(update_geoip.render_license_txt(label), encoding="utf-8")
    v4_size = (root / "v4-68.bin").stat().st_size
    v6_size = (root / "v6-26.bin").stat().st_size
    largest = "v4-68.bin" if v4_size >= v6_size else "v6-26.bin"
    meta = {
        "provider": "DB-IP",
        "dataset": "DB-IP IP to City Lite",
        "databaseType": "DBIP-City-Lite",
        "release": release,
        "releaseLabel": label,
        "license": "CC BY 4.0",
        "licenseUrl": "https://creativecommons.org/licenses/by/4.0/",
        "sourcePage": update_geoip.DBIP_DOWNLOAD_PAGE_URL,
        "downloadUrl": update_geoip.DBIP_MMDB_URL_TEMPLATE.format(release=release),
        "ipv4Shards": 1,
        "ipv6Shards": 1,
        "totalShards": 2,
        "subdividedPrefixes": 0,
        "totalShardBytes": v4_size + v6_size,
        "largestShard": largest,
        "largestShardBytes": max(v4_size, v6_size),
    }
    (root / "metadata.json").write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")
    return root


class GeoipUpdateScriptTests(unittest.TestCase):
    def test_parse_download_page_selects_mmdb_card_not_csv(self):
        info = update_geoip.parse_download_page(SAMPLE_DBIP_HTML)
        self.assertEqual(info.release, "2027-01")
        self.assertEqual(info.release_label, "January 2027")
        self.assertEqual(
            info.download_url,
            "https://download.db-ip.com/free/dbip-city-lite-2027-01.mmdb.gz",
        )
        self.assertEqual(info.expected_md5, "a" * 32)
        self.assertEqual(info.expected_sha1, "b" * 40)

    def test_parse_download_page_rejects_missing_checksums(self):
        broken_html = SAMPLE_DBIP_HTML.replace("SHA1SUM", "REMOVED")
        with self.assertRaisesRegex(ValueError, "Missing MD5SUM or SHA1SUM"):
            update_geoip.parse_download_page(broken_html)

    def test_parse_download_page_rejects_mismatched_release_label(self):
        mismatched = SAMPLE_DBIP_HTML.replace("<dd>January 2027</dd>", "<dd>February 2027</dd>")
        with self.assertRaisesRegex(ValueError, "does not match URL release"):
            update_geoip.parse_download_page(mismatched)

    def test_verify_synthetic_dataset_and_reject_corruptions(self):
        thresholds = verify_geoip.ValidationThresholds(
            min_ipv4_shards=1,
            min_ipv6_shards=1,
            min_ipv4_ranges=1,
            min_ipv6_ranges=1,
            min_total_shard_bytes=1,
            max_total_shard_bytes=1024 * 1024,
            ipv4_probes=("104.21.59.19",),
            ipv6_probes=("2606:4700:4700::1111",),
            require_alias_consistency=True,
        )

        with tempfile.TemporaryDirectory() as tmp:
            geoip_dir = build_minimal_geoip_dir(Path(tmp) / "public" / "geoip")
            summary = verify_geoip.verify_geoip_dir(
                geoip_dir,
                public_dir=Path(tmp) / "public",
                check_attribution=True,
                thresholds=thresholds,
            )
            self.assertEqual(summary.ipv4Shards, 1)
            self.assertEqual(summary.ipv6Shards, 1)
            self.assertEqual(summary.ipv4Ranges, 1)
            self.assertEqual(summary.ipv6Ranges, 1)

            # Overlapping ranges must fail integrity check
            write_synthetic_shard(
                geoip_dir / "v4-68.bin",
                4,
                [
                    ("104.21.59.0", "104.21.59.100", -74.1724, 40.7357),
                    ("104.21.59.50", "104.21.59.255", -74.1724, 40.7357),
                ],
            )
            with self.assertRaisesRegex(ValueError, "Overlapping or unsorted"):
                verify_geoip.verify_geoip_dir(
                    geoip_dir,
                    public_dir=Path(tmp) / "public",
                    check_attribution=False,
                    thresholds=thresholds,
                )

            # Range escaping prefix bounds must fail integrity check
            write_synthetic_shard(
                geoip_dir / "v4-68.bin",
                4,
                [("105.0.0.1", "105.0.0.2", -74.1724, 40.7357)],
            )
            with self.assertRaisesRegex(ValueError, "escapes prefix bounds"):
                verify_geoip.verify_geoip_dir(
                    geoip_dir,
                    public_dir=Path(tmp) / "public",
                    check_attribution=False,
                    thresholds=thresholds,
                )

    def test_verify_enforces_asset_count_and_size_limits(self):
        with tempfile.TemporaryDirectory() as tmp:
            geoip_dir = build_minimal_geoip_dir(Path(tmp) / "public" / "geoip")
            strict_count = verify_geoip.ValidationThresholds(
                min_ipv4_shards=1,
                min_ipv6_shards=1,
                min_ipv4_ranges=1,
                min_ipv6_ranges=1,
                min_total_shard_bytes=1,
                max_geoip_files=2,
                ipv4_probes=("104.21.59.19",),
                ipv6_probes=("2606:4700:4700::1111",),
            )
            with self.assertRaisesRegex(ValueError, "exceeds guardrail"):
                verify_geoip.verify_geoip_dir(geoip_dir, public_dir=None, thresholds=strict_count)

            strict_size = verify_geoip.ValidationThresholds(
                min_ipv4_shards=1,
                min_ipv6_shards=1,
                min_ipv4_ranges=1,
                min_ipv6_ranges=1,
                min_total_shard_bytes=1,
                max_shard_compressed_bytes=10,
                ipv4_probes=("104.21.59.19",),
                ipv6_probes=("2606:4700:4700::1111",),
            )
            with self.assertRaisesRegex(ValueError, "exceeds guardrail"):
                verify_geoip.verify_geoip_dir(geoip_dir, public_dir=None, thresholds=strict_size)

    def test_existing_dataset_is_preserved_when_validation_fails(self):
        with tempfile.TemporaryDirectory() as tmp:
            public_dir = Path(tmp) / "public"
            geoip_dir = build_minimal_geoip_dir(public_dir / "geoip", release="2026-12")
            before_files = {p.name: p.read_bytes() for p in geoip_dir.iterdir() if p.is_file()}

            release_info = update_geoip.ReleaseInfo(
                release="2027-01",
                release_label="January 2027",
                download_url="https://download.db-ip.com/free/dbip-city-lite-2027-01.mmdb.gz",
                expected_md5="a" * 32,
                expected_sha1="b" * 40,
            )

            def fake_build(mmdb_path: Path, stage_dir: Path) -> dict:
                # Build an incomplete staging directory (missing IPv6 coverage)
                write_synthetic_shard(
                    stage_dir / "v4-68.bin",
                    4,
                    [("104.21.59.0", "104.21.59.255", -74.1724, 40.7357)],
                )
                (stage_dir / "prefixes.json").write_text("[]\n", encoding="utf-8")
                size = (stage_dir / "v4-68.bin").stat().st_size
                return {
                    "databaseType": "DBIP-City-Lite",
                    "buildEpoch": 1798761600,
                    "ipv4Shards": 1,
                    "ipv6Shards": 0,
                    "totalShards": 1,
                    "subdividedPrefixes": 0,
                    "totalShardBytes": size,
                    "largestShard": "v4-68.bin",
                    "largestShardBytes": size,
                }

            with mock.patch.object(update_geoip.build_geoip, "build_shards", side_effect=fake_build):
                with self.assertRaises(ValueError):
                    update_geoip.apply_validated_update(
                        Path(tmp) / "fake.mmdb",
                        release_info,
                        mmdb_sha1="b" * 40,
                        mmdb_md5="a" * 32,
                        geoip_dir=geoip_dir,
                        public_dir=public_dir,
                    )

            after_files = {p.name: p.read_bytes() for p in geoip_dir.iterdir() if p.is_file()}
            self.assertEqual(before_files, after_files)

    def test_decompress_and_verify_mmdb_matches_decompressed_checksums(self):
        raw_mmdb = b"fake-mmdb-payload-for-checksum-verification" * 64
        compressed = gzip.compress(raw_mmdb, compresslevel=6, mtime=0)
        expected_sha1 = hashlib.sha1(raw_mmdb).hexdigest()
        expected_md5 = hashlib.md5(raw_mmdb).hexdigest()
        # Sanity check: compressed archive hashes differ from decompressed MMDB hashes
        self.assertNotEqual(hashlib.sha1(compressed).hexdigest(), expected_sha1)
        self.assertNotEqual(hashlib.md5(compressed).hexdigest(), expected_md5)

        release_info = update_geoip.ReleaseInfo(
            release="2027-01",
            release_label="January 2027",
            download_url="https://download.db-ip.com/free/dbip-city-lite-2027-01.mmdb.gz",
            expected_md5=expected_md5,
            expected_sha1=expected_sha1,
        )

        class FakeResponse:
            def __init__(self, payload: bytes):
                self._payload = payload
                self._read = False

            def __enter__(self):
                return self

            def __exit__(self, exc_type, exc, tb):
                return False

            def read(self, _size: int = -1) -> bytes:
                if self._read:
                    return b""
                self._read = True
                return self._payload

        with tempfile.TemporaryDirectory() as tmp:
            dest_gz = Path(tmp) / "archive.mmdb.gz"
            dest_mmdb = Path(tmp) / "archive.mmdb"
            with mock.patch.object(update_geoip, "_http_open_with_retry", return_value=FakeResponse(compressed)):
                archive_bytes = update_geoip.download_archive(release_info, dest_gz)
            self.assertEqual(archive_bytes, len(compressed))

            actual_sha1, actual_md5, mmdb_bytes = update_geoip.decompress_and_verify_mmdb(
                dest_gz, dest_mmdb, release_info
            )
            self.assertEqual(actual_sha1, expected_sha1)
            self.assertEqual(actual_md5, expected_md5)
            self.assertEqual(mmdb_bytes, len(raw_mmdb))
            self.assertEqual(dest_mmdb.read_bytes(), raw_mmdb)

    def test_decompress_and_verify_mmdb_rejects_checksum_mismatch_and_oversized_output(self):
        raw_mmdb = b"decompressed-mmdb-bytes" * 32
        compressed = gzip.compress(raw_mmdb, compresslevel=6, mtime=0)
        good_sha1 = hashlib.sha1(raw_mmdb).hexdigest()
        good_md5 = hashlib.md5(raw_mmdb).hexdigest()

        with tempfile.TemporaryDirectory() as tmp:
            src_gz = Path(tmp) / "archive.mmdb.gz"
            src_gz.write_bytes(compressed)

            # SHA1 mismatch fails and cleans up output file
            bad_sha1_info = update_geoip.ReleaseInfo(
                release="2027-01",
                release_label="January 2027",
                download_url="https://download.db-ip.com/free/dbip-city-lite-2027-01.mmdb.gz",
                expected_md5=good_md5,
                expected_sha1="0" * 40,
            )
            out_mmdb = Path(tmp) / "out.mmdb"
            with self.assertRaisesRegex(ValueError, "MMDB SHA1 mismatch"):
                update_geoip.decompress_and_verify_mmdb(src_gz, out_mmdb, bad_sha1_info)
            self.assertFalse(out_mmdb.exists())

            # MD5 mismatch fails and cleans up output file
            bad_md5_info = update_geoip.ReleaseInfo(
                release="2027-01",
                release_label="January 2027",
                download_url="https://download.db-ip.com/free/dbip-city-lite-2027-01.mmdb.gz",
                expected_md5="0" * 32,
                expected_sha1=good_sha1,
            )
            with self.assertRaisesRegex(ValueError, "MMDB MD5 mismatch"):
                update_geoip.decompress_and_verify_mmdb(src_gz, out_mmdb, bad_md5_info)
            self.assertFalse(out_mmdb.exists())

            # Decompression safety limit fails before accepting oversized output
            valid_info = update_geoip.ReleaseInfo(
                release="2027-01",
                release_label="January 2027",
                download_url="https://download.db-ip.com/free/dbip-city-lite-2027-01.mmdb.gz",
                expected_md5=good_md5,
                expected_sha1=good_sha1,
            )
            with mock.patch.object(update_geoip, "MAX_UNCOMPRESSED_MMDB_BYTES", len(raw_mmdb) - 1):
                with self.assertRaisesRegex(ValueError, "Decompressed MMDB exceeded"):
                    update_geoip.decompress_and_verify_mmdb(src_gz, out_mmdb, valid_info)
            self.assertFalse(out_mmdb.exists())

            # Compressed archive download safety limit fails and cleans up archive
            class FakeResponse:
                def __init__(self, payload: bytes):
                    self._payload = payload
                    self._read = False

                def __enter__(self):
                    return self

                def __exit__(self, exc_type, exc, tb):
                    return False

                def read(self, _size: int = -1) -> bytes:
                    if self._read:
                        return b""
                    self._read = True
                    return self._payload

            limited_gz = Path(tmp) / "limited.mmdb.gz"
            with mock.patch.object(update_geoip, "MAX_COMPRESSED_ARCHIVE_BYTES", len(compressed) - 1):
                with mock.patch.object(update_geoip, "_http_open_with_retry", return_value=FakeResponse(compressed)):
                    with self.assertRaisesRegex(ValueError, "Downloaded archive exceeded"):
                        update_geoip.download_archive(valid_info, limited_gz)
            self.assertFalse(limited_gz.exists())

    def test_redirect_handler_blocks_untrusted_host_and_http_downgrade(self):
        handler = update_geoip._TrustedRedirectHandler(update_geoip.ALLOWED_DOWNLOAD_HOSTS)
        req = update_geoip.urllib.request.Request(
            "https://download.db-ip.com/free/dbip-city-lite-2027-01.mmdb.gz"
        )
        with self.assertRaisesRegex(ValueError, "untrusted host"):
            handler.redirect_request(req, None, 302, "Found", {}, "https://evil.example.com/payload.mmdb.gz")
        with self.assertRaisesRegex(ValueError, "non-HTTPS"):
            handler.redirect_request(
                req, None, 302, "Found", {}, "http://download.db-ip.com/free/dbip-city-lite-2027-01.mmdb.gz"
            )
        redirected = handler.redirect_request(
            req, None, 302, "Found", {}, "https://download.db-ip.com/free/dbip-city-lite-2027-02.mmdb.gz"
        )
        self.assertEqual(redirected.full_url, "https://download.db-ip.com/free/dbip-city-lite-2027-02.mmdb.gz")

    def test_missing_checksums_fail_closed_unless_explicitly_permitted(self):
        raw_mmdb = b"historical-mmdb-bytes" * 16
        compressed = gzip.compress(raw_mmdb, compresslevel=6, mtime=0)
        latest = update_geoip.ReleaseInfo(
            release="2027-02",
            release_label="February 2027",
            download_url="https://download.db-ip.com/free/dbip-city-lite-2027-02.mmdb.gz",
            expected_md5="a" * 32,
            expected_sha1="b" * 40,
        )

        # Network errors during latest page check must propagate instead of silently dropping checksums
        with mock.patch.object(update_geoip, "fetch_latest_release_info", side_effect=RuntimeError("network down")):
            with self.assertRaisesRegex(RuntimeError, "network down"):
                update_geoip.resolve_target_release("2027-01")

        # Historical release without explicit override fails closed
        with mock.patch.object(update_geoip, "fetch_latest_release_info", return_value=latest):
            with self.assertRaisesRegex(ValueError, "allow-unverified-historical"):
                update_geoip.resolve_target_release("2027-01")
            historical = update_geoip.resolve_target_release("2027-01", allow_unverified_historical=True)
            self.assertEqual(historical.release, "2027-01")
            self.assertIsNone(historical.expected_sha1)

        with tempfile.TemporaryDirectory() as tmp:
            src_gz = Path(tmp) / "hist.mmdb.gz"
            out_mmdb = Path(tmp) / "hist.mmdb"
            src_gz.write_bytes(compressed)

            with self.assertRaisesRegex(ValueError, "Missing expected MMDB checksums"):
                update_geoip.decompress_and_verify_mmdb(src_gz, out_mmdb, historical)
            self.assertFalse(out_mmdb.exists())

            sha1_hex, md5_hex, size = update_geoip.decompress_and_verify_mmdb(
                src_gz, out_mmdb, historical, require_checksums=False
            )
            self.assertEqual(size, len(raw_mmdb))
            self.assertEqual(sha1_hex, hashlib.sha1(raw_mmdb).hexdigest())
            self.assertEqual(md5_hex, hashlib.md5(raw_mmdb).hexdigest())


if __name__ == "__main__":
    unittest.main()

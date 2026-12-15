import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { _clearGeoCache, resolveGeoCoordinates } from '../src/lib/security';

const fetchAsset = vi.hoisted(() => vi.fn());
vi.mock('@opennextjs/cloudflare', () => ({
  getCloudflareContext: () => ({ env: { ASSETS: { fetch: fetchAsset } } }),
}));

function encodeIpv6(words: readonly number[]): Uint8Array {
  return Uint8Array.from(words.flatMap((w) => [w >>> 8, w & 0xff]));
}

function packIpv6Ranges(
  entries: ReadonlyArray<readonly [readonly number[], readonly number[], readonly [number, number]]>
): Uint8Array {
  const stride = 48;
  const buffer = new ArrayBuffer(entries.length * stride);
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  entries.forEach(([startWords, endWords, [lon, lat]], idx) => {
    const offset = idx * stride;
    bytes.set(encodeIpv6(startWords), offset);
    bytes.set(encodeIpv6(endWords), offset + 16);
    view.setFloat64(offset + 32, lon);
    view.setFloat64(offset + 40, lat);
  });
  return bytes;
}

describe('offline GeoIP', () => {
  beforeEach(() => {
    _clearGeoCache();
    fetchAsset.mockReset().mockImplementation(async (url: string) => {
      const path = new URL(url).pathname;
      expect(path).toMatch(/^\/geoip\/v[46]-[\da-f]+\.bin$/);
      return new Response(new Uint8Array(await readFile(join('public', path))));
    });
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    expect(globalThis.fetch).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it.each([
    '1.1.1.1',
    '104.21.59.19',
    '[2606:4700:4700::1111]',
    '2400:3200::',
  ] as const)('resolves bundled real shard for %s with valid coordinates using one asset fetch', async (ip) => {
    const coords = await resolveGeoCoordinates(ip);
    expect(coords).not.toBeNull();
    const [lon, lat] = coords!;
    expect(Number.isFinite(lon)).toBe(true);
    expect(Number.isFinite(lat)).toBe(true);
    expect(Math.abs(lon)).toBeLessThanOrEqual(180);
    expect(Math.abs(lat)).toBeLessThanOrEqual(90);
    expect([lon, lat]).not.toEqual([0, 0]);
    expect(fetchAsset).toHaveBeenCalledTimes(1);
  });

  it('maps IPv4-mapped and 6to4 IPv6 literals to the same bundled IPv4 shard coordinates', async () => {
    const base = await resolveGeoCoordinates('104.21.59.19');
    expect(base).not.toBeNull();
    expect(await resolveGeoCoordinates('::ffff:104.21.59.19')).toEqual(base);
    expect(await resolveGeoCoordinates('2002:6815:3b13::')).toEqual(base);
    expect(fetchAsset).toHaveBeenCalledTimes(3);
  });

  it('resolves adjacent IPv6 range boundaries accurately via binary search', async () => {
    const syntheticShard = gzipSync(
      packIpv6Ranges([
        [
          [0x2400, 0x31ff, 0, 0, 0, 0, 0, 0],
          [0x2400, 0x31ff, 0xffff, 0xffff, 0xffff, 0xffff, 0xffff, 0xffff],
          [153.014, -27.4731],
        ],
        [
          [0x2400, 0x3200, 0, 0, 0, 0, 0, 0],
          [0x2400, 0x3200, 0xffff, 0xffff, 0xffff, 0xffff, 0xffff, 0xffff],
          [120.155, 30.2742],
        ],
        [
          [0x2400, 0x3201, 0, 0, 0, 0, 0, 0],
          [0x2400, 0x3201, 0xffff, 0xffff, 0xffff, 0xffff, 0xffff, 0xffff],
          [153.014, -27.4731],
        ],
      ])
    );

    const cases = [
      ['2400:31ff:ffff:ffff:ffff:ffff:ffff:ffff', [153.014, -27.4731]],
      ['2400:3200::', [120.155, 30.2742]],
      ['2400:3200:ffff:ffff:ffff:ffff:ffff:ffff', [120.155, 30.2742]],
      ['2400:3201::', [153.014, -27.4731]],
    ] as const;

    for (const [ip, expected] of cases) {
      _clearGeoCache();
      fetchAsset.mockResolvedValueOnce(new Response(new Uint8Array(syntheticShard)));
      expect(await resolveGeoCoordinates(ip)).toEqual(expected);
    }
  });

  it('caches successful lookups for 24 hours', async () => {
    vi.useFakeTimers();
    await resolveGeoCoordinates('104.21.59.19');
    await resolveGeoCoordinates('104.21.59.19');
    expect(fetchAsset).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(24 * 60 * 60 * 1000);
    await resolveGeoCoordinates('104.21.59.19');
    expect(fetchAsset).toHaveBeenCalledTimes(2);
  });

  it('rejects private and malformed literals before asset lookup', async () => {
    for (const ip of ['10.0.0.1', '::ffff:127.0.0.1', '::ffff:1..1.1', 'invalid']) {
      expect(await resolveGeoCoordinates(ip)).toBeNull();
    }
    expect(fetchAsset).not.toHaveBeenCalled();
  });

  it('returns null for absent shards, gaps, truncated records, and invalid coordinates', async () => {
    const record = new ArrayBuffer(24);
    const view = new DataView(record);
    view.setUint32(4, 0xffffffff);
    for (const invalid of [NaN, Infinity, 181]) {
      view.setFloat64(8, invalid);
      fetchAsset.mockResolvedValueOnce(new Response(new Uint8Array(gzipSync(new Uint8Array(record)))));
      expect(await resolveGeoCoordinates('1.1.1.1')).toBeNull();
    }
    const packed = (bytes: Uint8Array) => new Response(new Uint8Array(gzipSync(bytes)));
    for (const response of [new Response(null, { status: 404 }), packed(new Uint8Array(24)), packed(new Uint8Array(1))]) {
      fetchAsset.mockResolvedValueOnce(response);
      expect(await resolveGeoCoordinates('1.1.1.1')).toBeNull();
    }
  });

  it('maintains valid attribution, metadata consistency, and Cloudflare asset limits', async () => {
    const geoipDir = join('public', 'geoip');
    const [licenseText, metadataRaw, prefixesRaw, entries] = await Promise.all([
      readFile(join(geoipDir, 'LICENSE.txt'), 'utf-8'),
      readFile(join(geoipDir, 'metadata.json'), 'utf-8'),
      readFile(join(geoipDir, 'prefixes.json'), 'utf-8'),
      readdir(geoipDir),
    ]);

    expect(licenseText).toContain('IP Geolocation by DB-IP (https://db-ip.com)');
    expect(licenseText).toContain('Creative Commons Attribution 4.0 International (CC BY 4.0)');
    expect(licenseText).toContain('https://creativecommons.org/licenses/by/4.0/');

    const metadata = JSON.parse(metadataRaw) as Record<string, unknown>;
    const prefixes = JSON.parse(prefixesRaw) as string[];
    const shardNames = entries.filter((name) => /^v[46]-[\da-f]+\.bin$/.test(name));

    expect(entries.some((name) => name.endsWith('.mmdb') || name.endsWith('.mmdb.gz'))).toBe(false);
    expect(licenseText).toContain(`Source: DB-IP IP to City Lite, ${String(metadata.releaseLabel)}`);

    let ipv4Shards = 0;
    let ipv6Shards = 0;
    let totalShardBytes = 0;
    let largestShardBytes = 0;
    let largestShard = '';

    for (const name of shardNames) {
      if (name.startsWith('v4-')) ipv4Shards += 1;
      if (name.startsWith('v6-')) ipv6Shards += 1;
      const fileStat = await stat(join(geoipDir, name));
      totalShardBytes += fileStat.size;
      if (fileStat.size > largestShardBytes) {
        largestShardBytes = fileStat.size;
        largestShard = name;
      }
      // Cloudflare Workers Static Assets per-file limit is 25 MiB
      expect(fileStat.size).toBeLessThan(25 * 1024 * 1024);
    }

    expect(ipv4Shards).toBeGreaterThanOrEqual(150);
    expect(ipv6Shards).toBeGreaterThanOrEqual(500);
    expect(entries.length).toBeLessThan(10_000);
    expect(metadata.ipv4Shards).toBe(ipv4Shards);
    expect(metadata.ipv6Shards).toBe(ipv6Shards);
    expect(metadata.totalShards).toBe(shardNames.length);
    expect(metadata.subdividedPrefixes).toBe(prefixes.length);
    expect(metadata.totalShardBytes).toBe(totalShardBytes);
    expect(metadata.largestShard).toBe(largestShard);
    expect(metadata.largestShardBytes).toBe(largestShardBytes);
  });
});

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { _clearGeoCache, resolveGeoCoordinates } from '../src/lib/security';

const fetchAsset = vi.hoisted(() => vi.fn());
vi.mock('@opennextjs/cloudflare', () => ({
  getCloudflareContext: () => ({ env: { ASSETS: { fetch: fetchAsset } } }),
}));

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

  // Reference coordinates from the December 2026 DB-IP City Lite MMDB.
  it.each([
    ['104.21.59.19', [-74.1724, 40.7357]],
    ['[2606:4700:4700::1111]', [-73.5674, 45.5019]],
    ['2400:31ff:ffff:ffff:ffff:ffff:ffff:ffff', [153.014, -27.4731]],
    ['2400:3200::', [120.155, 30.2742]],
    ['2400:3200:ffff:ffff:ffff:ffff:ffff:ffff', [120.155, 30.2742]],
    ['2400:3201::', [153.014, -27.4731]],
    ['::ffff:104.21.59.19', [-74.1724, 40.7357]],
    ['2002:6815:3b13::', [-74.1724, 40.7357]],
  ] as const)('resolves %s using one shard', async (ip, expected) => {
    expect(await resolveGeoCoordinates(ip)).toEqual(expected);
    expect(fetchAsset).toHaveBeenCalledTimes(1);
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
});

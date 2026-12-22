import { getCloudflareContext } from '@opennextjs/cloudflare';
import { isValidNonZeroCoord } from './chaosParams';
import subdividedPrefixes from '../../public/geoip/prefixes.json';

/**
 * Security utilities for SSRF protection and input validation in Edge runtime.
 */

/**
 * Parses a strictly canonical dotted-decimal IPv4 address (four octets 0..255, no leading zeros).
 * Rejects octal, hexadecimal, integer, or malformed representations.
 */
export function parseCanonicalIpv4(ip: string): [number, number, number, number] | null {
  if (!ip || typeof ip !== 'string') return null;
  const parts = ip.split('.');
  if (parts.length !== 4) return null;

  const octets: number[] = [];
  for (const part of parts) {
    if (!/^(0|[1-9]\d{0,2})$/.test(part)) return null;
    const val = Number(part);
    if (val > 255) return null;
    octets.push(val);
  }
  return [octets[0], octets[1], octets[2], octets[3]];
}

/**
 * Fully parses and expands any valid IPv6 address into exactly 8 16-bit words (0..0xffff).
 * Handles zero compression (::), leading zeros, brackets, and canonical embedded IPv4 notation.
 * Returns null if the address is not a syntactically valid IPv6 address.
 */
export function parseIpv6Words(ip: string): number[] | null {
  if (!ip || typeof ip !== 'string') return null;

  let clean = ip.trim().toLowerCase();
  if (clean.startsWith('[') && clean.endsWith(']')) {
    clean = clean.slice(1, -1);
  }

  // Handle embedded IPv4 at the end (e.g. ::ffff:192.168.1.1 or 0:0:0:0:0:ffff:127.0.0.1)
  const lastColon = clean.lastIndexOf(':');
  if (lastColon !== -1 && clean.slice(lastColon + 1).includes('.')) {
    const v4Part = clean.slice(lastColon + 1);
    const b = parseCanonicalIpv4(v4Part);
    if (!b) return null;
    const word1 = (b[0] << 8) | b[1];
    const word2 = (b[2] << 8) | b[3];
    clean = `${clean.slice(0, lastColon)}:${word1.toString(16)}:${word2.toString(16)}`;
  }

  const doubleColonIdx = clean.indexOf('::');
  if (doubleColonIdx !== -1) {
    if (clean.indexOf('::', doubleColonIdx + 2) !== -1) return null; // Only one "::" allowed
    const leftStr = clean.slice(0, doubleColonIdx);
    const rightStr = clean.slice(doubleColonIdx + 2);
    const leftWords = leftStr ? leftStr.split(':') : [];
    const rightWords = rightStr ? rightStr.split(':') : [];
    const missing = 8 - (leftWords.length + rightWords.length);
    if (missing < 1) return null;
    clean = [...leftWords, ...new Array(missing).fill('0'), ...rightWords].join(':');
  }

  const parts = clean.split(':');
  if (parts.length !== 8) return null;
  const words: number[] = [];
  for (const p of parts) {
    if (!/^[0-9a-f]{1,4}$/i.test(p)) return null;
    words.push(parseInt(p, 16));
  }
  return words;
}

/**
 * Checks whether an IP address belongs to a private, loopback, link-local,
 * cloud metadata, or reserved network (RFC 1918, RFC 3927, RFC 5735, RFC 4291, etc.).
 *
 * Supports IPv4, IPv6, IPv4-mapped IPv6, and integer representations.
 */
export function isPrivateIp(ip: string): boolean {
  if (!ip || typeof ip !== 'string') return true;

  let trimmed = ip.trim().toLowerCase();

  // Handle brackets in IPv6 like [::1]
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
    trimmed = trimmed.slice(1, -1);
  }

  // IPv6 checks (handles full normalization)
  if (trimmed.includes(':')) {
    const words = parseIpv6Words(trimmed);
    if (!words) {
      // Malformed IPv6 representation, reject as unsafe (fail-closed)
      return true;
    }

    // 1. Unspecified address (::/128)
    if (words.every(w => w === 0)) return true;

    // 2. Loopback address (::1/128)
    if (words.slice(0, 7).every(w => w === 0) && words[7] === 1) return true;

    // 3. IPv4-mapped IPv6 (::ffff:0:0/96 or ::ffff:a.b.c.d)
    if (words.slice(0, 5).every(w => w === 0) && words[5] === 0xffff) {
      const b0 = (words[6] >> 8) & 0xff;
      const b1 = words[6] & 0xff;
      const b2 = (words[7] >> 8) & 0xff;
      const b3 = words[7] & 0xff;
      return isPrivateIpv4Octets(b0, b1, b2, b3);
    }

    // 4. IPv4-compatible IPv6 (::/96 - deprecated RFC 4291)
    if (words.slice(0, 6).every(w => w === 0) && (words[6] !== 0 || words[7] > 1)) {
      const b0 = (words[6] >> 8) & 0xff;
      const b1 = words[6] & 0xff;
      const b2 = (words[7] >> 8) & 0xff;
      const b3 = words[7] & 0xff;
      return isPrivateIpv4Octets(b0, b1, b2, b3);
    }

    // 5. Unique Local Addresses (ULA, fc00::/7 -> fc00..fdff)
    if ((words[0] & 0xfe00) === 0xfc00) return true;

    // 6. Link-Local Unicast (fe80::/10 -> fe80..febf)
    if ((words[0] & 0xffc0) === 0xfe80) return true;

    // 7. Site-Local (deprecated RFC 3879, fec0::/10 -> fec0..feff)
    if ((words[0] & 0xffc0) === 0xfec0) return true;

    // 8. Multicast (ff00::/8)
    if ((words[0] & 0xff00) === 0xff00) return true;

    // 9. Discard prefix (100::/64, RFC 6666)
    if (words[0] === 0x100 && words[1] === 0 && words[2] === 0 && words[3] === 0) return true;

    // 10. Documentation prefix (2001:db8::/32, RFC 3849)
    if (words[0] === 0x2001 && words[1] === 0x0db8) return true;

    // 11. Benchmarking (2001:2::/48, RFC 5180)
    if (words[0] === 0x2001 && words[1] === 0x0002) return true;

    // 12. 6to4 (2002::/16, RFC 3056) - check embedded IPv4
    if (words[0] === 0x2002) {
      const b0 = (words[1] >> 8) & 0xff;
      const b1 = words[1] & 0xff;
      const b2 = (words[2] >> 8) & 0xff;
      const b3 = words[2] & 0xff;
      return isPrivateIpv4Octets(b0, b1, b2, b3);
    }

    // 13. NAT64 Well-Known Prefix (64:ff9b::/96, RFC 6052)
    if (words[0] === 0x0064 && words[1] === 0xff9b && words[2] === 0 && words[3] === 0 && words[4] === 0 && words[5] === 0) {
      const b0 = (words[6] >> 8) & 0xff;
      const b1 = words[6] & 0xff;
      const b2 = (words[7] >> 8) & 0xff;
      const b3 = words[7] & 0xff;
      return isPrivateIpv4Octets(b0, b1, b2, b3);
    }

    // 14. NAT64 Local-Use Prefix (64:ff9b:1::/48, RFC 8215)
    if (words[0] === 0x0064 && words[1] === 0xff9b && words[2] === 0x0001) {
      return true;
    }

    // 15. Teredo Prefix (2001::/32, RFC 4380)
    if (words[0] === 0x2001 && words[1] === 0x0000) {
      const s0 = (words[2] >> 8) & 0xff;
      const s1 = words[2] & 0xff;
      const s2 = (words[3] >> 8) & 0xff;
      const s3 = words[3] & 0xff;
      if (isPrivateIpv4Octets(s0, s1, s2, s3)) return true;

      const b0 = ((words[6] >> 8) & 0xff) ^ 0xff;
      const b1 = (words[6] & 0xff) ^ 0xff;
      const b2 = ((words[7] >> 8) & 0xff) ^ 0xff;
      const b3 = (words[7] & 0xff) ^ 0xff;
      return isPrivateIpv4Octets(b0, b1, b2, b3);
    }

    return false;
  }

  // Integer representation (e.g. 2130706433 -> 127.0.0.1)
  if (/^\d+$/.test(trimmed)) {
    const num = Number(trimmed);
    if (!isNaN(num) && num >= 0 && num <= 0xffffffff) {
      const b0 = (num >>> 24) & 255;
      const b1 = (num >>> 16) & 255;
      const b2 = (num >>> 8) & 255;
      const b3 = num & 255;
      return isPrivateIpv4Octets(b0, b1, b2, b3);
    }
    return true; // Out of range integer IP, treat as unsafe
  }

  // Canonical IPv4 check first
  const canonicalV4 = parseCanonicalIpv4(trimmed);
  if (canonicalV4) {
    return isPrivateIpv4Octets(canonicalV4[0], canonicalV4[1], canonicalV4[2], canonicalV4[3]);
  }

  // Obfuscated octal/hex IPv4 octets: validate strictly without permissive parseInt truncation
  const rawParts = trimmed.split('.');
  if (rawParts.length !== 4) {
    return true; // Malformed IP or non-standard format
  }

  const parts: number[] = [];
  for (const part of rawParts) {
    let val: number;
    if (/^0x[0-9a-f]+$/.test(part)) {
      val = parseInt(part, 16);
    } else if (/^0[0-7]+$/.test(part)) {
      val = parseInt(part, 8);
    } else if (/^(0|[1-9]\d{0,2})$/.test(part)) {
      val = Number(part);
    } else {
      return true; // Malformed or ambiguous octet (e.g. "019", "0xzz") — fail closed
    }

    if (isNaN(val) || val < 0 || val > 255) {
      return true;
    }
    parts.push(val);
  }

  return isPrivateIpv4Octets(parts[0], parts[1], parts[2], parts[3]);
}

function isPrivateIpv4Octets(b0: number, b1: number, b2: number, b3: number): boolean {
  // 0.0.0.0/8 (Current network)
  if (b0 === 0) return true;

  // 10.0.0.0/8 (Private network - RFC 1918)
  if (b0 === 10) return true;

  // 100.64.0.0/10 (Shared address space / Carrier-grade NAT - RFC 6598)
  if (b0 === 100 && b1 >= 64 && b1 <= 127) return true;

  // 127.0.0.0/8 (Loopback - RFC 1122)
  if (b0 === 127) return true;

  // 169.254.0.0/16 (Link-local & Cloud Metadata endpoint 169.254.169.254 - RFC 3927)
  if (b0 === 169 && b1 === 254) return true;

  // 172.16.0.0/12 (Private network: 172.16.0.0 - 172.31.255.255 - RFC 1918)
  if (b0 === 172 && b1 >= 16 && b1 <= 31) return true;

  // 192.0.0.0/24 (IETF Protocol Assignments - RFC 6890)
  if (b0 === 192 && b1 === 0 && b2 === 0) return true;

  // 192.0.2.0/24 (TEST-NET-1 - RFC 5737)
  if (b0 === 192 && b1 === 0 && b2 === 2) return true;

  // 192.168.0.0/16 (Private network - RFC 1918)
  if (b0 === 192 && b1 === 168) return true;

  // 198.18.0.0/15 (Network benchmark tests - RFC 2544)
  if (b0 === 198 && (b1 === 18 || b1 === 19)) return true;

  // 198.51.100.0/24 (TEST-NET-2 - RFC 5737)
  if (b0 === 198 && b1 === 51 && b2 === 100) return true;

  // 203.0.113.0/24 (TEST-NET-3 - RFC 5737)
  if (b0 === 203 && b1 === 0 && b2 === 113) return true;

  // 224.0.0.0/4 (Multicast - RFC 5771)
  if (b0 >= 224 && b0 <= 239) return true;

  // 240.0.0.0/4 (Reserved for future use - RFC 1112)
  if (b0 >= 240) return true;

  // 255.255.255.255 (Broadcast)
  if (b0 === 255 && b1 === 255 && b2 === 255 && b3 === 255) return true;

  return false;
}

export function isValidIpv6(ip: string): boolean {
  return parseIpv6Words(ip) !== null;
}

export interface ParsedHost {
  hostname: string;
  port: string;
  isIpv6: boolean;
  isIp: boolean;
}

/**
 * Parses a raw target host string into canonical hostname, validated optional port, and network type.
 * Supports bracketed IPv6 ([2606::1]:8080, [::ffff:1.1.1.1]), bare IPv6 (2606::1),
 * canonical dotted-decimal IPv4 (1.1.1.1:443), and FQDNs (example.com:8080).
 * Rejects protocols, paths, whitespace, credentials, invalid ports, and malformed IPv6.
 */
export function parseTargetHost(rawHost: string): ParsedHost | null {
  if (!rawHost || typeof rawHost !== 'string') return null;
  const host = rawHost.trim().toLowerCase();
  if (host.length === 0 || /[/?#@\\\s]/.test(host)) return null;

  // 1. Bracketed IPv6: [2606::1]:8080, [2606::1], or [::ffff:1.1.1.1]
  if (host.startsWith('[')) {
    const match = host.match(/^\[([0-9a-f:.]+)\](?::([1-9]\d{0,4}))?$/);
    if (!match) return null;
    const ip = match[1];
    const port = match[2] || '';
    if (port) {
      const portNum = Number(port);
      if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) return null;
    }
    if (!isValidIpv6(ip)) return null;
    return { hostname: ip, port, isIpv6: true, isIp: true };
  }

  if (host.includes('[') || host.includes(']')) return null;

  // 2. Host with port (single colon) or bare IPv6 (two or more colons)
  if (host.includes(':')) {
    const parts = host.split(':');
    if (parts.length === 2) {
      const [hostname, port] = parts;
      if (!hostname || !/^[1-9]\d{0,4}$/.test(port)) return null;
      const portNum = Number(port);
      if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) return null;
      return { hostname, port, isIpv6: false, isIp: parseCanonicalIpv4(hostname) !== null };
    }
    // 3. Bare IPv6
    if (!isValidIpv6(host)) return null;
    return { hostname: host, port: '', isIpv6: true, isIp: true };
  }

  // 4. Standard domain or canonical IPv4
  return { hostname: host, port: '', isIpv6: false, isIp: parseCanonicalIpv4(host) !== null };
}

/**
 * Extracts normalized lowercase hostnames from URLs, host[:port] tokens, or comma/whitespace-delimited lists.
 */
export function extractNormalizedHostnames(rawValues: Array<string | undefined | null>): Set<string> {
  const hosts = new Set<string>();
  for (const raw of rawValues) {
    if (typeof raw !== 'string') continue;
    const tokens = raw.split(/[\s,;]+/);
    for (const token of tokens) {
      const trimmed = token.trim().toLowerCase();
      if (!trimmed) continue;
      if (trimmed.includes('://')) {
        try {
          const parsedUrl = new URL(trimmed);
          const cleanHost = parsedUrl.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
          if (cleanHost) hosts.add(cleanHost);
        } catch {
          // Ignore malformed URL entries
        }
        continue;
      }
      const parsed = parseTargetHost(trimmed);
      if (parsed?.hostname) {
        hosts.add(parsed.hostname.toLowerCase().replace(/\.+$/, ''));
      } else if (/^[a-z0-9.-]+$/.test(trimmed)) {
        hosts.add(trimmed.replace(/\.+$/, ''));
      }
    }
  }
  return hosts;
}

/**
 * Collects self-hosted Gateway and Control Plane hostnames from runtime bindings,
 * process environment variables, and optional incoming request headers so the Control Plane
 * blocks self-referencing targets identically to the Data Plane Gateway.
 */
export function collectConfiguredSelfHosts(env?: unknown, req?: Request): Set<string> {
  const values: Array<string | undefined | null> = [
    process.env.DATA_PLANE_URL,
    process.env.GATEWAY_SELF_HOSTS,
    process.env.SELF_DOMAINS,
    process.env.CONTROL_PLANE_URL,
    process.env.AUTH_URL,
    process.env.NEXTAUTH_URL
  ];

  const readEnvObj = (obj: unknown) => {
    if (!obj || typeof obj !== 'object') return;
    const rec = obj as Record<string, unknown>;
    for (const key of ['DATA_PLANE_URL', 'GATEWAY_SELF_HOSTS', 'SELF_DOMAINS', 'CONTROL_PLANE_URL', 'AUTH_URL', 'NEXTAUTH_URL']) {
      if (typeof rec[key] === 'string') {
        values.push(rec[key] as string);
      }
    }
  };

  readEnvObj(env);
  try {
    const cf = getCloudflareContext();
    readEnvObj(cf?.env);
  } catch {
    // Outside Cloudflare runtime context
  }

  if (req) {
    try {
      values.push(new URL(req.url).hostname);
    } catch {
      // Ignore malformed request URL
    }
    values.push(req.headers.get('host'));
  }

  return extractNormalizedHostnames(values);
}

/**
 * Validates a target host string to prevent SSRF, internal network scanning,
 * self-hosted Gateway recursion loops, and command/protocol injection.
 * Supports FQDNs, canonical public IPv4, and public IPv6.
 * Mirrors the Data Plane Gateway host acceptance contract exactly.
 */
export function isValidTargetHost(rawHost: string, extraBlockedHosts?: Iterable<string>): boolean {
  const parsed = parseTargetHost(rawHost);
  if (!parsed) return false;

  const { hostname, isIpv6, isIp } = parsed;

  const configuredSelfHosts = collectConfiguredSelfHosts();
  if (configuredSelfHosts.has(hostname)) return false;

  if (extraBlockedHosts) {
    const normalizedExtra = extractNormalizedHostnames(Array.from(extraBlockedHosts));
    if (normalizedExtra.has(hostname)) return false;
  }

  // 1. IPv6 address (bracketed or bare)
  if (isIpv6) {
    return isValidIpv6(hostname) && !isPrivateIp(hostname);
  }

  // 2. Canonical dotted-decimal IPv4 address
  if (isIp) {
    return !isPrivateIp(hostname);
  }

  // 3. Length checks (RFC 1035: 1 to 253 characters)
  if (hostname.length === 0 || hostname.length > 253) return false;

  // 4. Disallowed private/special hostnames & TLDs
  const forbiddenExact = new Set([
    'localhost',
    'metadata',
    'metadata.google.internal',
    'instance-data',
    'router',
    'gateway',
    'broadcasthost'
  ]);
  if (forbiddenExact.has(hostname)) return false;

  // Block self-referencing service domains and worker-to-worker routing loop candidates.
  const blockedSelfDomains = new Set([
    'gateway.andrewwangdev.com',
    'panic.andrewwangdev.com',
    'panic.design',
    'gateway.panic.design'
  ]);
  if (blockedSelfDomains.has(hostname) || hostname.endsWith('.workers.dev')) return false;

  const forbiddenSuffixes = [
    '.localhost',
    '.local',
    '.internal',
    '.arpa',
    '.invalid',
    '.test',
    '.example',
    '.onion',
    '.corp',
    '.home',
    '.lan'
  ];
  for (const suffix of forbiddenSuffixes) {
    if (hostname.endsWith(suffix)) return false;
  }

  // 5. Reject non-canonical / obfuscated numeric IP literals (octal, hex, integer, malformed IPv4)
  if (/^[0-9.]+$/.test(hostname) || /^0x[0-9a-f.]+$/i.test(hostname)) {
    return false;
  }

  // 6. Hostname syntax validation (RFC 1123)
  // Must have at least one dot (e.g. domain.tld) to prevent querying single-word internal hosts
  if (!hostname.includes('.')) return false;

  // Labels must be separated by dots
  const labels = hostname.split('.');
  if (labels.some(label => label.length === 0 || label.length > 63)) return false;
  // TLD cannot be pure numeric or hex octet (prevents numeric IPv4 disguise fallback)
  if (/^(\d+|0x[0-9a-f]+)$/i.test(labels[labels.length - 1])) return false;

  // Validate each label
  for (const label of labels) {
    if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(label)) {
      return false;
    }
  }

  return true;
}

/**
 * Resolves all IPv4 (A) and IPv6 (AAAA) addresses for a target host via Cloudflare DoH.
 * If the host is already a raw IP literal, returns it directly without network DNS lookup.
 */
export async function resolveHostIps(rawHost: string): Promise<{ ips: string[]; primaryIp: string | null; error: boolean }> {
  const parsed = parseTargetHost(rawHost);
  if (!parsed) return { ips: [], primaryIp: null, error: false };

  if (parsed.isIp) {
    return { ips: [parsed.hostname], primaryIp: parsed.hostname, error: false };
  }

  const queryDns = async (qtype: 'A' | 'AAAA'): Promise<{ ips: string[]; error: boolean }> => {
    try {
      const dnsRes = await fetch(
        `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(parsed.hostname)}&type=${qtype}`,
        {
          headers: { accept: 'application/dns-json' },
          signal: AbortSignal.timeout(3000)
        }
      );
      if (!dnsRes.ok) {
        return { ips: [], error: true };
      }
      const dnsData = (await dnsRes.json()) as {
        Status?: number;
        Answer?: Array<{ type: number; data: string }>;
      };
      if (dnsData.Status === 0 && Array.isArray(dnsData.Answer)) {
        const expectedType = qtype === 'A' ? 1 : 28;
        const ips = dnsData.Answer.filter(a => a.type === expectedType && typeof a.data === 'string').map(a => a.data);
        return { ips, error: false };
      }
      if (dnsData.Status === 0 || dnsData.Status === 3) {
        return { ips: [], error: false };
      }
      return { ips: [], error: true };
    } catch (err) {
      console.warn(`DoH ${qtype} resolution error:`, err);
      return { ips: [], error: true };
    }
  };

  const [v4Res, v6Res] = await Promise.all([queryDns('A'), queryDns('AAAA')]);
  const hasError = v4Res.error || v6Res.error;
  const ips = [...v4Res.ips, ...v6Res.ips];
  const primaryIp = v4Res.ips[0] || v6Res.ips[0] || null;
  return { ips, primaryIp, error: hasError };
}

/**
 * Validates that a mutation request originates from the same site/origin.
 * Defense against cross-site/same-site CSRF on high-consequence user management routes.
 *
 * Dynamic Host comparison (parsed.host === host) is strictly compliant
 * with modern browser security specifications (WHATWG Fetch / RFC 7230). In browser environments,
 * Host and Origin are Forbidden Header Names that JavaScript cannot forge or spoof.
 * Using dynamic Host matching preserves essential multi-domain routing (e.g. panic.design,
 * panic.andrewwangdev.com, and Cloudflare preview environments) without compromising security.
 */
export function validateSameOrigin(req: Request): boolean {
  const origin = req.headers.get('origin');
  const referer = req.headers.get('referer');
  const target = origin || referer;

  // In standard browser fetch/forms, Origin or Referer is always attached.
  if (!target) {
    // Non-browser / Node test environments without origin headers allowed outside production
    return process.env.NODE_ENV !== 'production';
  }

  try {
    const parsed = new URL(target);
    const host = req.headers.get('host') || 'panic.andrewwangdev.com';
    // Localhost in development/test allowed outside production
    if (process.env.NODE_ENV !== 'production' && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')) {
      return true;
    }
    return parsed.host === host;
  } catch {
    return false;
  }
}

/** Cache successful W3 lookups across requests in the same isolate. */
const geoCache = new Map<string, { coords: [number, number]; timestamp: number }>();
const GEO_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const geoSubdivisions = new Set(subdividedPrefixes);

export function _clearGeoCache(): void {
  geoCache.clear();
}

function geoAddress(ip: string): Uint8Array | null {
  const literal = ip.trim().replace(/^\[(.*)\]$/, '$1');
  if (literal.includes('.')) {
    const tail = literal.slice(literal.lastIndexOf(':') + 1).split('.');
    if (tail.length !== 4 || tail.some(octet => !/^(0|[1-9]\d{0,2})$/.test(octet) || Number(octet) > 255)) return null;
    if (!literal.includes(':')) return Uint8Array.from(tail.map(Number));
  }
  const words = parseIpv6Words(literal);
  if (!words) return null;
  const bytes = Uint8Array.from(words.flatMap(word => [word >>> 8, word & 255]));
  // MMDB iteration emits the IPv4 subtree once. These DB-IP IPv6 prefixes alias it.
  if (words.slice(0, 5).every(word => word === 0) && (words[5] === 0 || words[5] === 0xffff)) return bytes.subarray(12);
  if (words[0] === 0x2002) return bytes.subarray(2, 6);
  if (words[0] === 0x2001 && words[1] === 0) return bytes.subarray(4, 8);
  return bytes;
}

function lookupRange(buffer: ArrayBuffer, address: Uint8Array): [number, number] | null {
  const width = address.length;
  const stride = 2 * width + 16;
  if (buffer.byteLength % stride !== 0) return null;
  const view = new DataView(buffer);
  function compare(offset: number) {
    for (let i = 0; i < width; i++) {
      const difference = address[i] - view.getUint8(offset + i);
      if (difference !== 0) return difference;
    }
    return 0;
  }
  let low = 0, high = buffer.byteLength / stride - 1;
  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const offset = mid * stride;
    if (compare(offset) < 0) high = mid - 1;
    else if (compare(offset + width) > 0) low = mid + 1;
    else {
      const coordOffset = offset + 2 * width;
      const coords = [view.getFloat64(coordOffset), view.getFloat64(coordOffset + 8)];
      return isValidNonZeroCoord(coords) ? coords : null;
    }
  }
  return null;
}

export async function resolveGeoCoordinates(ip: string): Promise<[number, number] | null> {
  if (!ip || isPrivateIp(ip)) return null;

  const cached = geoCache.get(ip);
  const now = Date.now();
  if (cached && (now - cached.timestamp) < GEO_CACHE_TTL_MS) {
    return cached.coords;
  }

  try {
    const address = geoAddress(ip);
    if (!address) return null;
    const hex = Array.from(address, byte => byte.toString(16).padStart(2, '0')).join('');
    let shard = `v${address.length === 4 ? 4 : 6}-${hex.slice(0, 2)}`;
    for (let i = 2; i < hex.length && geoSubdivisions.has(shard); i++) shard += hex[i];
    const assets = getCloudflareContext().env.ASSETS;
    if (!assets) return null;
    const response = await assets.fetch(`https://assets.local/geoip/${shard}.bin`);
    if (!response.ok || !response.body || response.headers.get('content-type')?.includes('text/html')) return null;
    const records = response.body.pipeThrough(new DecompressionStream('gzip'));
    const coords = lookupRange(await new Response(records).arrayBuffer(), address);
    if (coords) {
      geoCache.set(ip, { coords, timestamp: now });
      if (geoCache.size > 1000) {
        const firstKey = geoCache.keys().next().value;
        if (firstKey) geoCache.delete(firstKey);
      }
      return coords;
    }
  } catch (geoErr) {
    console.warn(`[Geo] W3 resolution failed for ${ip}:`, geoErr);
  }
  return null;
}

import dns from 'node:dns/promises';
import net from 'node:net';

export interface SsrfCheckResult {
  allowed: boolean;
  reason?: string;
  normalizedUrl?: string;
  ip?: string;
}

/**
 * Checks whether an IPv4 address is in a private, loopback, link-local,
 * CGNAT, broadcast, multicast, or reserved range.
 */
export function isPrivateOrReservedIPv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => parseInt(p, 10));
  if (parts.length !== 4 || parts.some((p) => isNaN(p) || p < 0 || p > 255)) {
    return true; // Malformed IPv4 is treated as unsafe
  }

  const [a, b] = parts;

  // 0.0.0.0/8 (Current network / broadcast)
  if (a === 0) return true;

  // 10.0.0.0/8 (Private)
  if (a === 10) return true;

  // 127.0.0.0/8 (Loopback)
  if (a === 127) return true;

  // 100.64.0.0/10 (Carrier-grade NAT / CGNAT: 100.64.0.0 - 100.127.255.255)
  if (a === 100 && b >= 64 && b <= 127) return true;

  // 169.254.0.0/16 (Link-local / cloud metadata)
  if (a === 169 && b === 254) return true;

  // 172.16.0.0/12 (Private: 172.16.0.0 - 172.31.255.255)
  if (a === 172 && b >= 16 && b <= 31) return true;

  // 192.0.0.0/24 (IETF Protocol Assignments)
  if (a === 192 && b === 0 && parts[2] === 0) return true;

  // 192.0.2.0/24 (TEST-NET-1)
  if (a === 192 && b === 0 && parts[2] === 2) return true;

  // 192.168.0.0/16 (Private)
  if (a === 192 && b === 168) return true;

  // 198.18.0.0/15 (Benchmarking)
  if (a === 198 && (b === 18 || b === 19)) return true;

  // 198.51.100.0/24 (TEST-NET-2)
  if (a === 198 && b === 51 && parts[2] === 100) return true;

  // 203.0.113.0/24 (TEST-NET-3)
  if (a === 203 && b === 0 && parts[2] === 113) return true;

  // 224.0.0.0/4 (Multicast: 224.0.0.0 - 239.255.255.255)
  if (a >= 224 && a <= 239) return true;

  // 240.0.0.0/4 (Reserved / Future use & 255.255.255.255 broadcast)
  if (a >= 240) return true;

  return false;
}

/**
 * Checks whether an IPv6 address is in a private, loopback, link-local,
 * multicast, or IPv4-mapped private range.
 */
export function isPrivateOrReservedIPv6(ip: string): boolean {
  const normalized = ip.toLowerCase();

  // :: (Unspecified) and ::1 (Loopback)
  if (normalized === '::' || normalized === '::1' || normalized === '0:0:0:0:0:0:0:0' || normalized === '0:0:0:0:0:0:0:1') {
    return true;
  }

  // IPv4-mapped IPv6 (::ffff:192.168.1.1 or ::ffff:c0a8:0101)
  if (normalized.startsWith('::ffff:') || normalized.startsWith('0:0:0:0:0:ffff:')) {
    const after = normalized.split('ffff:')[1];
    if (after && net.isIPv4(after)) {
      return isPrivateOrReservedIPv4(after);
    }
    return true; // Non-standard or hex mapped IPv4 treated as unsafe
  }

  // Unique local addresses (fc00::/7 -> fc00:: through fdff::)
  if (normalized.startsWith('fc') || normalized.startsWith('fd')) {
    return true;
  }

  // Link-local unicast (fe80::/10 -> fe80:: through febf::)
  if (
    normalized.startsWith('fe8') ||
    normalized.startsWith('fe9') ||
    normalized.startsWith('fea') ||
    normalized.startsWith('feb')
  ) {
    return true;
  }

  // Multicast (ff00::/8)
  if (normalized.startsWith('ff')) {
    return true;
  }

  // Documentation / discard prefix (2001:db8::/32, 100::/64)
  if (normalized.startsWith('2001:db8') || normalized.startsWith('2001:0db8') || normalized.startsWith('100:')) {
    return true;
  }

  return false;
}

export function isPrivateOrReservedIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    return isPrivateOrReservedIPv4(ip);
  }
  if (net.isIPv6(ip)) {
    return isPrivateOrReservedIPv6(ip);
  }
  return true; // Unknown IP format is rejected
}

/**
 * Validates a target URL against SSRF attacks:
 * - Only allows http/https (or internal 'project://preview' scheme)
 * - Explicitly rejects file:, data:, gopher:, ftp:, etc.
 * - Resolves hostname via DNS and verifies none of the resolved IPs are in private/reserved ranges
 */
export async function validateUrlForSsrf(urlStr: string): Promise<SsrfCheckResult> {
  if (!urlStr || typeof urlStr !== 'string') {
    return { allowed: false, reason: 'URL must be a non-empty string.' };
  }

  const trimmed = urlStr.trim();

  // Allow internal preview scheme
  if (trimmed === 'project://preview' || trimmed.startsWith('project://preview/')) {
    return { allowed: true, normalizedUrl: trimmed };
  }

  let parsed: URL;
  try {
    const withProto = trimmed.startsWith('//')
      ? `https:${trimmed}`
      : /^https?:\/\//i.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;
    parsed = new URL(withProto);
  } catch {
    return { allowed: false, reason: 'Invalid URL format.' };
  }

  // Check scheme
  const proto = parsed.protocol.toLowerCase();
  if (proto !== 'http:' && proto !== 'https:') {
    return { allowed: false, reason: `Unsupported protocol "${proto}". Only http and https are allowed.` };
  }

  // Remove trailing dot for FQDN
  const hostname = parsed.hostname.replace(/\.$/, '').toLowerCase();
  if (!hostname) {
    return { allowed: false, reason: 'URL is missing a hostname.' };
  }

  // Fast-path known safe internal check or direct IP checks
  if (hostname === 'localhost' || hostname.endsWith('.localhost') || hostname.endsWith('.local') || hostname.endsWith('.internal')) {
    return { allowed: false, reason: `Resolution to local domain "${hostname}" is blocked.` };
  }

  // Direct IP literal in URL
  if (net.isIP(hostname)) {
    if (isPrivateOrReservedIp(hostname)) {
      return { allowed: false, reason: `Direct access to private/reserved IP "${hostname}" is blocked.`, ip: hostname };
    }
    return { allowed: true, normalizedUrl: parsed.toString(), ip: hostname };
  }

  // Resolve hostname via DNS
  try {
    const addresses = await dns.lookup(hostname, { all: true });
    if (!addresses || addresses.length === 0) {
      return { allowed: false, reason: `Could not resolve hostname "${hostname}".` };
    }

    for (const record of addresses) {
      if (isPrivateOrReservedIp(record.address)) {
        return {
          allowed: false,
          reason: `Hostname "${hostname}" resolved to private/reserved IP "${record.address}". Access blocked.`,
          ip: record.address,
        };
      }
    }

    return {
      allowed: true,
      normalizedUrl: parsed.toString(),
      ip: addresses[0]?.address,
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return { allowed: false, reason: `DNS lookup failed for "${hostname}": ${msg}` };
  }
}

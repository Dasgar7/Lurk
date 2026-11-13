import { describe, it, expect } from 'vitest';
import {
  isPrivateOrReservedIPv4,
  isPrivateOrReservedIPv6,
  isPrivateOrReservedIp,
  validateUrlForSsrf,
} from '../server/ssrf';

describe('SSRF Protection & IP Validation', () => {
  describe('IPv4 Private & Reserved Detection', () => {
    it('blocks loopback (127.0.0.0/8)', () => {
      expect(isPrivateOrReservedIPv4('127.0.0.1')).toBe(true);
      expect(isPrivateOrReservedIPv4('127.255.255.254')).toBe(true);
    });

    it('blocks private network ranges (10/8, 172.16/12, 192.168/16)', () => {
      expect(isPrivateOrReservedIPv4('10.0.0.1')).toBe(true);
      expect(isPrivateOrReservedIPv4('10.255.255.255')).toBe(true);
      expect(isPrivateOrReservedIPv4('172.16.0.1')).toBe(true);
      expect(isPrivateOrReservedIPv4('172.31.255.255')).toBe(true);
      expect(isPrivateOrReservedIPv4('192.168.1.1')).toBe(true);
      expect(isPrivateOrReservedIPv4('192.168.0.254')).toBe(true);
    });

    it('blocks cloud metadata / link-local (169.254.0.0/16)', () => {
      expect(isPrivateOrReservedIPv4('169.254.169.254')).toBe(true);
      expect(isPrivateOrReservedIPv4('169.254.1.1')).toBe(true);
    });

    it('blocks Carrier-Grade NAT / CGNAT (100.64.0.0/10)', () => {
      expect(isPrivateOrReservedIPv4('100.64.0.1')).toBe(true);
      expect(isPrivateOrReservedIPv4('100.127.255.255')).toBe(true);
    });

    it('blocks broadcast, current network, and multicast (0.0.0.0/8, 224/4, 240/4)', () => {
      expect(isPrivateOrReservedIPv4('0.0.0.0')).toBe(true);
      expect(isPrivateOrReservedIPv4('224.0.0.1')).toBe(true);
      expect(isPrivateOrReservedIPv4('240.0.0.1')).toBe(true);
      expect(isPrivateOrReservedIPv4('255.255.255.255')).toBe(true);
    });

    it('allows legitimate public IPv4 addresses', () => {
      expect(isPrivateOrReservedIPv4('8.8.8.8')).toBe(false);
      expect(isPrivateOrReservedIPv4('1.1.1.1')).toBe(false);
      expect(isPrivateOrReservedIPv4('93.184.216.34')).toBe(false); // example.com
    });
  });

  describe('IPv6 Private & Reserved Detection', () => {
    it('blocks loopback (::1)', () => {
      expect(isPrivateOrReservedIPv6('::1')).toBe(true);
    });

    it('blocks unique local (fc00::/7)', () => {
      expect(isPrivateOrReservedIPv6('fc00::1')).toBe(true);
      expect(isPrivateOrReservedIPv6('fd12:3456:789a::1')).toBe(true);
    });

    it('blocks link-local (fe80::/10)', () => {
      expect(isPrivateOrReservedIPv6('fe80::1')).toBe(true);
    });

    it('blocks IPv4-mapped IPv6 pointing to private addresses', () => {
      expect(isPrivateOrReservedIPv6('::ffff:127.0.0.1')).toBe(true);
      expect(isPrivateOrReservedIPv6('::ffff:10.0.0.1')).toBe(true);
      expect(isPrivateOrReservedIPv6('::ffff:192.168.1.1')).toBe(true);
      expect(isPrivateOrReservedIPv6('::ffff:169.254.169.254')).toBe(true);
    });
  });

  describe('URL SSRF Validation', () => {
    it('allows internal project preview scheme', async () => {
      const res = await validateUrlForSsrf('project://preview');
      expect(res.allowed).toBe(true);
    });

    it('rejects unsafe protocols (file:, data:, gopher:, ftp:)', async () => {
      expect((await validateUrlForSsrf('file:///etc/passwd')).allowed).toBe(false);
      expect((await validateUrlForSsrf('data:text/html,<script>alert(1)</script>')).allowed).toBe(false);
      expect((await validateUrlForSsrf('gopher://127.0.0.1:6379/_flushall')).allowed).toBe(false);
      expect((await validateUrlForSsrf('ftp://10.0.0.1/file')).allowed).toBe(false);
    });

    it('blocks direct access to loopback and private IPs via URL', async () => {
      expect((await validateUrlForSsrf('http://127.0.0.1/admin')).allowed).toBe(false);
      expect((await validateUrlForSsrf('http://169.254.169.254/latest/meta-data')).allowed).toBe(false);
      expect((await validateUrlForSsrf('http://10.0.0.1:8080')).allowed).toBe(false);
      expect((await validateUrlForSsrf('http://192.168.1.1')).allowed).toBe(false);
      expect((await validateUrlForSsrf('http://[::1]:3000')).allowed).toBe(false);
    });

    it('blocks localhost domain aliases', async () => {
      expect((await validateUrlForSsrf('http://localhost:3000')).allowed).toBe(false);
      expect((await validateUrlForSsrf('http://api.localhost/secret')).allowed).toBe(false);
      expect((await validateUrlForSsrf('http://myhost.local')).allowed).toBe(false);
      expect((await validateUrlForSsrf('http://database.internal')).allowed).toBe(false);
    });
  });
});

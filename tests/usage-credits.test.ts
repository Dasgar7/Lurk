import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { signUid, verifyUid, LurkUser } from '../server/auth';
import { ConcurrentJsonUsageStore, getUtcDayKey } from '../server/usage';
import { config } from '../server/config';

describe('Credit Accounting & Cookie Reset Prevention', () => {
  const secret = 'test-cookie-secret-key-98765';
  const testDataFile = path.join(process.cwd(), 'data', 'test-usage.json');
  let store: ConcurrentJsonUsageStore;

  beforeEach(() => {
    if (fs.existsSync(testDataFile)) {
      fs.unlinkSync(testDataFile);
    }
    store = new ConcurrentJsonUsageStore(testDataFile);
  });

  afterEach(() => {
    if (fs.existsSync(testDataFile)) {
      try {
        fs.unlinkSync(testDataFile);
      } catch {}
    }
  });

  describe('HMAC Signed Cookie Validation', () => {
    it('signs and verifies a valid user ID', () => {
      const uid = 'user-abc-1234';
      const signed = signUid(uid, secret);
      expect(signed).toContain(uid);
      expect(signed).toContain('.');

      const verified = verifyUid(signed, secret);
      expect(verified).toBe(uid);
    });

    it('rejects tampered cookie value', () => {
      const uid = 'user-abc-1234';
      const signed = signUid(uid, secret);
      const tampered = signed.replace('user-abc', 'user-xyz');

      expect(verifyUid(tampered, secret)).toBeNull();
    });

    it('rejects cookie signed with different secret', () => {
      const uid = 'user-abc-1234';
      const signed = signUid(uid, 'different-secret');

      expect(verifyUid(signed, secret)).toBeNull();
    });

    it('rejects malformed cookies without signatures', () => {
      expect(verifyUid('just-a-plain-string', secret)).toBeNull();
      expect(verifyUid('', secret)).toBeNull();
    });
  });

  describe('Dual-Key Quota & Cookie-Wipe Abuse Prevention', () => {
    it('records usage against both UID and IP', async () => {
      const day = getUtcDayKey();
      const user: LurkUser = {
        id: 'uid-alice',
        ip: '198.51.100.25',
        kind: 'anon',
        owner: false,
      };

      await store.recordUsage(user, day, 100);

      const usage = store.getCombinedUsage(user.id, user.ip, day);
      expect(usage.uidUsage).toBe(100);
      expect(usage.ipUsage).toBe(100);
      expect(usage.effectiveUsage).toBe(100);
      expect(usage.remaining).toBe(config.dailyCredits - 100);
    });

    it('prevents quota reset when an anonymous user wipes their cookie', async () => {
      const day = getUtcDayKey();
      const ip = '203.0.113.88';

      // 1. Initial user burns 450 credits
      const initialUser: LurkUser = {
        id: 'uid-old-session',
        ip,
        kind: 'anon',
        owner: false,
      };
      await store.recordUsage(initialUser, day, 450);

      const check1 = store.getCombinedUsage(initialUser.id, initialUser.ip, day);
      expect(check1.effectiveUsage).toBe(450);
      expect(check1.remaining).toBe(config.dailyCredits - 450); // e.g. 50 remaining

      // 2. User wipes browser cookies -> gets assigned a brand new UID from the same IP
      const wipedCookieUser: LurkUser = {
        id: 'uid-brand-new-wiped-session',
        ip,
        kind: 'anon',
        owner: false,
        isNewUid: true,
      };

      // 3. New UID has 0 uidUsage, BUT IP usage is 450! Combined usage takes max(uid, ip)
      const check2 = store.getCombinedUsage(wipedCookieUser.id, wipedCookieUser.ip, day);
      expect(check2.uidUsage).toBe(0);
      expect(check2.ipUsage).toBe(450);
      expect(check2.effectiveUsage).toBe(450);
      expect(check2.remaining).toBe(config.dailyCredits - 450);

      // Verify hasAvailableCredits correctly blocks an operation requiring 60 credits
      expect(store.hasAvailableCredits(wipedCookieUser, day, 60)).toBe(false);
    });
  });
});

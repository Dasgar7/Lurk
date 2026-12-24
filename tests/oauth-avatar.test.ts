import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

describe('OAuth avatar rendering', () => {
  it('loads external profile photos with a blank referrer and a fallback', () => {
    const avatar = fs.readFileSync(path.join(process.cwd(), 'src/components/UserAvatar.tsx'), 'utf8');
    expect(avatar).toContain('referrerPolicy="no-referrer"');
    expect(avatar).toContain('onError');
    expect(avatar).toContain('UserRound');

    for (const file of ['src/components/AccountMenu.tsx', 'src/components/HomeView.tsx']) {
      const text = fs.readFileSync(path.join(process.cwd(), file), 'utf8');
      expect(text).toContain('UserAvatar');
    }
  });
});

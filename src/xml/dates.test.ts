import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import type * as Dates from './dates.ts';
import { dateStamp, isLanguage, stampDate, stampOffset, stampTime } from './dates.ts';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('dateStamp', () => {
  it('stamps a date in local time with its offset either side of UTC, and reads back', () => {
    for (const [zone, offset] of [
      ['America/New_York', '-0500'],
      ['Asia/Kolkata', '+0530'],
    ] as const) {
      vi.stubEnv('TZ', zone);
      const date = new Date(2026, 10, 2, 9, 5, 7);
      expect(dateStamp(date)).toBe(`2026-11-02 09:05:07 ${offset}`);
      expect(stampDate(dateStamp(date))).toEqual(date);
    }
  });
});

describe('localLanguage', () => {
  it('is the language of the computer, which dates can be written in', async () => {
    const { localLanguage } = await vi.importActual<typeof Dates>('./dates.ts');
    const options = new Intl.DateTimeFormat().resolvedOptions();
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({
      ...options,
      locale: 'fr-FR',
    });
    expect(localLanguage()).toBe('fr-FR');
    expect(isLanguage('fr-FR')).toBe(true);
  });
});

describe('stampDate', () => {
  it('refuses a text that is no stamp', () => {
    expect(() => stampDate('today')).toThrow('Unreadable binder date: "today"');
  });
});

describe('a stamp in an offset given', () => {
  it('is the same in any time zone, and writes the moment in that offset', () => {
    const moment = new Date(Date.UTC(2026, 10, 2, 4, 5, 7));
    const stamps = ['America/New_York', 'Asia/Kolkata'].map((zone) => {
      vi.stubEnv('TZ', zone);
      return [dateStamp(moment, -300), dateStamp(moment, 330)];
    });
    expect(stamps).toEqual([
      ['2026-11-01 23:05:07 -0500', '2026-11-02 09:35:07 +0530'],
      ['2026-11-01 23:05:07 -0500', '2026-11-02 09:35:07 +0530'],
    ]);
  });

  it('is written back as it was, from its moment and its offset', () => {
    for (const stamp of ['2026-10-31 01:13:04 -0400', '2026-03-08 02:30:00 +0545']) {
      expect(dateStamp(new Date(stampTime(stamp)), stampOffset(stamp))).toBe(stamp);
    }
  });

  it('has an offset only when it ends in one', () => {
    expect(stampOffset('2026-10-31 01:13:04 -0400')).toBe(-240);
    expect(() => stampOffset('2026-10-31 01:13:04')).toThrow(
      'Unreadable binder date: "2026-10-31 01:13:04"',
    );
  });
});

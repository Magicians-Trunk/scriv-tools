import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { formatDate } from './date-patterns.ts';
import { DATE_STYLES, isLanguage, stampMoment, styledDate, TIME_STYLES } from './dates.ts';

/** Friday, 2 January 2026, at 15:04:05.678 in New York. */
const MOMENT = { at: new Date(Date.UTC(2026, 0, 2, 20, 4, 5, 678)), timeZone: 'America/New_York' };

/** The moment in a pattern, in US English unless the test gives another language. */
const written = (pattern: string, language = 'en-US') => formatDate(MOMENT, pattern, language);

/** A day in a pattern, at noon in UTC. */
const onDay = (day: string, pattern: string, language: string) =>
  formatDate({ at: new Date(`${day}T12:00:00Z`), timeZone: 'UTC' }, pattern, language);

/** A time of 2 January 2026 in UTC, in a pattern. */
const atTime = (time: string, pattern: string) =>
  formatDate({ at: new Date(`2026-01-02T${time}Z`), timeZone: 'UTC' }, pattern, 'en-US');

/** The offsets of a time zone. */
const offsets = (timeZone: string) =>
  formatDate({ at: MOMENT.at, timeZone }, 'X XXX x ZZZZZ', 'en-US');

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('a date in a Unicode date pattern', () => {
  it.each([
    ['G GGGG GGGGG', 'AD Anno Domini A'],
    ['y yy yyyy yyyyyy u U r', '2026 26 2026 002026 2026 2026 2026'],
    ['Q QQ QQQ QQQQ QQQQQ q', '1 01 Q1 1st quarter 1 1'],
    ['M MM MMM MMMM MMMMM L LLLL', '1 01 Jan January J 1 January'],
    ['d dd D DDD F g', '2 02 2 002 1 2461043'],
    ['E EEE EEEE EEEEE EEEEEE', 'Fri Fri Friday F Fr'],
    ['e ee eee eeee c ccc cccc', '6 06 Fri Friday 6 Fri Friday'],
    ['h hh H HH K k', '3 03 15 15 3 15'],
    ['a aaaa aaaaa', 'PM PM p'],
    ['B BBBB', 'in the afternoon in the afternoon'],
    ['m mm s ss S SSS SSSS A', '4 04 5 05 6 678 6780 54245678'],
    ['z zzzz O OOOO', 'EST Eastern Standard Time GMT-5 GMT-05:00'],
    ['v vvvv', 'ET Eastern Time'],
    ['Z ZZZZ ZZZZZ', '-0500 GMT-05:00 -05:00'],
    ['X XX XXX x xx xxx', '-05 -0500 -05:00 -05 -0500 -05:00'],
    ["h 'o''clock' ''a''", "3 o'clock 'PM'"],
  ])('writes %s', (pattern, expected) => {
    expect(written(pattern)).toBe(expected);
  });

  it('writes 12 and 24 for midnight, where the field counts from 1', () => {
    const midnight = { at: new Date(Date.UTC(2026, 0, 2)), timeZone: 'UTC' };
    expect(formatDate(midnight, 'h H K k', 'en-US')).toBe('12 0 0 24');
  });

  it('writes an offset of UTC as Z, or in digits, and one with minutes', () => {
    expect(offsets('UTC')).toBe('Z Z +00 Z');
    expect(offsets('Asia/Kolkata')).toBe('+0530 +05:30 +0530 +05:30');
  });

  it("numbers the weeks by the language's rule", () => {
    expect(onDay('2027-01-01', 'YYYY w W e', 'en-US')).toBe('2027 1 1 6');
    expect(onDay('2027-01-01', 'YYYY w W e', 'fr-FR')).toBe('2026 53 0 5');
    expect(onDay('2025-12-30', 'YYYY w', 'fr-FR')).toBe('2026 1');
    expect(onDay('2026-06-15', 'YYYY w W', 'fr-FR')).toBe('2026 25 3');
  });

  it('writes names in the language, and a month in its form inside a date', () => {
    expect(written('EEEE d MMMM yyyy', 'fr-FR')).toBe('vendredi 2 janvier 2026');
    expect(written('d MMMM | LLLL', 'ru-RU')).toBe('2 января | январь');
  });

  it.each([
    ['MMMMMM', 'en-US'],
    ['EEEEEEE', 'en-US'],
    ['GGGGGG', 'en-US'],
    ['BBBBBB', 'en-US'],
    ['aaaaaa', 'en-US'],
    ['zzzzz', 'en-US'],
    ['OOOOO', 'en-US'],
    ['xxxxxx', 'en-US'],
    ['ZZZZZZ', 'en-US'],
    ['QQQQQQ', 'en-US'],
    ['VV', 'en-US'],
  ])('stops on %s in %s', (pattern, language) => {
    expect(() => written(pattern, language)).toThrow(`date pattern ${pattern}`);
  });

  it('names noon on the hour alone, by the fields that the pattern has', () => {
    expect(atTime('12:00:00', 'h:mm:ss b')).toBe('12:00:00 noon');
    expect(atTime('12:30:00', 'h b')).toBe('12 noon');
    expect(atTime('12:30:00', 'h:mm b')).toBe('12:30 PM');
    expect(atTime('12:00:07', 'h:mm:ss b')).toBe('12:00:07 PM');
    expect(atTime('12:00:00', 'B')).toBe('noon');
    expect(atTime('00:00:00', 'B')).toBe('in the morning');
    expect(atTime('12:30:00', 'h:mm B')).toBe('12:30 in the afternoon');
  });

  it.each([
    ['fr-CA', 'EEEEEE, QQQ, QQQQ', 've, T1, 1er trimestre'],
    ['es-ES', 'EEEEEE, QQQ, QQQQ', 'VI, T1, 1.er trimestre'],
    ['es-US', 'EEEEEE, QQQ, QQQQ', 'VI, T1, 1er trimestre'],
    ['fa-IR', 'QQQQQ', '۴'],
  ])('writes the names of %s that the macOS table gives', (language, pattern, expected) => {
    expect(written(pattern, language)).toBe(expected);
  });
});

it('writes a year before 100 with its own zone, weekday and day of the year', () => {
  const at = new Date('0099-03-01T10:00:00Z');
  expect(formatDate({ at, timeZone: 'UTC' }, 'yyyy D e Z', 'en-US')).toBe('0099 60 1 +0000');
});

describe('a binder date', () => {
  const STAMP = '2026-10-31 01:13:04 -0400';

  it("has the name of this computer's time zone where the offset is the same", () => {
    vi.stubEnv('TZ', 'America/New_York');
    expect(styledDate(stampMoment(STAMP), TIME_STYLES.long, 'en-US')).toBe('1:13:04\u202FAM EDT');
  });

  it('has the date and time of its stamp on every machine', () => {
    vi.stubEnv('TZ', 'Asia/Kolkata');
    const moment = stampMoment(STAMP);
    expect(styledDate(moment, DATE_STYLES.full, 'en-US')).toBe('Saturday, October 31, 2026');
    expect(styledDate(moment, TIME_STYLES.full, 'en-US')).toBe('1:13:04\u202FAM GMT-04:00');
    expect(stampMoment('2026-10-31 01:13:04 +0545').timeZone).toBe('+05:45');
  });
});

describe("the name of this computer's time zone", () => {
  // Node takes a new `TZ` from `process.env` in a running program too.
  it.each(['UTC', 'GMT', 'Etc/UTC', 'Etc/UCT', 'Zulu', 'Etc/Greenwich', ''])(
    'is that of macOS for UTC where TZ is "%s"',
    (zone) => {
      vi.stubEnv('TZ', zone);
      const moment = { at: MOMENT.at };
      expect(formatDate(moment, 'z zzzz V ZZZZ', 'en-US')).toBe(
        'GMT Greenwich Mean Time utc GMT+00:00',
      );
      expect(styledDate(moment, TIME_STYLES.full, 'en-US')).toBe(
        '8:04:05\u202FPM Greenwich Mean Time',
      );
    },
  );

  it.each([
    ['UTC', 'GMT Greenwich Mean Time utc'],
    ['America/New_York', 'GMT-5 GMT-05:00 unk'],
    ['Asia/Kolkata', 'GMT+5:30 GMT+05:30 unk'],
  ])('goes by the clock where Intl has no name for the zone: %s', (zone, named) => {
    vi.stubEnv('TZ', zone);
    // As where `TZ` is a rule such as `EST5`, whatever the types say.
    const unnamed = Object.assign(new Intl.DateTimeFormat().resolvedOptions(), {
      timeZone: undefined,
    });
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue(unnamed);
    expect(formatDate({ at: MOMENT.at }, 'z zzzz V', 'en-US')).toBe(named);
  });
});

describe('a language', () => {
  it('is one that dates can be written in', () => {
    expect(['en-US', 'fr', 'not a language', 'xx-XX'].map(isLanguage)).toEqual([
      true,
      true,
      false,
      false,
    ]);
  });
});

describe('the calendar of a language', () => {
  /** The moment of 2 January 2026, in UTC. */
  const DAY = { at: new Date(Date.UTC(2026, 0, 2, 12)), timeZone: 'UTC' };

  it.each([
    ['ja-JP', 'yyyy|MMMM|MMM|LLLL|d', '2026|1月|1月|1月|2'],
    ['zh-CN', 'yyyy|MMMM|MMM|LLLL|d', '2026|一月|1月|一月|2'],
    ['th-TH', 'd MMMM yyyy|yy|G|Y|w|r', '2 มกราคม 2569|69|พ.ศ.|2026|1|2026'],
    ['fa-IR', 'd MMMM yyyy|M|G', '۱۲ دی ۱۴۰۴|۱۰|ه\u200d.ش.'],
    ['fa-IR-u-ca-gregory', 'd M yyyy', '۲ ۱ ۲۰۲۶'],
    ['cs-CZ', 'd MMM', '2 led'],
    ['en-US-u-ca-japanese', 'd MMMM|LLL|MMMMM|GGGG|GGGGG', '2 January|Jan|J|Reiwa|R'],
    ['ru-RU-u-ca-buddhist', 'd MMMM|LLLL', '2 января|январь'],
    ['ja-JP-u-ca-japanese', 'MMMM|MMM', '1月|1月'],
  ])('writes each field of %s in it', (language, pattern, date) => {
    expect(formatDate(DAY, pattern, language)).toBe(date);
  });

  it.each(['th-TH', 'fa-IR'])(
    'gives %s the same date by its style and by a pattern',
    (language) => {
      expect(formatDate(DAY, 'd MMMM yyyy', language)).toBe(
        styledDate(DAY, DATE_STYLES.long, language),
      );
    },
  );

  it.each([
    ['th-TH', 'u'],
    ['ja-JP-u-ca-japanese', 'Y'],
    ['en-US-u-ca-hebrew', 'M'],
    ['en-US-u-ca-hebrew', 'MMMMMM'],
    ['en-US-u-ca-hebrew', 'GGGGGG'],
    ['bg-BG-u-ca-persian', 'LLL'],
  ])('stops in %s on %s, which it can not write', (language, field) => {
    expect(() => formatDate(DAY, field, language)).toThrow(`date pattern ${field}`);
  });
});

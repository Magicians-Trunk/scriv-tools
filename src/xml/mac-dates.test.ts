import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { formatDate } from './date-patterns.ts';
import { DATE_STYLES, styledDate, TIME_STYLES } from './dates.ts';
import type { DateStyle } from './dates.ts';

/** The dates that macOS wrote, by language. `scripts/mac-dates.ts` made them. */
const SAMPLES: Record<string, string[]> = JSON.parse(
  fs.readFileSync(path.join(import.meta.dirname, '../../test/fixtures/mac-dates.json'), 'utf8'),
);

/** The moment of the samples. */
const MOMENT = { at: new Date(Date.UTC(2026, 8, 15, 14, 5, 9)), timeZone: 'UTC' };

/** The styles of the samples, in their order. */
const STYLES: DateStyle[] = [
  ...Object.values(DATE_STYLES),
  ...Object.values(TIME_STYLES),
  ...Object.values(DATE_STYLES).map((style) => ({ ...style, ...TIME_STYLES.short })),
];

/** The last sample of each language: the fields that only their names tell apart. */
const FIELDS = 'EEEEEE|QQQ|QQQQ|MMM|LLLL|G|a|b|B|yy|e';

describe('the dates of a language, beside what macOS wrote', () => {
  it('has a sample of each language', () => {
    expect(Object.keys(SAMPLES).length).toBeGreaterThan(600);
  });

  it.each(Object.entries(SAMPLES))('has the same ones in %s', (language, samples) => {
    const written = STYLES.map((style) => styledDate(MOMENT, style, language));
    expect([...written, formatDate(MOMENT, FIELDS, language)]).toEqual(samples);
  });
});

/** The long and the full time of noon on a day, in a time zone. */
const namedTimes = (language: string, timeZone: string, day: string) =>
  [TIME_STYLES.long, TIME_STYLES.full].map((style) =>
    styledDate({ at: new Date(`${day}T12:00:00Z`), timeZone }, style, language),
  );

describe('the name of a time zone, as macOS writes it', () => {
  it.each([
    [
      'en-US',
      'Europe/London',
      '2026-01-15',
      '12:00:00\u202fPM GMT+0',
      '12:00:00\u202fPM GMT+00:00',
    ],
    ['en-GB', 'Europe/London', '2026-07-15', '13:00:00 BST', '13:00:00 British Summer Time'],
    [
      'en-US',
      'America/Punta_Arenas',
      '2026-07-15',
      '9:00:00\u202fAM GMT-3',
      '9:00:00\u202fAM Chile Summer Time',
    ],
    [
      'en-GR',
      'Europe/Paris',
      '2026-01-15',
      '1:00:00\u202fPM CET',
      '1:00:00\u202fPM Central European Standard Time',
    ],
  ])('is right in %s in %s on %s', (language, zone, day, long, full) => {
    expect(namedTimes(language, zone, day)).toEqual([long, full]);
  });
});

/** A Sunday, whose week has another number where the week starts on it. */
const SUNDAY = { at: new Date('2026-09-13T12:00:00Z'), timeZone: 'UTC' };

describe('a language in a region that macOS does not list with it', () => {
  it.each([
    ['fr-US', '38', '9/13/26', '12:00 PM', 'dimanche 13 septembre 2026'],
    ['de-US', '38', '9/13/26', '12:00 PM', 'Sonntag, 13. September 2026'],
    ['es-FR', '37', '13/09/2026', '12:00', 'domingo, 13 de septiembre de 2026'],
    ['pt-DE', '37', '13.09.26', '12:00', 'domingo, 13 de setembro de 2026'],
  ])('has the weeks and the short dates of the region: %s', (language, week, date, time, full) => {
    expect(formatDate(SUNDAY, 'w', language)).toBe(week);
    const written = [DATE_STYLES.short, TIME_STYLES.short, DATE_STYLES.full].map((style) =>
      styledDate(SUNDAY, style, language).replaceAll(/\s/g, ' '),
    );
    expect(written).toEqual([date, time, full]);
  });

  it('has the calendar of the region', () => {
    expect(styledDate(SUNDAY, DATE_STYLES.long, 'fr-TH')).toBe('13 septembre 2569 E. B.');
  });

  it.each([
    ['bg-TH', '13 септември 2569\u202fг. BE'],
    ['fr-IR', '22 šahrivar 1405 A. P.'],
  ])('has the months and the era of that calendar: %s', (language, date) => {
    expect(styledDate(SUNDAY, DATE_STYLES.long, language)).toBe(date);
  });

  it.each([
    ['fr-IR', '2026-09-13', '1405|1405|26|177'],
    // A year of the Persian calendar starts on 21 March 2026, and the next one on 21 March 2027.
    ['fr-IR', '2026-03-20', '1404|1404|53|365'],
    ['fr-IR', '2026-03-21', '1405|1405|1|1'],
    ['fr-IR', '2027-03-19', '1405|1405|52|364'],
    ['fr-IR', '2027-03-20', '1406|1405|1|365'],
    ['fr-SA', '2026-06-14', '1448|1447|1|354'],
    ['fr-SA', '2026-06-16', '1448|1448|1|1'],
  ])('has the years, the weeks and the days of that calendar: %s on %s', (language, day, says) => {
    const moment = { at: new Date(`${day}T12:00:00Z`), timeZone: 'UTC' };
    expect(formatDate(moment, 'Y|y|w|D', language)).toBe(says);
  });

  it('has the digits of the language in the short dates of some regions alone', () => {
    expect(styledDate(SUNDAY, DATE_STYLES.short, 'bo-OM')).toBe('༢༠༢༦-༠༩-༡༣');
    expect(styledDate(SUNDAY, DATE_STYLES.short, 'bo-GL')).toBe('2026-09-13');
    expect(styledDate(SUNDAY, DATE_STYLES.medium, 'bo-GL')).toContain('༢༠༢༦');
  });

  it('has a time zone in a language whose names of a calendar Node can not part', () => {
    expect(styledDate(SUNDAY, TIME_STYLES.long, 'my-TH')).toContain('GMT');
  });

  it('is in the script that the region writes the language in', () => {
    expect(formatDate(SUNDAY, 'MMMM', 'az-RU')).toBe('сентјабр');
  });
});

describe('a language that macOS has no table of its own for', () => {
  it('falls back to its script, then to its language', () => {
    expect(styledDate(MOMENT, DATE_STYLES.long, 'zh-TW')).toBe(
      styledDate(MOMENT, DATE_STYLES.long, 'zh-Hant-TW'),
    );
    expect(styledDate(MOMENT, DATE_STYLES.long, 'fr-ZZ')).toBe('15 septembre 2026');
  });

  it('is in English where macOS has no such language', () => {
    expect(styledDate(MOMENT, DATE_STYLES.long, 'tlh')).toBe('September 15, 2026');
  });

  it('is in the calendar that its tag asks for', () => {
    expect(styledDate(MOMENT, DATE_STYLES.long, 'en-US-u-ca-hebrew')).toBe('4 Tishri 5787');
  });
});

import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import {
  checkboxValue,
  formattedDate,
  heldDate,
  isChecked,
  listValueName,
  pickerDate,
  storedDate,
} from './custom-field-values.ts';
import type { CustomField } from './scrivx.ts';

const field = (change: Partial<CustomField>): CustomField => ({
  id: 'f',
  type: 'Text',
  title: 'F',
  ...change,
});

/** A stored date as a custom format prints its time and zone. */
const zoned = (stored: string) =>
  formattedDate({ dateType: 'Custom', dateFormat: 'HH:mm Z' }, heldDate(stored)!, 'en-US');

describe('a checkbox', () => {
  const ticked = field({ type: 'Checkbox', defaultChecked: true });

  it('follows the default until an item sets it', () => {
    expect(isChecked(ticked, undefined)).toBe(true);
    expect(isChecked(field({ type: 'Checkbox' }), undefined)).toBe(false);
    expect(isChecked(ticked, 'No')).toBe(false);
    expect(isChecked(field({ type: 'Checkbox' }), 'Yes')).toBe(true);
  });

  it('stores Yes and No', () => {
    expect([checkboxValue(true), checkboxValue(false)]).toEqual(['Yes', 'No']);
  });
});

describe('a list value', () => {
  const list = field({
    type: 'List',
    listOptions: { none: 'All', options: [{ id: '1', name: 'Windows Only' }] },
  });

  it('prints its option, or the name for none', () => {
    expect(listValueName(list, '1')).toBe('Windows Only');
    expect(listValueName(list, undefined)).toBe('All');
    expect(listValueName(list, '9')).toBe('All');
  });

  it('prints nothing for a field with no options', () => {
    expect(listValueName(field({}), '1')).toBe('');
  });
});

describe('a date', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('writes the zone east or west of UTC', () => {
    const date = field({ type: 'Date' });
    vi.spyOn(Date.prototype, 'getTimezoneOffset').mockReturnValue(330);
    expect(storedDate(date, '2026-10-05T15:02:00')).toMatch(/ -0530$/);
    vi.spyOn(Date.prototype, 'getTimezoneOffset').mockReturnValue(-120);
    expect(storedDate(date, '2026-10-05T15:02:00')).toMatch(/ \+0200$/);
  });

  it("stores what is picked with this machine's zone, as Scrivener 3.5 does", () => {
    const stored = storedDate(field({ type: 'Date' }), '2026-10-05T15:02:09');
    expect(stored).toMatch(/^2026-10-05 15:02:09\.00000 [+-]\d{4}$/);
    expect(pickerDate(stored)).toBe('2026-10-05T15:02:09');
  });

  it("reads a zone as this machine's time", () => {
    const local = new Date(Date.UTC(2026, 9, 5, 13, 2));
    const shown = pickerDate('2026-10-05 15:02:00.00000 +0200');
    expect(new Date(shown).getTime()).toBe(local.getTime());
  });

  it('reads a zone west of UTC and one with no fraction', () => {
    const shown = pickerDate('2022-01-20 17:37:28 -0530');
    expect(new Date(shown).getTime()).toBe(Date.UTC(2022, 0, 20, 23, 7, 28));
  });

  it('stores no zone in a field that ignores them, and reads it unmoved', () => {
    const stored = storedDate(field({ type: 'Date', absolute: true }), '2022-01-20T17:37');
    expect(stored).toBe('2022-01-20 17:37:00');
    expect(pickerDate(stored)).toBe('2022-01-20T17:37:00');
  });

  it('shows nothing for what is not a date', () => {
    expect(pickerDate('next Tuesday')).toBe('');
  });

  it('shows nothing for a date in the stored form that names no real time', () => {
    expect(pickerDate('2026-02-30 25:00:00 +0000')).toBe('');
    expect(pickerDate('2026-13-01 10:00:00')).toBe('');
  });

  it.each(['America/New_York', 'Asia/Kolkata', 'UTC'])(
    'keeps a year before 1000 through a save and a read, in %s',
    (zone) => {
      vi.stubEnv('TZ', zone);
      for (const picked of ['0202-10-05T15:02:00', '0999-05-05T10:00:00', '0005-01-31T00:00:09']) {
        for (const absolute of [true, false]) {
          const stored = storedDate(field({ type: 'Date', absolute }), picked);
          expect(stored.slice(0, 'YYYY'.length)).toBe(picked.slice(0, 'YYYY'.length));
          expect(pickerDate(stored)).toBe(picked);
        }
      }
    },
  );

  it('reads a date with a zone before the year 1000', () => {
    vi.stubEnv('TZ', 'UTC');
    expect(pickerDate('0999-05-05 10:00:00.00000 +0000')).toBe('0999-05-05T10:00:00');
    const at = heldDate('0999-05-05 10:00:00.00000 +0000')!;
    expect(formattedDate({ dateType: 'Custom', dateFormat: 'yyyy-MM-dd' }, at, 'en-US')).toBe(
      '0999-05-05',
    );
    expect(formattedDate({ dateType: 'Short' }, at, 'en-US')).toBe('5/5/99');
  });

  it('reads no date in a year that a picker cannot hold', () => {
    for (const stored of ['0000-05-05 10:00:00', '9999-12-31 23:59:59 -1400']) {
      expect(heldDate(stored)).toBeUndefined();
      expect(pickerDate(stored)).toBe('');
    }
  });

  it('keeps the moment of a time that comes twice as the clocks go back', () => {
    vi.stubEnv('TZ', 'America/Los_Angeles');
    expect(zoned('2026-11-01 01:30:00.00000 -0700')).toBe('01:30 -0700');
    expect(zoned('2026-11-01 01:30:00.00000 -0800')).toBe('01:30 -0800');
  });
});

describe('formattedDate', () => {
  const date = new Date(2026, 9, 5, 15, 2, 9);

  it.each([
    ['Short', '10/5/26'],
    ['Medium', 'Oct 5, 2026'],
    ['Long', 'October 5, 2026'],
    ['Full', 'Monday, October 5, 2026'],
    ['Short+Time', '10/5/26, 3:02\u202fPM'],
    ['Medium+Time', 'Oct 5, 2026 at 3:02\u202fPM'],
    ['Long+Time', 'October 5, 2026 at 3:02\u202fPM'],
    ['Full+Time', 'Monday, October 5, 2026 at 3:02\u202fPM'],
    ['TimeOnly', '3:02\u202fPM'],
  ])('prints a date in the format %s', (dateType, printed) => {
    expect(formattedDate({ dateType }, date, 'en-US')).toBe(printed);
  });

  // macOS 27 writes them so.
  it.each([
    ['en-GB', '5 Oct 2026 at 15:02'],
    ['fr-FR', '5 oct. 2026 à 15:02'],
    ['pl-PL', '5 paź 2026 o 15:02'],
    ['de-DE', '05.10.2026, 15:02'],
    ['es-ES', '5 oct 2026, 15:02'],
    ['ja-JP', '2026/10/05 15:02'],
    ['eu', '2026(e)ko urr. 5(a) (15:02)'],
    ['hi-Latn', '05 Oct, 2026 at 3:02 dopahar'],
    ['ar-MA', '05\u200f/10\u200f/2026 15:02'],
  ])('joins a medium date and a time as macOS does in %s', (language, printed) => {
    expect(formattedDate({ dateType: 'Medium+Time' }, date, language)).toBe(printed);
  });

  const custom = (dateFormat?: string) =>
    formattedDate({ dateType: 'Custom', ...(dateFormat && { dateFormat }) }, date, 'en-US');

  it('gives the short date of the language', () => {
    expect(formattedDate({ dateType: 'Short' }, date, 'en-US')).toBe('10/5/26');
    expect(formattedDate({ dateType: 'Short' }, date, 'de-DE')).toBe('05.10.26');
  });

  it('gives the date by the pattern of a custom format', () => {
    expect(custom('yyyy-MM-dd')).toBe('2026-10-05');
    expect(custom("EEEE d MMMM yyyy 'at' HH:mm")).toBe('Monday 5 October 2026 at 15:02');
  });

  it('gives nothing for a format it cannot write', () => {
    expect(formattedDate({ dateType: 'Lunar' }, date, 'en-US')).toBeUndefined();
    expect(formattedDate({}, date, 'en-US')).toBeUndefined();
    expect(custom()).toBeUndefined();
    expect(custom('yyyy jj')).toBeUndefined();
  });

  it('fails on a language that is none', () => {
    expect(() =>
      formattedDate({ dateType: 'Custom', dateFormat: 'yyyy' }, date, 'no language'),
    ).toThrow(RangeError);
  });
});

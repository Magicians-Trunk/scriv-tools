import { join } from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { formatDate } from './date-patterns.ts';
import * as bundled from './zone-short-names-browser.ts';
import { ZONE_NAMES_MODULE, zoneNamesPlugin } from './zone-names-plugin.ts';
import { zoneShortNames } from './zone-short-names.ts';

/** The time zone field `V` in `timeZone`. */
const shortNameIn = (timeZone: string) =>
  formatDate({ at: new Date(Date.UTC(2026, 6, 1)), timeZone }, 'V', 'en-US');

describe('the short name of a time zone', () => {
  it.each([
    ['America/New_York', 'usnyc'],
    ['US/Eastern', 'usnyc'],
    ['Asia/Kolkata', 'inccu'],
    ['Asia/Calcutta', 'inccu'],
    ['UTC', 'utc'],
    ['Etc/GMT-5', 'utce05'],
  ])('is one for each name of the zone: %s', (zone, short) => {
    expect(shortNameIn(zone)).toBe(short);
  });

  it('is that of an unknown zone where Unicode gives the zone none', () => {
    expect(shortNameIn('+05:30')).toBe('unk');
  });
});

describe('the short names in a bundle', () => {
  it('are those of the package', () => {
    expect(bundled.zoneShortNames()).toEqual(zoneShortNames());
  });

  it('take the place of the module for Node, only where scriv-tools imports it', () => {
    const plugin = zoneNamesPlugin();
    // Before the build's own resolver, which would find the module for Node first.
    expect(plugin.enforce).toBe('pre');
    const here = import.meta.dirname;
    expect(plugin.resolveId('./zone-short-names.ts', join(here, 'zone-fields.ts'))).toBe(
      join(here, 'zone-short-names-browser.ts'),
    );
    expect(plugin.resolveId('./zone-short-names.ts', join(here, 'other.ts'))).toBeUndefined();
    expect(plugin.resolveId('./zone-short-names.ts')).toBeUndefined();
    expect(plugin.load('./a.ts')).toBeUndefined();
  });

  it('are a module by the path of their file, which a dev server serves by its own address', () => {
    const plugin = zoneNamesPlugin();
    const id = plugin.resolveId(ZONE_NAMES_MODULE)!;
    expect(id).toContain('cldr-bcp47');
    expect(plugin.resolveId(id)).toBe(id);
    expect(plugin.resolveId(`/@fs${id}`)).toBeUndefined();
    expect(JSON.parse(plugin.load(id)!.code)).toEqual(zoneShortNames());
  });
});

import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles, fixtureProject } from '../../test/fixture.ts';
import type { FixtureOptions, FixtureStyle } from '../../test/fixture.ts';
import { refusalOf, unreadVersion } from '../../test/unread-project.ts';
import type { Scrformat } from '../compile/scrformat.ts';
import { styleRoles } from './style-mapping.ts';
import type { StyleRoles } from './style-mapping.ts';
import { alertStyles, listStylesEnd, taggedStyles, verbatimStyles } from './verbatim-styles.ts';

type FormatStyle = Partial<NonNullable<Scrformat['styles']>[number]> & {
  name: string;
  type: 'Char' | 'Para';
};

/** The verbatim styles of a project whose format has these styles as raw markup. */
async function found(styles: FormatStyle[], options: Partial<FixtureOptions> = {}) {
  const project = await fixtureProject({
    items: [],
    styles: styles.map(({ name, type }): FixtureStyle => ({ name, id: `S-${name}`, type })),
    format: ({ styles: held }: Scrformat) => {
      for (const style of styles) {
        held!.push({ id: `F-${style.name}`, rawMarkup: true, ...style });
      }
    },
    ...options,
  });
  return await verbatimStyles(project, styleRoles(project));
}

const lacksFormat: FixtureOptions['compile'] = (settings) =>
  void (settings.lastUsedFormats = { mmd: 'GONE' });

describe('the styles whose text the compile writes as it stands', () => {
  it('are the raw markup styles, and no style of code', async () => {
    expect(
      await found([
        { name: 'HTML', type: 'Char' },
        { name: 'Boxed', type: 'Para', prefix: '<div>' },
        { name: 'Raw Markup', type: 'Para' },
        { name: 'Quiet', type: 'Para', rawMarkup: false },
        { name: 'Code Span', type: 'Char' },
        { name: 'Code Block', type: 'Para' },
      ]),
    ).toEqual({ names: ['HTML', 'Boxed', 'Raw Markup'] });
  });

  it('are none that the project lacks, and none with no compile settings or format to read', async () => {
    const raw: FormatStyle[] = [{ name: 'Raw Markup', type: 'Para' }];
    expect(await found(raw, { styles: [] })).toBeUndefined();
    expect(await found(raw, { neverCompiled: true })).toBeUndefined();
    expect(await found(raw, { compile: lacksFormat })).toBeUndefined();
  });

  it('stop on a format whose read fails', async () => {
    const { project, locked } = await unreadVersion(fixtureFiles({ items: [] }));
    const format = 'Settings/Compile Formats/Fixture-Format.scrformat';
    locked.add(format);
    await expect(verbatimStyles(project, styleRoles(project))).rejects.toThrow(refusalOf(format));
  });
});

describe('the styles whose text the compile puts between marks', () => {
  /** The tagged styles of a project whose format has these styles. */
  const tagged = async (
    styles: FormatStyle[],
    options: Partial<FixtureOptions> = {},
    looks: Pick<StyleRoles, 'looks'> = { looks: { bold: 'Strong' } },
  ) => {
    const project = await fixtureProject({
      items: [],
      styles: styles.map(({ name, type }): FixtureStyle => ({ name, id: `S-${name}`, type })),
      format: ({ styles: held }: Scrformat) =>
        void held!.push(...styles.map((style) => ({ id: `F-${style.name}`, ...style }))),
      ...options,
    });
    return await taggedStyles(project, { codeSpan: 'Code Span', ...looks });
  };
  const KEY: FormatStyle = { name: 'Key', type: 'Char', prefix: '<kbd>', suffix: '</kbd>' };

  it('are the character styles with marks that the editor does not show', async () => {
    expect(
      await tagged([
        KEY,
        { name: 'Boxed', type: 'Para', prefix: '<div>', suffix: '</div>' },
        { name: 'Strong', type: 'Char', prefix: '**', suffix: '**' },
        { name: 'Titled', type: 'Char', prefix: '<$title>' },
        { name: 'Quiet', type: 'Char' },
      ]),
    ).toEqual({ Key: { prefix: '<kbd>', suffix: '</kbd>' } });
  });

  it('leave out no style for a look where the project has none', async () => {
    const strong: FormatStyle = { name: 'Strong', type: 'Char', prefix: '**', suffix: '**' };
    expect(await tagged([strong])).toBeUndefined();
    expect(await tagged([strong], {}, {})).toEqual({ Strong: { prefix: '**', suffix: '**' } });
  });

  it('are none with no such style, and none with no compile settings', async () => {
    expect(await tagged([{ name: 'Quiet', type: 'Char' }])).toBeUndefined();
    expect(await tagged([KEY], { neverCompiled: true })).toBeUndefined();
  });
});

describe('the styles that the compile writes as alerts', () => {
  const ALERTS: FormatStyle[] = [
    { name: 'Tip', type: 'Para', prefix: '> [!TIP]\n> ' },
    { name: 'Note', type: 'Para', prefix: '> [!NOTE]\n', paraPrefix: '> ' },
    { name: 'Quoted', type: 'Para', prefix: '> ' },
  ];
  const alertsOf = async (options: Partial<FixtureOptions> = {}) =>
    await alertStyles(
      await fixtureProject({
        items: [],
        styles: ALERTS.map(({ name, type }): FixtureStyle => ({ name, id: `S-${name}`, type })),
        format: ({ styles }: Scrformat) => {
          styles!.push(...ALERTS.map((style) => ({ id: `F-${style.name}`, ...style })));
        },
        ...options,
      }),
    );

  it('are those whose prefix is the first line of an alert, by their kind', async () => {
    expect(await alertsOf()).toEqual({ Tip: 'TIP', Note: 'NOTE' });
  });

  it('are none that the project lacks, and none with no compile settings', async () => {
    expect(await alertsOf({ styles: [] })).toBeUndefined();
    expect(await alertsOf({ neverCompiled: true })).toBeUndefined();
  });
});

describe('whether a list style ends its list', () => {
  const ROLES = { bullet: 'Bullets', numbered: 'Numbers' };
  const ends = async (suffix: string, options: Partial<FixtureOptions> = {}) =>
    await listStylesEnd(
      await fixtureProject({
        items: [],
        format: ({ styles }: Scrformat) => {
          styles!.push({ id: 'F', name: 'Numbers', type: 'Para', suffix });
        },
        ...options,
      }),
      ROLES,
    );

  it('goes by a line break at the end of its text', async () => {
    expect(await ends('\n')).toBe(true);
    expect(await ends('.')).toBe(false);
  });

  it('is no with no compile settings or format to read', async () => {
    expect(await ends('\n', { neverCompiled: true })).toBe(false);
    expect(await ends('\n', { compile: lacksFormat })).toBe(false);
  });
});

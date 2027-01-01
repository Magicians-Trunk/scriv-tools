import { describe, expect, it } from 'vite-plus/test';
import { compileOn, inStyle, NOW } from '../../test/setting-trial.ts';
import type { Setup } from '../../test/setting-trial.ts';
import { trialOf } from '../../test/setting-trials/all.ts';
import { PLACEHOLDER_SETTINGS } from './placeholder-settings.ts';
import { SETTINGS } from './register/register.ts';
import type { SettingId } from './register/setting-id.ts';

/** A placeholder that needs no item, and what it writes. */
const YEAR = '[<$year>]';
const FILLED = `[${NOW.getFullYear()}]`;

/** An image in the binder, and its tag. */
const PICTURED = {
  topLevel: [
    { id: 'PIC', type: 'Other', title: 'Pic', file: { extension: 'png', content: 'bytes' } },
  ],
} satisfies Setup;
const TAG = '[<$img:Pic>]';

/** The settings that a format holds as rich text. */
const RICH: readonly SettingId[] = ['section-layouts/prefix', 'section-layouts/suffix'];

/** The text settings whose placeholders the compile writes as typed. */
const AS_TYPED = [
  'metadata/authors',
  'metadata/title',
  'title-links/override-separator',
] satisfies readonly SettingId[];

/** The text settings that the compile to Markdown writes nothing of. */
const NOT_WRITTEN = [
  'markdown-options/latex-begin',
  'markdown-options/latex-footer',
  'markdown-options/latex-header',
  'plain-text/document-prefix',
  'processing/arguments',
  'processing/environment',
  'processing/script-or-path',
  'table-of-contents/title',
] as const satisfies readonly SettingId[];

/** A replacement that finds the placeholder, or what it writes. */
const FINDS_YEAR = [{ replace: YEAR, with: 'found' }];

/** A text with the placeholder and what it writes, and a list that looks for the placeholder. */
const REPLACES: readonly (readonly [SettingId, Setup])[] = [
  [
    'replacements/format-replace',
    {
      text: `${YEAR} ${FILLED}`,
      format: (format) => void (format.replacements = FINDS_YEAR),
    },
  ],
  [
    'replacements/project-replace',
    {
      text: `${YEAR} ${FILLED}`,
      compile: ({ projectSettings }) => void (projectSettings.replacements = FINDS_YEAR),
    },
  ],
];

/** What the trial of a setting compiles to with a placeholder as the setting's text. */
async function compiledWith(id: SettingId, path?: string, typed = YEAR): Promise<string> {
  const entry = SETTINGS.get(id)!;
  const trial = trialOf(id, entry)!;
  const at = path ?? entry.at!.find((each) => !each.includes('@'))!;
  const held = RICH.includes(id) ? String.raw`{\rtf1\ansi ${typed}}` : typed;
  return (await compileOn({ ...PICTURED, ...trial, set: { ...trial.set, [at]: held } })).text;
}

describe('the settings that take placeholders', () => {
  it.each([...PLACEHOLDER_SETTINGS])('fills in a placeholder in %s', async (id) => {
    const compiled = await compiledWith(id);
    expect(compiled).toContain(FILLED);
    expect(compiled).not.toContain(YEAR);
  });

  it.each(AS_TYPED)(
    'writes a placeholder in %s as typed, so the list leaves it out',
    async (id) => {
      expect(PLACEHOLDER_SETTINGS.has(id)).toBe(false);
      const compiled = await compiledWith(id);
      expect(compiled).toContain(YEAR);
      expect(compiled).not.toContain(FILLED);
    },
  );

  it.each(['separators/file-after', 'separators/folder-after', 'separators/layout-after'] as const)(
    'fills in an image tag in %s',
    async (id) => {
      const compiled = await compiledWith(id, undefined, TAG);
      expect(compiled).toContain('[![Pic.png](Pic.png)]');
      expect(compiled).not.toContain(TAG);
    },
  );

  it.each(['metadata/authors', 'metadata/title', 'title-links/override-separator'] as const)(
    'writes an image tag in %s as typed',
    async (id) => {
      expect(await compiledWith(id, undefined, TAG)).toContain(TAG);
    },
  );

  it.each(['Open', 'Close'])(
    'writes a placeholder in the %s marker of a title suffix as typed',
    async (marker) => {
      const id = 'title-links/suffix-markers';
      expect(PLACEHOLDER_SETTINGS.has(id)).toBe(false);
      const compiled = await compiledWith(id, `CompileFormat/TitleLinks/SuffixMarkers/${marker}`);
      expect(compiled).toContain(YEAR);
      expect(compiled).not.toContain(FILLED);
    },
  );

  it.each(NOT_WRITTEN)('writes nothing of a placeholder in %s', async (id) => {
    expect(PLACEHOLDER_SETTINGS.has(id)).toBe(false);
    const compiled = await compiledWith(id);
    expect(compiled).not.toContain(YEAR);
    expect(compiled).not.toContain(FILLED);
  });

  it.each(REPLACES)(
    'fills in no placeholder in %s, so the replacement finds none of its text',
    async (id, setup) => {
      expect(PLACEHOLDER_SETTINGS.has(id)).toBe(false);
      const { text } = await compileOn(setup);
      expect(text).toContain(`${FILLED} ${FILLED}`);
      expect(text).not.toContain('found');
    },
  );

  it('fills in no placeholder in the name of a style, which is found by the name as typed', async () => {
    const style = { name: YEAR, type: 'Char' as const };
    const { text } = await compileOn({
      text: inStyle('said'),
      item: { styles: ['S-YEAR'] },
      styles: [{ ...style, id: 'S-YEAR' }],
      format: (format) => void format.styles!.push({ ...style, id: 'F-YEAR', prefix: '!' }),
    });
    expect(text).toContain('!said');
    expect(text).not.toContain(FILLED);
  });

  it('writes a placeholder in the key of a metadata line as typed', async () => {
    const id = 'markdown-options/format-metadata';
    const { set } = trialOf(id, SETTINGS.get(id)!)!;
    const compiled = await compiledWith(
      id,
      Object.keys(set!).find((path) => path.endsWith('@Key')),
    );
    expect(compiled).toContain(YEAR);
    expect(compiled).not.toContain(FILLED);
  });

  it("writes a placeholder in the key of a line of the project's metadata as typed", async () => {
    const { text } = await compileOn({
      compile: ({ projectSettings }) =>
        void projectSettings.metadata!.mmd.push({ key: YEAR, value: 'v' }),
    });
    expect(text).toContain(YEAR);
    expect(text).not.toContain(FILLED);
  });
});

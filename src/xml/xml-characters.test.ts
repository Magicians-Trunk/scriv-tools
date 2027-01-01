import { describe, expect, it } from 'vite-plus/test';
import { compiledWith, formatOf, opened } from '../../test/format-design-project.ts';
import { setCompileChoices } from '../compile/compile-choices.ts';
import { readFormatDesign } from '../compile/format-design.ts';
import type { FormatDesign } from '../compile/format-design.ts';
import { setDesign, setFormatDesign } from '../compile/format-edit.ts';
import { setCompileSetting } from '../compile/register/setting-write.ts';
import { openInMemory } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import { refuseUnwritable } from './xml-characters.ts';

const TITLE = {
  id: 'table-of-contents/title',
  at: 'CompileSettings/ProjectSettings/Options/Ebook/TOC/HTML/Title',
} as const;

describe('a text with the end of a CDATA section', () => {
  it.each(['latexHeader', 'annotationPrefix', 'documentPrefix'] as const)(
    'comes back whole from the file in %s',
    async (key) => {
      const text = 'a ]]> b ]]>';
      const { dir, files, project } = await opened();
      const found = await formatOf(project);
      await setFormatDesign(project, found, { [key]: text });
      await saveProject(project, { formats: [found] });
      const again = await formatOf(await openInMemory(dir, files));
      expect(readFormatDesign(again)[key]).toBe(text);
    },
  );
});

/** What a refusal says of a character. */
const refused = (key: string, code: string) =>
  `The text of "${key}" has the character ${code}, which no XML file can hold. Take it out.`;

describe('a character that XML forbids', () => {
  it.each([
    ['latexHeader', 'a\u0007b', 'U+0007'],
    ['commentTemplate', 'a\uFFFFb', 'U+FFFF'],
    ['documentSuffix', 'a\uD800b', 'U+D800'],
    ['name', 'a\u0000b', 'U+0000'],
  ])('is refused in %s before the format changes', async (key, text, code) => {
    const { project } = await opened();
    const found = await formatOf(project);
    const before = structuredClone(found.model);
    const changed: Partial<FormatDesign> = { [key]: text };
    await expect(setFormatDesign(project, found, changed)).rejects.toThrow(refused(key, code));
    expect(found.model).toEqual(before);
  });

  it('is refused in a list of the design, and a pair of surrogates is not', async () => {
    const { project } = await opened();
    const found = await formatOf(project);
    const layouts = (titlePrefix: string) =>
      readFormatDesign(found).layouts.map((layout) => ({ ...layout, titlePrefix }));
    expect(() => setDesign(project, found, { layouts: layouts('\u000B') })).toThrow(
      refused('titlePrefix', 'U+000B'),
    );
    await expect(
      compiledWith(({ layouts: held }) => ({
        layouts: held.map((layout) => ({ ...layout, titlePrefix: '\u{1F3A9}\t' })),
      })),
    ).resolves.toBeDefined();
  });

  it('is refused in the compile settings before they change', async () => {
    const { project } = await opened();
    const before = structuredClone(project.compileSettings);
    expect(() => setCompileSetting(project, TITLE, '\u0001')).toThrow('has the character U+0001');
    await expect(
      setCompileChoices(project, { metadata: [{ key: 'A', value: '\u0002' }] }),
    ).rejects.toThrow(refused('value', 'U+0002'));
    expect(project.compileSettings).toEqual(before);
  });

  it('is refused as a file is written, in an attribute and in a text', () => {
    const node = { name: 'Style', attributes: [], content: 'x' };
    expect(() =>
      refuseUnwritable({
        ...node,
        content: [{ comment: ' \u0001 ' }, { ...node, attributes: [['Name', '\u0003']] }],
      }),
    ).toThrow(refused('Name', 'U+0003'));
    expect(() => refuseUnwritable({ ...node, content: '\u0004' })).toThrow(
      refused('Style', 'U+0004'),
    );
    expect(() => refuseUnwritable({ name: 'Empty', attributes: [] })).not.toThrow();
  });
});

import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import {
  fencedBy,
  opened,
  OTHER_FORMAT,
  project,
  secondFormat,
  writeText,
} from '../../test/fence-languages-project.ts';
import { readFormatDesign } from '../compile/format-design.ts';
import { readTextAsync } from '../project/files.ts';
import { readForEditing } from '../edit/editable.ts';
import { addCodeLanguages, addFencedStyles } from './code-languages.ts';
import { FENCE_LINE, fenceLineStyle } from './fence-words.ts';
import { styleRoles } from './style-mapping.ts';

/** The file of the format that the project compiles with. */
const FORMAT_FILE = path.join('Settings', 'Compile Formats', 'Fixture-Format.scrformat');

/** A fixture's project, read anew, with the roles its styles play. */
async function projectOf(fixture: Awaited<ReturnType<typeof project>>) {
  const model = await readForEditing(await opened(fixture));
  return { model, roles: styleRoles(model.project) };
}

describe('addCodeLanguages', () => {
  it("gives the project and each format a style for the language, after the format's fence", async () => {
    const { model, roles } = await projectOf(project(fencedBy('```\n', '\n```\n')));
    const added = await addCodeLanguages(model.project, ['js'], roles);
    const names = model.project.styles.map(({ name }) => name);
    expect(names.indexOf('Code Block js')).toBe(names.indexOf('Code Block') + 1);
    expect('formats' in added).toBe(true);
    const formats = 'formats' in added ? added.formats : [];
    expect(formats.map(({ name }) => name)).toEqual(['Fixture Format']);
    const style = readFormatDesign(formats[0]!).styles.find(({ name }) => name === 'Code Block js');
    expect(style?.prefix).toBe('```js\n');
  });

  it('names each other format that cannot take the style, and gives it to the used one', async () => {
    const fixture = project(fencedBy('```\n', '\n```\n'));
    const other = await secondFormat(await opened(fixture), (style) => void (style.prefix = ''));
    await writeText(fixture.files, path.join(fixture.dir, OTHER_FORMAT), other);
    const { model, roles } = await projectOf(fixture);
    const added = await addCodeLanguages(model.project, ['js'], roles);
    expect(added).toMatchObject({
      formats: [{ name: 'Fixture Format' }],
      passedOver: [
        'The compile format "Other" writes no fence on a line of its own before its "Code Block" for a language to follow. So it has no "Code Block js", and code in that style compiles with no fence.',
      ],
    });
  });

  it('makes none, and says why, when a format has no fence for a language to follow', async () => {
    const { model, roles } = await projectOf(
      project((style) => {
        style.prefix = '';
        style.suffix = '';
      }),
    );
    expect(await addCodeLanguages(model.project, ['js'], roles)).toEqual({
      refused:
        'The compile format "Fixture Format" indents its "Code Block" by a tab, as its code blocks style, with no fence for a language to follow',
    });
    expect(model.project.styles.map(({ name }) => name)).not.toContain('Code Block js');
  });

  it('names no format where the project has the style already', async () => {
    const { model, roles } = await projectOf(project(fencedBy('```\n', '\n```\n')));
    await addCodeLanguages(model.project, ['js'], roles);
    const again = await addCodeLanguages(model.project, ['js'], styleRoles(model.project));
    expect(again).toMatchObject({ passedOver: [] });
  });

  it('gives the project the style of the first line too, for code whose fence says more', async () => {
    const { model, roles } = await projectOf(project(fencedBy('```\n', '\n```\n')));
    const added = await addFencedStyles(model.project, [fenceLineStyle(roles)], roles);
    expect(added).toMatchObject({ formats: [{ name: 'Fixture Format' }] });
    const names = model.project.styles.map(({ name }) => name);
    expect(names).toEqual(expect.arrayContaining([fenceLineStyle(roles), FENCE_LINE]));
  });

  it('stops where the file of the format that the project compiles with is damaged', async () => {
    const fixture = project(fencedBy('```\n', '\n```\n'));
    const { model, roles } = await projectOf(fixture);
    const file = path.join(fixture.dir, FORMAT_FILE);
    const text = await readTextAsync(fixture.files.promises, file);
    await writeText(fixture.files, file, text.replace('</CompileFormat>', ''));
    await expect(addCodeLanguages(model.project, ['js'], roles)).rejects.toThrow(
      'is not well-formed XML',
    );
    expect(model.project.styles.map(({ name }) => name)).not.toContain('Code Block js');
  });

  it('makes none for a name no style can hold', async () => {
    const { model, roles } = await projectOf(project(fencedBy('```\n', '\n```\n')));
    expect(await addCodeLanguages(model.project, ['c%'], roles)).toEqual({
      refused: '"c%" is no language a style\'s name can hold',
    });
    expect(model.project.styles.map(({ name }) => name)).not.toContain('Code Block c%');
  });
});

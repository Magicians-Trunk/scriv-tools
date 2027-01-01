import { describe, expect, it } from 'vite-plus/test';
import { fromFolder, ingested, modelOf } from '../../test/ingested-folder.ts';
import { noLines } from '../markdown/raw-lines.ts';
import { TWIPS_PER_POINT } from '../edit/paragraph-spacing.ts';
import { rolesOf } from './recompile.ts';
import { stylesOfFile } from './file-styles.ts';
import { stylesBackOf } from './styles-back.ts';

const STYLE = 'Raw Markup';

describe('the styles that run back for a file', () => {
  it('gives why code can come to no raw markup style with space around its paragraphs', async () => {
    const project = await fromFolder({ 'a.mdx': "import A from 'a'\n" });
    await ingested(project);
    const model = await modelOf(project, 'GitHub');
    const raw = model.format.styles.get(STYLE)!;
    model.format.styles.set(STYLE, {
      ...raw,
      spacing: { spaceBefore: 0, spaceAfter: 12 * TWIPS_PER_POINT },
    });
    const back = { model, roles: rolesOf(model), styles: await stylesBackOf(model) };
    const { mdxCode } = await stylesOfFile(back, 'a.mdx', '');
    expect(mdxCode!('{/*\n  a\n*/}', false)).toBe(noLines(STYLE));
  });
});

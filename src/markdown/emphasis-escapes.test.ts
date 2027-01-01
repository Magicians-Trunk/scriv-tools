import { describe, expect, it } from 'vite-plus/test';
import { blank, compiled, ingested } from '../../test/ingested-folder.ts';
import type { Project } from '../project/project.ts';

/** Turns Convert rich text on, and Escape special characters off. */
function convertsUnescaped(project: Project): void {
  project.compileSettings!.projectSettings.options.convertRichTextToMmd = {
    convert: true,
    doNotEscape: true,
  };
}

/** A folder's files after an ingest and a compile with no edit. */
async function thereAndBack(texts: Record<string, string>) {
  const project = await blank(texts, convertsUnescaped);
  const { classification } = await ingested(project);
  const kinds = classification.files.map(({ constructs }) =>
    constructs.map(({ kind, style }) => `${kind} ${style.by}`),
  );
  return { back: await compiled(project), kinds };
}

/** Markdown of a file with a title and a text. */
const file = (text: string) => `# Title\n\n${text}\n`;

describe('a compile that converts rich text and escapes no special characters', () => {
  it.each([
    ['an underscore', 'Set snake_case here.'],
    ['a star', 'Read 2*3 and a*b*c d.'],
    ['an escaped underscore', String.raw`Set snake\_case here.`],
    ['an escaped star between spaces', String.raw`Take a \* b.`],
    ['an escaped backslash before an underscore', String.raw`Take \\_x.`],
    ['an underscore in the words of a link', 'See [a_b](https://site.example/a_b).'],
    ['an underscore in bold', 'See **a_b** here.'],
    ['a picture on the web with an underscore', '![a](https://site.example/a_b.png)'],
    ['a line of a list with an underscore', '* One\n\n* Two a_b'],
    ['an underscore in a footnote', 'Text[^1].\n\n[^1]: A n_te.'],
    ['an underscore in a quote', '> Take a_b.'],
    ['an underscore in a table', '| a_b | c |\n| --- | --- |\n| d | e |'],
    ['a code span', 'Set `snake_case` here.'],
    ['another escape', String.raw`Take \[x\] and \# y.`],
  ])('gives back %s', async (_, text) => {
    const texts = { 'a.md': file(text) };
    expect((await thereAndBack(texts)).back).toEqual(texts);
  });

  it('takes in a text with its escapes as text, and one with none as raw markup', async () => {
    const { kinds } = await thereAndBack({
      'a.md': file(`${String.raw`An escaped\_name.`}\n\nA plain_name.`),
    });
    expect(kinds).toEqual([['heading raw', 'paragraph markdown', 'paragraph raw']]);
  });
});

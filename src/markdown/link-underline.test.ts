import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { heldFixture } from '../../test/held-fixture.ts';
import { applyEdits, readForEditing } from '../edit/editable.ts';
import { latin1Text } from '../project/files.ts';
import { findItem, indexBinder, openInMemory } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import { exportItems } from './item-forms.ts';
import type { ItemParagraphs } from './item-forms.ts';
import { importItems } from './item-imports.ts';
import { styleRoles } from './style-mapping.ts';

/** The links fixture, read once. Each test puts a document of its own in a copy in memory. */
const { dir, held } = heldFixture('links.scriv');
const ITEM = 'A1000000-0000-4000-8000-000000000001';
const URL = 'https://x.example';

/**
 * A link pasted with its look, as Scrivener writes it: its own colour, an underline in that colour,
 * `\ul \ulc3`, and its stroke's colour.
 */
const UNDERLINED = '\\cf3 \\ul \\ulc3 \\strokec3 ';
/** A link struck through in its own colour. */
const STRUCK = '\\cf3 \\strike \\strikec3 \\strokec3 ';
/** A link in its own colour with no line drawn. */
const BARE = '\\cf3 \\strokec3 ';

/** A document whose second line has a link in this look, around these words. */
const linked = (look: string, words: string) =>
  [
    '{\\rtf1\\ansi\\ansicpg1252\\cocoartf2822',
    '\\cocoatextscaling0\\cocoaplatform0{\\fonttbl\\f0\\froman\\fcharset0 Times-Roman;}',
    '{\\colortbl;\\red255\\green255\\blue255;\\red0\\green0\\blue0;\\red0\\green0\\blue233;}',
    '{\\*\\expandedcolortbl;;\\cssrgb\\c0\\c0\\c0;\\cssrgb\\c0\\c0\\c93333;}',
    '\\deftab720',
    '\\pard\\pardeftab720\\sa240\\partightenfactor0',
    '',
    '\\f0\\fs24 \\cf0 \\expnd0\\expndtw0\\kerning0',
    `\\outl0\\strokewidth0 \\strokec2 Tickets: {\\field{\\*\\fldinst{HYPERLINK "${URL}"}}` +
      `{\\fldrslt ${look}${words}}}\\`,
    'Thanks!}',
  ].join('\n');

/** The document's forms as export writes them. */
type Forms = Awaited<ReturnType<typeof exportItems>>;

/** Puts this document in a copy, imports what `change` makes of its forms, and saves. */
async function imported(source: string, file: string, change: (forms: Forms) => string) {
  const files = held();
  const rtf = path.join(dir, 'Files', 'Data', ITEM, 'content.rtf');
  await files.writeAll([[rtf, new TextEncoder().encode(source)]]);
  const project = await openInMemory(dir, files);
  const found = findItem(indexBinder(project.binder), ITEM);
  const form = { roles: styleRoles(project) };
  const content = change(await exportItems(await readForEditing(project), [found], form));
  const model = await readForEditing(project);
  const taken = await importItems(model, [found], { file, content }, form);
  expect([...taken.problems, ...taken.refused]).toEqual([]);
  await saveProject(project, {
    documents: await applyEdits(project, model.documents.promises, taken.edits),
  });
  return latin1Text(await files.promises.readFile(rtf));
}

/** The Markdown form with the link's words, its address until now, changed. */
const markdownWith = (words: string) => (forms: Forms) => {
  expect(forms.markdown).toContain(`Tickets: <${URL}>\n`);
  return forms.markdown.replace(`<${URL}>`, `[${words}](${URL})`);
};

/** The JSON form with the link's words changed. */
const jsonWith = (words: string) => (forms: Forms) => {
  const form: ItemParagraphs = structuredClone(forms.structured[0]!);
  const link = form.paragraphs[0]!.text[1]!;
  expect(link).toEqual({ text: URL, link: { kind: 'address', address: URL } });
  link.text = words;
  return JSON.stringify([form]);
};

it('keeps a link’s underline and its colour when the words beside it change in Markdown', async () => {
  const written = await imported(linked(UNDERLINED, URL), 'link.md', (forms) => {
    expect(forms.markdown).toContain(`Tickets: <${URL}>\n`);
    return forms.markdown.replace('Tickets:', 'Tickets now:');
  });
  expect(written).toBe(linked(UNDERLINED, URL).replace('Tickets:', 'Tickets now:'));
});

it('writes words typed after a link in Markdown in the text’s look, not the link’s colour', async () => {
  const written = await imported(linked(UNDERLINED, URL), 'link.md', (forms) =>
    forms.markdown.replace(`<${URL}>\n`, `<${URL}> and more\n`),
  );
  expect(written).toBe(linked(UNDERLINED, URL).replace(`${URL}}}\\\n`, `${URL}}} and more\\\n`));
});

it('writes words typed after a link with no text around it in the link’s look, with no line', async () => {
  const alone = linked(UNDERLINED, URL).replace('Tickets: ', '');
  const written = await imported(alone, 'link.md', (forms) =>
    forms.markdown.replace(`<${URL}>\n`, `<${URL}> and more\n`),
  );
  expect(written).toContain(
    `${URL}}}\n\\f0\\fs24 \\cf3 \\expnd0\\expndtw0\\kerning0\n` +
      '\\outl0\\strokewidth0 \\strokec3  and more\\cf0 \\strokec2 \\\n',
  );
});

describe('new words for a link', () => {
  for (const [form, file, change] of [
    ['Markdown', 'link.md', markdownWith],
    ['JSON', 'link.json', jsonWith],
  ] as const) {
    it(`keep its underline in its colour in ${form}`, async () => {
      const written = await imported(linked(UNDERLINED, URL), file, change('the tickets'));
      expect(written).toContain(`{\\fldrslt ${UNDERLINED}the tickets}}`);
    });

    it(`keep its strike in ${form}`, async () => {
      const written = await imported(linked(STRUCK, URL), file, change('the tickets'));
      expect(written).toContain(`{\\fldrslt ${STRUCK}the tickets}}`);
    });

    it(`stay without a line where the link had none in ${form}`, async () => {
      const written = await imported(linked(BARE, URL), file, change('the tickets'));
      expect(written).toContain(`{\\fldrslt ${BARE}the tickets}}`);
    });
  }
});

it('draws a link to a new address as new words, with no line of the link it replaces', async () => {
  const written = await imported(linked(UNDERLINED, URL), 'link.md', (forms) =>
    forms.markdown.replace(`<${URL}>`, '[the tickets](https://y.example)'),
  );
  expect(written).toContain('{\\fldrslt \\cf3 \\strokec3 the tickets}}');
});

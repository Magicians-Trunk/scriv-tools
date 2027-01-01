import { describe, expect, it } from 'vite-plus/test';
import { link } from '../../test/rtf-builder.ts';
import { fixtureFiles } from '../../test/fixture.ts';
import { ARIAL_SETTINGS, STORED_FONT } from '../../test/stored-font.ts';
import {
  commentText,
  documentRichText,
  newComment,
  readDocumentText,
  withFont,
  writeComments,
} from '../document/document.ts';
import type { DocumentText } from '../document/document.ts';
import { textBytes } from '../project/files.ts';
import type { MemoryFiles } from '../project/memory-files.ts';
import { SAMPLE_TEXT, sampleInFont } from '../project/project-styles.ts';
import type { ProjectStyle } from '../project/project-styles.ts';
import { preferencesPath } from '../rtf/plain-look.ts';
import { newTextFont } from '../rtf/text-font.ts';
import type { FontOf } from '../rtf/text-font.ts';
import { newUnread } from '../xml/xml-codec.ts';
import { mergeDocument } from './document-merge.ts';
import { mergePage, mergeRtf, pageFiles, readPage } from './page-merge.ts';
import type { Page } from './page-merge.ts';
import { mergeStyles } from './styles-merge.ts';

/** Which of ours and theirs a save of this version wrote, and so gave a font. */
const SAVED = [
  ['no side', []],
  ['ours', ['ours']],
  ['theirs', ['theirs']],
  ['both sides', ['ours', 'theirs']],
] as const;

/** RTF with no font, as a style, a comment or a text held it. */
const bare = (text: string) => `{\\rtf1\\ansi\\ansicpg1252\\uc0\n${text}}`;

const arial: FontOf = () => ({ font: { name: 'ArialMT', family: 'swiss', charset: 0 }, size: 13 });

/** Text with no font, or in the font that a save gives it. */
const text = (rtf: string, isSaved: boolean, fontOf = newTextFont) =>
  isSaved ? withFont(readDocumentText(bare(rtf)), fontOf) : readDocumentText(bare(rtf));

/** The fonts of a document's parts, each once. */
const fontsOf = (document: DocumentText) => [
  ...new Set(
    documentRichText(document).paragraphs.flatMap(({ content, end }) =>
      [...content, end].map(({ format }) => format.font?.name),
    ),
  ),
];

const NO_FILES = fixtureFiles({ items: [] });
const { dir: DIR } = NO_FILES;
const PROJECT = { styles: [], files: NO_FILES.files };
const PAGE: Page = { dir: DIR, id: 'A', part: 'content' };
const [RTF = '', , COMMENTS = ''] = pageFiles(PAGE);

const courier: FontOf = () => ({ font: { name: 'Courier', family: 'modern' }, size: 12 });

/** Page A with a comment on each of two words, with the font that a save gives, or none. */
async function commented(one: string, two: string, isSaved: boolean): Promise<MemoryFiles> {
  const linked = `${link('scrivcmt://C1', 'one')} ${link('scrivcmt://C2', 'two')}`;
  const { files } = fixtureFiles({ items: [{ id: 'A', title: 'A', text: linked }] });
  const comments = Object.entries({ C1: one, C2: two }).map(([id, words]) => ({
    ...newComment(id, '', false),
    text: readDocumentText(bare(words)),
  }));
  const written = writeComments({ comments, unsupported: newUnread() });
  const held = isSaved
    ? written
    : written.replaceAll(/\{\\rtf1[^\]]*?\\fs24 ([^}]*)\}/g, (_rtf, words: string) => bare(words));
  expect(held.includes('fonttbl')).toBe(isSaved);
  await files.writeAll([[COMMENTS, textBytes(held)]]);
  return files;
}

/** A paragraph style, whose sample has the project's font, or none. */
function paraStyle(id: string, name: string, isSaved: boolean, rtf = SAMPLE_TEXT): ProjectStyle {
  const format = readDocumentText(bare(rtf));
  return { id, name, type: 'Para', format: isSaved ? sampleInFont(format, arial) : format };
}

/** Two styles, the second with no words. */
const list = (isSaved: boolean, second = 'Second'): ProjectStyle[] => [
  paraStyle('1', 'First', isSaved),
  paraStyle('2', second, isSaved, ''),
];

/** Page A with this RTF, in a project that stores Arial. */
async function storing(rtf: string): Promise<MemoryFiles> {
  const { files } = fixtureFiles({ items: [{ id: 'A', title: 'A', text: 'x' }] });
  await files.writeAll([
    [RTF, textBytes(rtf)],
    [preferencesPath(DIR), textBytes(ARIAL_SETTINGS)],
  ]);
  return files;
}

/** Page A with no text, and one comment. */
async function textless(comment: string): Promise<MemoryFiles> {
  const { files } = fixtureFiles({ items: [{ id: 'A', title: 'A', text: 'x' }] });
  const comments = [newComment(comment, comment, false)];
  await files.writeAll([
    [RTF, undefined],
    [COMMENTS, textBytes(writeComments({ comments, unsupported: newUnread() }))],
  ]);
  return files;
}

describe.each(SAVED)(
  'a merge where a save gave a font to %s',
  (_name, saved: readonly string[]) => {
    const [ours, theirs] = [saved.includes('ours'), saved.includes('theirs')];

    it('takes the words that each side changed', async () => {
      const { document, conflicts } = await mergeDocument(
        PROJECT,
        text('one two\\\nthree', false),
        text('one two!\\\nthree', ours),
        text('zero two\\\nthree', theirs),
      );
      expect(conflicts).toEqual([]);
      expect(commentText({ ...newComment('C', '', false), text: document })).toBe(
        'zero two!\nthree',
      );
      expect(fontsOf(document)).toEqual([saved.length > 0 ? newTextFont().font.name : undefined]);
    });

    it('takes the comment that each side changed, in a page', async () => {
      const { files, conflicts } = await mergePage(PAGE, {
        base: await commented('a', 'b', false),
        ours: await commented('a, ours', 'b', ours),
        theirs: await commented('a', 'b, theirs', theirs),
      });
      expect(conflicts).toEqual([]);
      const { comments } = await readPage(PAGE, files);
      expect(comments.map((held) => commentText(held))).toEqual(['a, ours', 'b, theirs']);
      expect(comments.flatMap((held) => fontsOf(held.text))).toEqual([
        newTextFont().font.name,
        newTextFont().font.name,
      ]);
    });

    it('takes the style that each side changed, also one with no words', () => {
      const bold = paraStyle('1', 'First', theirs, '\\b Attributes');
      const { styles, conflicts } = mergeStyles(
        {
          base: list(false),
          ours: list(ours, 'Renamed'),
          theirs: [bold, list(theirs)[1]!],
        },
        NO_FILES.files,
      );
      expect(conflicts).toEqual([]);
      expect(styles.map(({ name }) => name)).toEqual(['First', 'Renamed']);
      expect(styles[0]).toBe(bold);
    });
  },
);

describe('a font that a side chose', () => {
  it('is known from the ends of its lines where it has no words', async () => {
    const { document, conflicts } = await mergeDocument(
      PROJECT,
      text('\\\n', false),
      text('\\\n', true, arial),
      text('\\\ntwo', false),
    );
    expect(conflicts).toEqual([]);
    expect(commentText({ ...newComment('C', '', false), text: document })).toBe('\ntwo');
    expect(fontsOf(document)).toEqual(['ArialMT']);
  });

  it("is that side's change, beside the font that a save gives", async () => {
    const { document } = await mergeDocument(
      PROJECT,
      text('one', false),
      text('one', true),
      text('one', true, arial),
    );
    expect(fontsOf(document)).toEqual(['ArialMT']);
  });

  it('leaves text with no font as it is, where each side chose one of its own', async () => {
    const { document, conflicts } = await mergeDocument(
      PROJECT,
      text('one', false),
      text('one', true, courier),
      text('one', true, arial),
    );
    expect(conflicts).toHaveLength(1);
    expect(fontsOf(document)).toEqual(['Courier']);
  });
});

describe('the font of a merged text that had none', () => {
  const [BASE, OURS, THEIRS] = [bare('one two'), bare('one two!'), bare('zero two')];

  it("is the project's own, in a page", async () => {
    const { files, conflicts } = await mergePage(PAGE, {
      base: await storing(BASE),
      ours: await storing(OURS),
      theirs: await storing(THEIRS),
    });
    expect(conflicts).toEqual([]);
    expect(fontsOf(await readPage(PAGE, files))).toEqual([STORED_FONT]);
  });

  it('is none for RTF alone, and the one of a side that has it', async () => {
    const none = await mergeRtf(BASE, OURS, THEIRS, 'x.rtf');
    expect(none).toEqual({ text: bare('zero two!'), conflicts: [] });
    const saved = withFont(readDocumentText(OURS), arial).source;
    const { text: merged, conflicts } = await mergeRtf(BASE, saved, THEIRS, 'x.rtf');
    expect(conflicts).toEqual([]);
    expect(fontsOf(readDocumentText(merged))).toEqual(['ArialMT']);
  });

  it('is not written for a page whose text goes', async () => {
    const { files } = await mergePage(PAGE, {
      base: await textless('a'),
      ours: await textless('b'),
      theirs: await textless('c'),
    });
    expect(files.get(RTF)).toBeUndefined();
  });
});

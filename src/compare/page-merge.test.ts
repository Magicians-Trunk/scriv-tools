import * as path from 'pathe';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { fixtureFiles, STYLES } from '../../test/fixture.ts';
import { codeSpan, link, PARA, rtfDocument } from '../../test/rtf-builder.ts';
import {
  NEW_COMMENT_COLOR,
  projectDocuments,
  readDocumentText,
  writeComments,
} from '../document/document.ts';
import type { DocumentText } from '../document/document.ts';
import { EditError, readParagraphs } from '../edit/edit-pieces.ts';
import { textBytes } from '../project/files.ts';
import type { MemoryFiles } from '../project/memory-files.ts';
import { readStyles } from '../project/project-styles.ts';
import { bytesOf } from '../project/save-content.ts';
import type { FileContent } from '../project/save-content.ts';
import type { MarkupNode } from '../rtf/markup.ts';
import { newUnread } from '../xml/xml-codec.ts';
import { mergePage, mergeRtf, pageFiles } from './page-merge.ts';
import type { MergedPage, Page } from './page-merge.ts';
import { plainText } from './text-compare.ts';
import { isThere } from '../project/file-reads.ts';

/**
 * What the next `makeEdits` will throw. No page found so far makes a merge refuse: edits that
 * overlap conflict, and those that do not go in together.
 */
const refusal = vi.hoisted((): { error?: Error } => ({}));

vi.mock('../edit/document-edits.ts', async (original) => {
  const actual = await original<typeof import('../edit/document-edits.ts')>();
  return {
    ...actual,
    makeEdits: async (...args: Parameters<typeof actual.makeEdits>) => {
      if (refusal.error) {
        throw refusal.error;
      }
      await actual.makeEdits(...args);
    },
  };
});

afterEach(() => {
  delete refusal.error;
});

/** One side's page A: the body of its RTF, the style IDs its markers number, and its comments. */
interface Version {
  text: string;
  styles?: string[];
  /** Each comment's text, by its ID. */
  comments?: Record<string, string>;
}

/** The project's folder, as each side's fixture has it. */
const DIR = fixtureFiles({ items: [] }).dir;

/** Page A's text. */
const PAGE: Page = { dir: DIR, id: 'A', part: 'content' };

/** The page's RTF, style IDs and comments files. */
const [RTF = '', STYLE_IDS = '', COMMENTS = ''] = pageFiles(PAGE);

/** A side's project, with page A as `version` has it. */
async function side({ text, styles, comments }: Version): Promise<MemoryFiles> {
  const { files } = fixtureFiles({
    items: [{ id: 'A', title: 'A', text, ...(styles && { styles }) }],
  });
  if (comments) {
    const each = Object.entries(comments).map(([id, words]) => ({
      id,
      collapsed: false,
      color: [...NEW_COMMENT_COLOR],
      text: readDocumentText(rtfDocument(words)),
    }));
    await files.writeAll([
      [COMMENTS, textBytes(writeComments({ comments: each, unsupported: newUnread() }))],
    ]);
  }
  return files;
}

/** Merges three versions of page A. */
const merge = async (base: Version, ours: Version, theirs: Version) =>
  mergePage(PAGE, { base: await side(base), ours: await side(ours), theirs: await side(theirs) });

/** Page A as the files that a merge gives hold it. */
async function written(files: MergedPage['files']): Promise<DocumentText> {
  const into = await side({ text: '' });
  for (const [file, content] of files) {
    if (content === undefined) {
      await into.writeAll([[file, undefined]]);
    } else {
      await into.writeAll([[file, bytesOf(file, content)]]);
    }
  }
  return await projectDocuments(DIR, into).promises.text('A');
}

/** The indexes that the style markers of `nodes` open. */
const opened = (nodes: MarkupNode[]): number[] =>
  nodes.flatMap((node) => {
    if (node.kind === 'style') {
      return node.closing ? [] : [node.index];
    }
    return 'content' in node ? opened(node.content) : [];
  });

/** The project's styles, as each side's fixture has them. */
const PROJECT = {
  styles: await readStyles(DIR, (await side({ text: '' })).promises),
  files: await side({ text: '' }),
};

/** The words of each paragraph of a document. */
const wordsOf = (document: DocumentText) =>
  readParagraphs(PROJECT, document).map(({ text }) => plainText(text));

/** Each paragraph of a page: its words, and the style IDs that its markers open. */
function paragraphs(document: DocumentText) {
  const words = wordsOf(document);
  return document.paragraphs.map(({ content }, at) => ({
    words: words[at],
    styles: opened(content).map((index) => document.styleIds[index]),
  }));
}

/** Each comment of a page, by its ID: what it says. */
const commentsOf = (document: DocumentText) =>
  Object.fromEntries(document.comments.map(({ id, text }) => [id, wordsOf(text).join('\n')]));

/** Each file of a side's page A, as `mergePage` gives it. */
async function filesOf(version: Version): Promise<Map<string, FileContent>> {
  const files = await side(version);
  const read = async (file: string) =>
    (await isThere(files.promises, file))
      ? new TextDecoder('latin1').decode(await files.promises.readFile(file))
      : undefined;
  const held = new Map<string, FileContent>();
  for (const file of [RTF, STYLE_IDS, COMMENTS]) {
    held.set(file, await read(file));
  }
  return held;
}

describe('mergePage', () => {
  const base: Version = { text: `one${PARA}two` };

  it('gives ours where theirs changed nothing, or made the same change, from the bytes alone', async () => {
    const ours = { text: `one!${PARA}two` };
    expect(await merge(base, ours, base)).toEqual({ files: await filesOf(ours), conflicts: [] });
    expect(await merge(base, ours, ours)).toEqual({ files: await filesOf(ours), conflicts: [] });
  });

  it('gives theirs as they wrote it where ours changed nothing', async () => {
    const theirs = { text: `one${PARA}two!`, styles: [STYLES.heading] };
    expect(await merge(base, base, theirs)).toEqual({
      files: await filesOf(theirs),
      conflicts: [],
    });
  });

  it('merges changes to different paragraphs, and to different words of one', async () => {
    const merged = await merge(
      { text: `alpha beta gamma${PARA}two` },
      { text: `ALPHA beta gamma${PARA}two` },
      { text: `alpha beta GAMMA${PARA}two!` },
    );
    expect(merged.conflicts).toEqual([]);
    expect(wordsOf(await written(merged.files))).toEqual(['ALPHA beta GAMMA', 'two!']);
  });

  it('gives each side its own style, where both sides number a different style 0', async () => {
    const merged = await merge(
      base,
      { text: `a ${codeSpan(0, 'one')}${PARA}two`, styles: [STYLES.codeSpan] },
      { text: `one${PARA}b ${codeSpan(0, 'two')}`, styles: [STYLES.heading] },
    );
    expect(merged.conflicts).toEqual([]);
    expect(merged.files.get(STYLE_IDS)).toBe(`${STYLES.codeSpan},${STYLES.heading}`);
    expect(paragraphs(await written(merged.files))).toEqual([
      { words: 'a one', styles: [STYLES.codeSpan] },
      { words: 'b two', styles: [STYLES.heading] },
    ]);
  });

  it("numbers the merged page's styles by the list git keeps, where only theirs changed it", async () => {
    const merged = await merge(
      { text: `a ${codeSpan(0, 'one')}${PARA}two`, styles: [STYLES.codeSpan] },
      { text: `a ${codeSpan(0, 'one')}!${PARA}two`, styles: [STYLES.codeSpan] },
      {
        text: `a ${codeSpan(1, 'one')}${PARA}b ${codeSpan(0, 'two')}`,
        styles: [STYLES.heading, STYLES.codeSpan],
      },
    );
    expect(merged.conflicts).toEqual([]);
    expect(merged.files.get(STYLE_IDS)).toBe(`${STYLES.heading},${STYLES.codeSpan}`);
    expect(paragraphs(await written(merged.files))).toEqual([
      { words: 'a one!', styles: [STYLES.codeSpan] },
      { words: 'b two', styles: [STYLES.heading] },
    ]);
  });

  it("keeps theirs' list where it only lists one more style, and the text did not change", async () => {
    const ours = { text: `a ${codeSpan(0, 'one')}!${PARA}two`, styles: [STYLES.codeSpan] };
    const merged = await merge(
      { text: `a ${codeSpan(0, 'one')}${PARA}two`, styles: [STYLES.codeSpan] },
      ours,
      { text: `a ${codeSpan(0, 'one')}${PARA}two`, styles: [STYLES.codeSpan, STYLES.heading] },
    );
    expect(merged.conflicts).toEqual([]);
    expect(merged.files.get(RTF)).toBe((await filesOf(ours)).get(RTF));
    expect(merged.files.get(STYLE_IDS)).toBe(`${STYLES.codeSpan},${STYLES.heading}`);
  });

  it('gives each side its own comment, where both sides link a different one', async () => {
    const merged = await merge(
      base,
      { text: `${link('scrivcmt://C1', 'one')}${PARA}two`, comments: { C1: 'first' } },
      { text: `one${PARA}${link('scrivcmt://C2', 'two')}`, comments: { C2: 'second' } },
    );
    expect(merged.conflicts).toEqual([]);
    expect(commentsOf(await written(merged.files))).toEqual({ C1: 'first', C2: 'second' });
    expect(merged.files.get(RTF)).toContain('scrivcmt://C1');
    expect(merged.files.get(RTF)).toContain('scrivcmt://C2');
  });

  it("takes theirs' change to a comment's text, where ours changed the words", async () => {
    const linked = `${link('scrivcmt://C1', 'one')}${PARA}two`;
    const merged = await merge(
      { text: linked, comments: { C1: 'first' } },
      { text: `${linked}!`, comments: { C1: 'first' } },
      { text: linked, comments: { C1: 'changed' } },
    );
    expect(merged.conflicts).toEqual([]);
    expect(commentsOf(await written(merged.files))).toEqual({ C1: 'changed' });
    expect(wordsOf(await written(merged.files))).toEqual(['one', 'two!']);
  });

  it('keeps ours where both changed the same words, and lists the conflict by item and part', async () => {
    const merged = await merge(
      { text: 'the old word' },
      { text: 'the new word' },
      { text: 'the other word' },
    );
    expect(wordsOf(await written(merged.files))).toEqual(['the new word']);
    expect(merged.conflicts).toMatchObject([
      { kind: 'document', item: 'A', part: 'content', conflict: { reason: 'words' } },
    ]);
  });

  it('gives ours, and says why, where the list git keeps lacks a style the merged page uses', async () => {
    const was = {
      text: `a ${codeSpan(0, 'one')}${PARA}b ${codeSpan(1, 'two')}`,
      styles: [STYLES.heading, STYLES.codeSpan],
    };
    const ours = { text: `a ${codeSpan(0, 'one')}${PARA}b two`, styles: [STYLES.heading] };
    const merged = await merge(was, ours, {
      text: `${was.text}${PARA}c ${codeSpan(1, 'three')}`,
      styles: was.styles,
    });
    expect(merged).toEqual({
      files: await filesOf(ours),
      conflicts: [
        {
          kind: 'refused',
          item: 'A',
          part: 'content',
          reason:
            'git keeps content.styles as ours has it, and it does not list every style that the merged page uses.',
        },
      ],
    });
  });

  it('gives ours, and says why, where the RTF git keeps does not fit the merged list of styles', async () => {
    const ours = { text: `a ${codeSpan(0, 'one')}`, styles: [STYLES.codeSpan] };
    const merged = await merge(
      { text: `a ${codeSpan(0, 'one')}`, styles: [STYLES.heading] },
      ours,
      {
        text: `a ${codeSpan(0, 'one')}${PARA}b ${codeSpan(1, 'two')}`,
        styles: [STYLES.heading, STYLES.codeSpan],
      },
    );
    expect(merged.files).toEqual(await filesOf(ours));
    expect(merged.conflicts).toEqual([
      expect.objectContaining({
        kind: 'refused',
        reason: 'git keeps content.rtf as theirs has it, and it does not fit the merged page.',
      }),
    ]);
  });

  it('keeps comments that git keeps in their own order, which read as the merged page has them', async () => {
    const linked = `${link('scrivcmt://C1', 'one')}${PARA}${link('scrivcmt://C2', 'two')}`;
    const was = { text: linked, comments: { C1: 'first', C2: 'second' } };
    const theirs = { text: linked, comments: { C2: 'second', C1: 'first' } };
    const merged = await merge(was, { ...was, text: `${linked}!` }, theirs);
    expect(merged.conflicts).toEqual([]);
    expect(merged.files.get(COMMENTS)).toBe((await filesOf(theirs)).get(COMMENTS));
  });

  it('gives ours, and says why, where both sides changed a file the merged page keeps nothing in', async () => {
    const both = `${link('scrivcmt://C1', 'one')}${PARA}${link('scrivcmt://C2', 'two')}`;
    const ours = { text: `one${PARA}${link('scrivcmt://C2', 'two')}`, comments: { C2: 'second' } };
    const merged = await merge({ text: both, comments: { C1: 'first', C2: 'second' } }, ours, {
      text: `${link('scrivcmt://C1', 'one')}${PARA}two`,
      comments: { C1: 'first' },
    });
    expect(merged.files).toEqual(await filesOf(ours));
    expect(merged.conflicts).toEqual([
      expect.objectContaining({
        kind: 'refused',
        reason:
          'both sides changed content.comments, and the merged page keeps nothing in it, so the file goes. Git cannot take a file out in a merge driver.',
      }),
    ]);
  });

  it('gives ours, and says why, when the page would not take theirs', async () => {
    refusal.error = new EditError('The table has no such cell.');
    const ours = { text: `one!${PARA}two` };
    const merged = await merge(base, ours, { text: `one${PARA}two!` });
    expect(merged).toEqual({
      files: await filesOf(ours),
      conflicts: [
        { kind: 'refused', item: 'A', part: 'content', reason: 'The table has no such cell.' },
      ],
    });
  });

  it("keeps an item's notes in its notes files", () => {
    const notes: Page = { ...PAGE, part: 'notes' };
    expect(pageFiles(notes).map((file) => path.basename(file))).toEqual([
      'notes.rtf',
      'notes.styles',
      'notes.comments',
    ]);
  });
});

describe('mergeRtf', () => {
  const base = rtfDocument(`one${PARA}two`);
  const name = 'Docs.scriv/Snapshots/A.snapshots/2026-01-01-10-00-00-0100.rtf';

  it('gives ours where theirs changed nothing, and theirs where ours changed nothing', async () => {
    const changed = rtfDocument(`one!${PARA}two`);
    expect(await mergeRtf(base, changed, base, name)).toEqual({ text: changed, conflicts: [] });
    expect(await mergeRtf(base, changed, changed, name)).toEqual({ text: changed, conflicts: [] });
    expect(await mergeRtf(base, base, changed, name)).toEqual({ text: changed, conflicts: [] });
  });

  it('merges different paragraphs, and names a conflict by the path', async () => {
    const ours = rtfDocument(`one!${PARA}two`);
    const merged = await mergeRtf(base, ours, rtfDocument(`one${PARA}two!`), name);
    expect(merged.conflicts).toEqual([]);
    expect(wordsOf(readDocumentText(merged.text))).toEqual(['one!', 'two!']);
    const clash = await mergeRtf(
      base,
      rtfDocument(`ONE${PARA}two`),
      rtfDocument(`uno${PARA}two`),
      name,
    );
    expect(clash.conflicts).toMatchObject([{ kind: 'document', item: name, part: 'content' }]);
  });

  it('gives ours, and says why, when the RTF would not take theirs', async () => {
    refusal.error = new EditError('It will not go.');
    const ours = rtfDocument(`one!${PARA}two`);
    expect(await mergeRtf(base, ours, rtfDocument(`one${PARA}two!`), name)).toEqual({
      text: ours,
      conflicts: [{ kind: 'refused', item: name, part: 'content', reason: 'It will not go.' }],
    });
  });
});

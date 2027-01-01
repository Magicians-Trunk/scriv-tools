/**
 * A comparison and a merge see a paragraph's Keep with Next and its header level, in a document and
 * in the sample of a style.
 */
import { describe, expect, it } from 'vite-plus/test';
import { fixtureProject, STYLES } from '../../test/fixture.ts';
import { BULLET, LIST, listItem, PARA, PLAIN, rtfDocument } from '../../test/rtf-builder.ts';
import { projectDocuments, readDocumentText } from '../document/document.ts';
import { documentEdits, makeEdits } from '../edit/document-edits.ts';
import { readParagraphs } from '../edit/edit-pieces.ts';
import type { DocumentEdit } from '../edit/editable.ts';
import { compareDocument } from './document-compare.ts';
import { mergeDocument } from './document-merge.ts';
import { documentFaces } from './paragraph-faces.ts';
import { memoryFiles } from '../project/memory-files.ts';
import { mergeStyles } from './styles-merge.ts';
import { plainText } from './text-compare.ts';

const KEEP = '<$ScrKeepWithNext>';

const item = (words: string) => `${LIST}${listItem(1, 0, BULLET, words)}${PLAIN}`;
const heading = (level: number, words: string) =>
  `<$Scr_H::${level}><$Scr_Ps::1>${words}<!$Scr_Ps::1><!$Scr_H::${level}>`;

/** A paragraph between two others. */
const between = (words: string, first = 'first') => `${first}${PARA}${words}${PARA}last`;

/** An item of a list between two paragraphs. */
const listed = (words: string) => `first${PARA}${item(words)}last`;

async function opened(texts: string[]) {
  const items = texts.map((text, at) => ({
    id: `D${at}`,
    title: `D${at}`,
    text,
    styles: [STYLES.codeBlock, STYLES.heading],
  }));
  const project = await fixtureProject({ items });
  const documents = projectDocuments(project.dir, project.files);
  return { project, read: await Promise.all(items.map(({ id }) => documents.promises.text(id))) };
}

/** A side of a merge: its text, or the edits that a person makes to the base. */
type Side = string | DocumentEdit[];

/** What the second paragraph of a merge is, and why the merge is in conflict. */
async function middle(base: string, ours: Side, theirs: Side) {
  const texts = [base, ours, theirs].map((side) => (typeof side === 'string' ? side : base));
  const { project, read } = await opened(texts);
  for (const [at, side] of [ours, theirs].entries()) {
    if (typeof side !== 'string') {
      await makeEdits(project, read[at + 1]!, side);
    }
  }
  const { document, conflicts } = await mergeDocument(project, read[0]!, read[1]!, read[2]!);
  const { keeps, read: now } = documentFaces(project, document)[1]!;
  return {
    keeps,
    ...(now.style && { style: now.style }),
    ...(now.level && { level: now.level }),
    ...(now.list && { isItem: true }),
    ...(conflicts.length > 0 && { conflicts: conflicts.map(({ reason }) => reason) }),
  };
}

/** Edits to the second paragraph. */
const keep = (on: boolean): DocumentEdit => ({ kind: 'keep', paragraph: 1, keep: on });
const styled = (style: string, level?: number): DocumentEdit => ({
  kind: 'style',
  paragraph: 1,
  style,
  ...(level !== undefined && { level }),
});

/** A style whose sample holds `body`. */
const sampled = (body: string) => ({
  id: 'S-TITLE',
  name: 'Title',
  type: 'Para+Char' as const,
  format: readDocumentText(rtfDocument(body)),
});

const titleAt = (level: number) => `<$Scr_H::${level}>Title<!$Scr_H::${level}>`;

describe('Keep with Next', () => {
  it('is a change that a comparison sees and its edits make, on and off', async () => {
    const { project, read } = await opened([between('one two'), between(`${KEEP}one two`)]);
    for (const [was, now, on] of [
      [read[0]!, read[1]!, true],
      [read[1]!, read[0]!, false],
    ] as const) {
      const { changed, lines } = compareDocument(project, was, now);
      expect(changed).toBe(true);
      expect(lines[1]).toMatchObject({ formatting: ['keepWithNext'], words: [] });
      const edits = await documentEdits(project, was, now);
      expect(edits).toEqual([keep(on)]);
      const made = structuredClone(was);
      await makeEdits(project, made, edits);
      expect(compareDocument(project, made, now).changed).toBe(false);
    }
  });

  it('merges from the side that changed it, beside other words of the other side', async () => {
    const [was, kept] = [between('one two'), between(`${KEEP}one two`)];
    expect(await middle(was, between('one two', '1st'), kept)).toEqual({ keeps: true });
    expect(await middle(was, between('one 2'), kept)).toEqual({ keeps: true });
    expect(await middle(was, kept, between('one 2'))).toEqual({ keeps: true });
    expect(await middle(kept, kept, was)).toEqual({ keeps: false });
    expect(await middle(was, kept, kept)).toEqual({ keeps: true });
  });

  it('stays where the other side restyles the paragraph', async () => {
    const was = between('one two');
    const kept = { keeps: true, style: 'Code Block' };
    expect(await middle(was, [keep(true)], [styled('Code Block')])).toEqual(kept);
    expect(await middle(was, [styled('Code Block')], [keep(true)])).toEqual(kept);
    expect(await middle(was, between(`${KEEP}one two`), listed('one two'))).toEqual({
      keeps: true,
      isItem: true,
    });
    expect(await middle(listed('one two'), listed(`${KEEP}one two`), was)).toEqual({ keeps: true });
  });

  it('stays as theirs restyles it beside a paragraph that ours split', async () => {
    const was = `first${PARA}one two${PARA}last words here`;
    const split = `first${PARA}one two${PARA}last words${PARA}here`;
    expect(await middle(was, split, [styled('Code Block'), keep(true)])).toEqual({
      keeps: true,
      style: 'Code Block',
    });
  });

  it('goes in with a split of the paragraph where ours changed the words that the split takes off', async () => {
    const was = `Top.${PARA}alpha beta gamma delta${PARA}End.`;
    const changed = `Top.${PARA}alpha beta gamma typed delta${PARA}End.`;
    const split = `Top.${PARA}${KEEP}alpha beta${PARA}gamma delta${PARA}End.`;
    const whole = `Top.${PARA}${KEEP}alpha beta gamma delta${PARA}End.`;
    for (const [theirs, words] of [
      [split, ['Top.', 'alpha beta', 'gamma typed delta', 'End.']],
      [whole, ['Top.', 'alpha beta gamma typed delta', 'End.']],
    ] as const) {
      expect(await middle(was, changed, theirs)).toEqual({ keeps: true });
      const { project, read } = await opened([was, changed, theirs]);
      const { document } = await mergeDocument(project, read[0]!, read[1]!, read[2]!);
      const now = readParagraphs(project, document);
      expect(now.map(({ text }) => plainText(text))).toEqual(words);
    }
  });

  it('goes where one side takes it away and the other restyles the paragraph', async () => {
    const was = between(`${KEEP}one two`);
    const restyle = [styled('Code Block'), keep(true)];
    const gone = { keeps: false, style: 'Code Block' };
    expect(await middle(was, [keep(false)], restyle)).toEqual(gone);
    expect(await middle(was, restyle, [keep(false)])).toEqual(gone);
  });

  it('comes from the side that says it where both give the paragraph one style', async () => {
    const was = between('one two');
    const [restyle, both] = [[styled('Code Block')], [styled('Code Block'), keep(true)]];
    const kept = { keeps: true, style: 'Code Block' };
    expect(await middle(was, restyle, both)).toEqual(kept);
    expect(await middle(was, both, restyle)).toEqual(kept);
    expect(await middle(was, both, both)).toEqual(kept);
  });

  it('stays as ours has it where the two styles are in conflict', async () => {
    const theirs = [styled('Heading 1'), keep(true)];
    expect(await middle(between('one two'), [styled('Code Block')], theirs)).toEqual({
      keeps: false,
      style: 'Code Block',
      conflicts: ['style'],
    });
  });

  it('is a conflict where the look of theirs takes the whole paragraph', async () => {
    const theirs = between(String.raw`<$Scr_Ps::0>\f1\fs40 one two\f0\fs24 <!$Scr_Ps::0>`);
    expect(await middle(between('one two'), [keep(true)], theirs)).toEqual({
      keeps: true,
      conflicts: ['removed'],
    });
  });

  it('is a conflict where the other side took the paragraph away', async () => {
    const { project, read } = await opened([
      between('one two'),
      `first${PARA}last`,
      between(`${KEEP}one two`),
    ]);
    const { conflicts } = await mergeDocument(project, read[0]!, read[1]!, read[2]!);
    expect(conflicts).toEqual([
      expect.objectContaining({
        reason: 'removed',
        edit: keep(true),
      }),
    ]);
  });
});

describe('a header level', () => {
  const second = { keeps: false, style: 'Heading 1', level: 2 };

  it('merges from the side that changed it', async () => {
    const was = between(heading(1, 'one two'));
    const other = between(heading(1, 'one two'), '1st');
    expect(await middle(was, other, between(heading(2, 'one two')))).toEqual(second);
    expect(await middle(was, between(heading(1, 'one 2')), [styled('Heading 1', 2)])).toEqual(
      second,
    );
    expect(await middle(was, [styled('Heading 1', 2)], between(heading(1, 'one 2')))).toEqual(
      second,
    );
  });

  it('is a conflict where each side gives another one', async () => {
    const was = between(heading(1, 'one two'));
    expect(await middle(was, [styled('Heading 1', 2)], [styled('Heading 1', 3)])).toEqual({
      ...second,
      conflicts: ['style'],
    });
  });
});

describe('the sample of a style', () => {
  it.each([
    ['Keep with Next', `${KEEP}Title`, 'Title'],
    ['a header level', titleAt(1), titleAt(2)],
    ['a level in one version only', titleAt(1), 'Title'],
  ])('keeps the change of one side to %s', (_what, was, now) => {
    const [base, changed] = [sampled(was), sampled(now)];
    for (const [ours, theirs] of [
      [base, changed],
      [changed, base],
    ] as const) {
      const { styles, conflicts } = mergeStyles(
        { base: [base], ours: [ours], theirs: [theirs] },
        memoryFiles(),
      );
      expect(styles).toEqual([changed]);
      expect(conflicts).toEqual([]);
    }
  });
});

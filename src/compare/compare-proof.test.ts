/** The proof of the compare: its edits, once made, give the other version, over every fixture. */
import { memoryFiles } from '../project/memory-files.ts';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { beforeAll, describe, expect, it } from 'vite-plus/test';
import { heldFixture } from '../../test/held-fixture.ts';
import type { HeldFolder } from '../../test/held-fixture.ts';
import { compareDocument } from './document-compare.ts';
import { composeEdits, documentEdits, makeEdits, reverseEdits } from '../edit/document-edits.ts';
import { mergeDocument } from './document-merge.ts';
import { projectDocuments } from '../document/document.ts';
import type { DocumentText } from '../document/document.ts';
import { EditError, readParagraphs } from '../edit/edit-pieces.ts';
import type { DocumentEdit } from '../edit/editable.ts';
import { flatten, openInMemory } from '../project/project.ts';
import type { Project } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import type { ItemDocumentsChange } from '../project/save-types.ts';
import { plainText } from './text-compare.ts';

const fixtures = path.join(import.meta.dirname, '..', '..', 'test', 'fixtures');
const names = fs.readdirSync(fixtures).filter((name) => name.endsWith('.scriv'));

/** A fixture's project and its documents' texts, from its files held in memory. */
async function opened(fixture: HeldFolder) {
  const files = fixture.held();
  const project = await openInMemory(fixture.dir, files);
  const documents = projectDocuments(project.dir, files);
  const texts = await Promise.all(
    flatten(project.binder).flatMap(({ id }) =>
      (['content', 'notes'] as const).map((part) => documents.promises.text(id, part)),
    ),
  );
  return { project, texts: texts.filter(({ paragraphs }) => paragraphs.length > 0) };
}

const NOTHING = projectDocuments('/none', memoryFiles()).promises.text;

/**
 * The documents of check-editor.scriv that the merge proof runs on, so that its time stays short.
 * The fixture is Scrivener's own RTF with its words swapped. A merge over its 33 documents with words
 * takes seconds. It has no tables, pictures, notes, footnotes or comments, which other fixtures hold.
 * The sample holds each kind it does have:
 *
 * * 14C845C3 - the longest document, with the most character styles, and lists and paragraph
 *   styles too.
 * * 268B5792 - the document with the most list items.
 * * 332969E6, 3BC47A61 and 9A6D3385 - the only three documents with links. The proof cuts no word
 *   that runs into a link, so these prove a link kept through the merge and the save.
 *
 * The other proofs read every document of each fixture.
 */
const CHECK_EDITOR_SAMPLE = new Set([
  '14C845C3-2D6C-4AC5-9AF3-86D7AD6AF027',
  '268B5792-691C-4E2E-9FB2-D1F44E17B086',
  '332969E6-7B67-4832-823A-235E17ABBF18',
  '3BC47A61-5F2D-4993-8E3E-2DF5DA3E4B72',
  '9A6D3385-60FD-4C28-9BAE-1B4469476F2C',
]);

const WORDS = new Intl.Segmenter('en', { granularity: 'word' });

/**
 * The first and last words of each paragraph that has two, as edits that each make a new word. The
 * test tries each pair on one copy that keeps those before it, since each touches its own paragraph
 * alone. A pair refused spoils that copy, so the test makes a new one of those kept.
 */
async function endWords(project: Project, document: DocumentText) {
  const first: DocumentEdit[] = [];
  const last: DocumentEdit[] = [];
  let tried = structuredClone(document);
  for (const { paragraph, text } of readParagraphs(project, document)) {
    const words = Array.from(WORDS.segment(plainText(text))).filter((word) => word.isWordLike);
    if (words.length < 2) {
      continue;
    }
    const edit = (word: Intl.SegmentData, made: string): DocumentEdit => ({
      kind: 'replace',
      paragraph,
      start: word.index,
      end: word.index + word.segment.length,
      text: made,
    });
    const pair = [edit(words[0]!, 'oursword'), edit(words.at(-1)!, 'theirsword')];
    try {
      await makeEdits(project, tried, pair);
    } catch (error) {
      // A word that runs into a link or a note cannot be cut there: it is no word to prove on.
      if (!(error instanceof EditError)) {
        throw error;
      }
      tried = structuredClone(document);
      await makeEdits(project, tried, [...first, ...last]);
      continue;
    }
    first.push(pair[0]!);
    last.push(pair[1]!);
  }
  return { first, last };
}

describe.each(names)('%s', async (name) => {
  const fixture = heldFixture(name);
  const { project, texts } = await opened(fixture);
  const made = async (from: DocumentText, edits: Parameters<typeof makeEdits>[2]) => {
    const copy = structuredClone(from);
    await makeEdits(project, copy, edits);
    return copy;
  };
  const differs = (a: DocumentText, b: DocumentText) => compareDocument(project, a, b).changed;

  it.each([1, 2, 3])('turns every document into the one %i after it', async (step) => {
    const results: boolean[] = [];
    for (const [at, a] of texts.entries()) {
      const b = texts[(at + step) % texts.length]!;
      results.push(differs(await made(a, await documentEdits(project, a, b)), b));
    }
    expect(results).not.toContain(true);
  });

  it('turns every document to and from nothing', async () => {
    const empty = await NOTHING('none');
    const results: boolean[] = [];
    for (const a of texts) {
      results.push(differs(await made(a, await documentEdits(project, a, empty)), empty));
      results.push(differs(await made(empty, await documentEdits(project, empty, a)), a));
    }
    expect(results).not.toContain(true);
  });

  describe('the edits from each document to the next', () => {
    // Found once: those after one are the next one's.
    const steps: DocumentEdit[][] = [];
    beforeAll(async () => {
      for (const [at, a] of texts.entries()) {
        steps.push(await documentEdits(project, a, texts[(at + 1) % texts.length]!));
      }
    });

    it('go back', async () => {
      const results: boolean[] = [];
      for (const [at, a] of texts.entries()) {
        const edits = steps[at]!;
        const once = await made(a, edits);
        results.push(differs(await made(once, await reverseEdits(project, a, edits)), a));
      }
      expect(results).not.toContain(true);
    });

    it('make one change with those after them', async () => {
      const results: boolean[] = [];
      for (const [at, a] of texts.entries()) {
        const edits = steps[at]!;
        const next = steps[(at + 1) % texts.length]!;
        const composed = await composeEdits(project, a, edits, next);
        results.push(differs(await made(a, composed), await made(await made(a, edits), next)));
      }
      expect(results).not.toContain(true);
    });
  });

  it('merges two changes to words of one paragraph, and reads the same once saved', async () => {
    const files = fixture.held();
    const held = await openInMemory(fixture.dir, files);
    const documents = projectDocuments(held.dir, files);
    const changes = new Map<string, ItemDocumentsChange>();
    const wanted = new Map<string, DocumentText>();
    const sampled = name === 'check-editor.scriv';
    const items = flatten(held.binder).filter(({ id }) => !sampled || CHECK_EDITOR_SAMPLE.has(id));
    for (const { id } of items) {
      const base = await documents.promises.text(id);
      const { first, last } = await endWords(held, base);
      if (first.length === 0) {
        continue;
      }
      const edited = async (edits: DocumentEdit[]) => {
        const copy = structuredClone(base);
        await makeEdits(held, copy, edits);
        return copy;
      };
      const ours = await edited(first);
      const kinds = (await documentEdits(held, base, ours)).map(({ kind }) => kind);
      expect(new Set(kinds)).toEqual(new Set(['replace']));
      const merged = await mergeDocument(held, base, ours, await edited(last));
      expect(merged.conflicts).toEqual([]);
      const want = await edited([...first, ...last]);
      expect(compareDocument(held, merged.document, want).changed).toBe(false);
      changes.set(id, { content: merged.document });
      wanted.set(id, want);
    }
    await saveProject(held, { documents: changes });
    const again = await openInMemory(held.dir, files);
    const saved = projectDocuments(again.dir, files);
    for (const [id, want] of wanted) {
      expect(compareDocument(again, await saved.promises.text(id), want).changed).toBe(false);
    }
  });
});

describe('the merge sample of check-editor.scriv', () => {
  it('has words to change in each of its documents, so the merge proof runs on each', async () => {
    const fixture = heldFixture('check-editor.scriv');
    const files = fixture.held();
    const held = await openInMemory(fixture.dir, files);
    const documents = projectDocuments(held.dir, files);
    const proved: string[] = [];
    for (const id of CHECK_EDITOR_SAMPLE) {
      if ((await endWords(held, await documents.promises.text(id))).first.length > 0) {
        proved.push(id);
      }
    }
    expect(proved).toEqual([...CHECK_EDITOR_SAMPLE]);
  });
});

/**
 * The check that a change brought back compiles to what the file holds, and an item's synopsis and
 * notes with changes to them run back, onto the fields as git last committed them.
 */
import type { BinderItem } from '../binder/binder-item.ts';
import { mergeDocument } from '../compare/document-merge.ts';
import type { DocumentText, ProjectDocuments } from '../document/document.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { binderIndex } from '../project/held-index.ts';
import type { ItemBack, SynopsisBack } from './change-set.ts';
import { changedModel } from './changed-model.ts';
import type { CompiledChange } from './compiled-changes.ts';
import { fileOfValueAsync } from './file-paths.ts';
import { readItems, shownOf } from '../markdown/item-forms.ts';
import { ofKind } from '../rtf/bound-marks.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import { changedText } from './item-back.ts';
import { replacedBlock } from './stretches.ts';
import { withParagraphs } from './written-paragraphs.ts';
import { sidesWithLinks } from './link-runs.ts';
import type { FileLinks } from './page-links.ts';
import { asItWas, readBack } from './read-back.ts';
import { reasonsHeld } from './held-reasons.ts';
import { styledText } from './tried-styles.ts';
import type { RunBack } from './item-back.ts';
import { foundNow, foundText, keptWords } from './text-steps-back.ts';
import { layoutReasons, orNoMapBack, textReasons } from './no-map-back.ts';
import { withoutStyleLook } from './layout-look-back.ts';
import { sizesOf } from '../edit/text-sizes.ts';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import { withStylesPicked } from '../markdown/style-fits.ts';
import type { NoMapBack } from './no-map-back.ts';
import { itemKey } from './other-halves.ts';
import { explained } from './recompile.ts';
import { readParagraphs } from '../edit/edit-pieces.ts';
import type { Committed, ReadFile } from './recompile.ts';

/**
 * Whether an item of the changed model goes in another file than it did. Its own file can be another
 * than the one that changed: a joined footnote is in the file of its place.
 */
async function movesFile(
  { model: was }: Committed,
  model: ScrivenerModel,
  item: BinderItem,
  value: string,
): Promise<boolean> {
  const held = binderIndex(was.project.binder).byId.get(item.id)!;
  const file = await fileOfValueAsync(value, held, was.documents.promises);
  return (await fileOfValueAsync(value, item, model.documents.promises)) !== file;
}

/** The styles of the text that some changes touch, of its paragraphs and its characters. */
async function stylesTouched(
  { model: { project, documents } }: Committed,
  { marks }: ReadFile['marked'],
  changes: readonly CompiledChange[],
): Promise<Set<string>> {
  const styles = new Set<string>();
  const touched = marks
    .filter(ofKind('source'))
    .filter(({ start, end }) =>
      changes.some(({ was }) => was && was.start < end && start < was.end),
    );
  for (const { item, paragraph } of touched) {
    const read = readParagraphs(project, await documents.promises.text(item))[paragraph]!;
    for (const { style } of [read, ...read.text]) {
      if (style !== undefined) {
        styles.add(style);
      }
    }
  }
  return styles;
}

/**
 * Why the committed model, with a part of the item changed, does not compile to what the file
 * holds for that part, or none where it does: the part's own changes, each in the same place and
 * saying the same, and none elsewhere. An item whose TargetFile is a folder goes in the file that
 * its title names in it, so a change to the title it takes moves it to another file, and cannot
 * map back. The model may make each change of `allowed`, its own by default.
 */
export async function notBack(
  committed: Committed,
  file: ReadFile,
  markdown: string,
  model: ScrivenerModel,
  id: string,
  own: CompiledChange[],
  allowed: readonly CompiledChange[] = own,
): Promise<NoMapBack[] | undefined> {
  const { field } = committed;
  if (field !== undefined) {
    const item = binderIndex(model.project.binder).byId.get(id)!;
    const value = item.metadata!.custom[field];
    if (value !== undefined && (await movesFile(committed, model, item, value))) {
      return [{ reason: 'folder-target', value }];
    }
  }
  if ((await explained(committed, file, markdown, model, own, allowed)) !== undefined) {
    return undefined;
  }
  const styles = await stylesTouched(committed, file.marked, own);
  const reasons = textReasons(committed, file.marked, markdown, own, styles);
  const held = binderIndex(committed.model.project.binder).byId.get(id)!;
  const brought = own.flatMap(({ now }) =>
    now === undefined ? [] : [markdown.slice(now.start, now.end)],
  );
  return reasonsHeld(committed.model, held, brought, reasons);
}

/** The synopsis that changes to an item's synopsis give, or why they cannot map back. */
async function synopsisOf(
  committed: Committed,
  file: ReadFile,
  markdown: string,
  item: BinderItem,
  changes: CompiledChange[],
): Promise<string | NoMapBack[]> {
  const synopsis = await synopsisBack(committed, item, file.marked, markdown, changes);
  if (synopsis === undefined) {
    return layoutReasons();
  }
  if (file.notes.holdsNew(synopsis)) {
    return [{ reason: 'footnote-in-words' }];
  }
  const model = changedModel(committed.model, item.id, { synopsis });
  return (await notBack(committed, file, markdown, model, item.id, changes)) ?? synopsis;
}

/** The notes that changes to an item's notes give, or why they cannot map back. */
async function notesOf(
  last: Committed,
  file: ReadFile,
  markdown: string,
  item: BinderItem,
  changes: CompiledChange[],
): Promise<DocumentText | NoMapBack[]> {
  return await orNoMapBack<DocumentText | NoMapBack[]>(
    async () => {
      const withNotes = (notes: DocumentText | undefined) =>
        changedModel(last.model, item.id, notes && { notes });
      const { made: notes, committed } = await styledText(last, file, markdown, {
        make: (by) => notesBack(by, item, file.marked, markdown, changes, file.links),
        modelOf: withNotes,
        itemsOf: () => new Set([item.id]),
        own: changes,
      });
      if (notes === undefined) {
        return layoutReasons();
      }
      return (
        (await notBack(committed, file, markdown, withNotes(notes), item.id, changes)) ?? notes
      );
    },
    (noMapBack) => noMapBack,
  );
}

/**
 * The synopsis and notes that an item's changes give, each on its own, merged three ways with the
 * project's, into the item's edit, or why each change to them cannot map back.
 */
export async function fieldsBack(
  committed: Committed,
  project: ScrivenerModel,
  file: ReadFile,
  markdown: string,
  item: BinderItem,
  changes: CompiledChange[],
  back: ItemBack,
  noMapBack: Map<CompiledChange, NoMapBack[]>,
): Promise<void> {
  const synopses = changes.filter((change) => change.part.kind === 'synopsis');
  const synopsis =
    synopses.length === 0
      ? undefined
      : (file.held.get(itemKey('synopsis', item.id)) ??
        (await synopsisOf(committed, file, markdown, item, synopses)));
  if (Array.isArray(synopsis)) {
    for (const change of synopses) {
      noMapBack.set(change, synopsis);
    }
  } else if (synopsis !== undefined) {
    back.synopsis = mergedSynopsis(
      await committed.model.documents.promises.synopsis(item.id),
      await project.documents.promises.synopsis(item.id),
      synopsis,
    );
  }
  const noted = changes.filter((change) => change.part.kind === 'notes');
  const notes =
    noted.length === 0
      ? undefined
      : (file.held.get(itemKey('notes', item.id)) ??
        (await notesOf(committed, file, markdown, item, noted)));
  if (Array.isArray(notes)) {
    for (const change of noted) {
      noMapBack.set(change, notes);
    }
  } else if (notes !== undefined) {
    back.notes = await mergeDocument(
      committed.model.project,
      await committed.model.documents.promises.text(item.id, 'notes'),
      await project.documents.promises.text(item.id, 'notes'),
      notes,
    );
  }
}

/** A synopsis merged three ways: the changes' synopsis, unless the project changed it to another. */
function mergedSynopsis(base: string, ours: string, theirs: string): SynopsisBack {
  if (ours === base || ours === theirs) {
    return { synopsis: theirs };
  }
  return { synopsis: ours, conflict: theirs };
}

/**
 * An item's synopsis or notes as the compile at the last commit wrote it, and as the file has it,
 * each run back through the text steps.
 */
interface FieldTexts {
  /** The field's text at the last commit. */
  was: string;
  /** The field's text in the file now. */
  now: string;
}

/**
 * The compiled text of an item's synopsis or notes, as it was and with the changes made, or none
 * where the changes touched the layout's text around the field, such as its subtitle.
 */
function fieldTexts(
  marked: BoundText,
  markdown: string,
  item: string,
  field: 'synopsis' | 'notes',
  changes: readonly CompiledChange[],
): FieldTexts | undefined {
  const mark = marked.marks
    .filter(ofKind('field'))
    .find((each) => each.item === item && each.field === field)!;
  const blocks = changes.map(replacedBlock);
  const start = Math.min(mark.start, ...blocks.map((block) => block.start));
  const end = Math.max(mark.end, ...blocks.map((block) => block.end));
  const before = marked.text.slice(start, mark.start);
  const after = marked.text.slice(mark.end, end);
  const now = changedText(marked, markdown, { start, end }, changes);
  if (
    now.length < before.length + after.length ||
    !now.startsWith(before) ||
    !now.endsWith(after)
  ) {
    return undefined;
  }
  const was = marked.text.slice(mark.start, mark.end);
  // A block that came goes in with empty lines around it, which the field's own text keeps only
  // where it had them.
  const changed = now.slice(before.length, now.length - after.length);
  const lead = /^\n*/.exec(was)![0].length;
  const trail = /\n*$/.exec(was)![0].length;
  const kept = changed.replace(/^\n*/, (lines) => lines.slice(0, lead));
  const held = kept.replace(/\n*$/, (lines) => lines.slice(0, trail));
  return { was: foundText(marked, mark), now: foundNow(marked, mark, held) };
}

/**
 * The item's synopsis with changes to it run back, or none where they touched the layout's text
 * around it. A step that runs one way only keeps what it changed in the committed synopsis, where
 * the change did not touch it.
 *
 * @param back - What runs the compile at the last commit back.
 * @param item - The item, as git committed it.
 * @param marked - The compile at the last commit, with its marks.
 * @param markdown - The compiled file now.
 * @param changes - The changes to the synopsis.
 */
async function synopsisBack(
  back: RunBack,
  item: BinderItem,
  marked: BoundText,
  markdown: string,
  changes: readonly CompiledChange[],
): Promise<string | undefined> {
  const texts = fieldTexts(marked, markdown, item.id, 'synopsis', changes);
  if (texts === undefined) {
    return undefined;
  }
  const { was: old, now: synopsis } = texts;
  return keptWords(old, await back.model.documents.promises.synopsis(item.id), synopsis);
}

/** The documents as `item import` reads them, with each item's notes in the place of its text. */
const notesAsText = ({ documents: { promises } }: ScrivenerModel): ProjectDocuments => ({
  promises: { ...promises, text: (id) => promises.text(id, 'notes') },
});

/**
 * The item's notes with changes to them run back, on the notes as they were committed, or none
 * where the changes touched the layout's text around them. The compiled notes, as they were and
 * with the changes, run back through the text steps and read as paragraphs. Each makes a version
 * of the committed notes, and the two merge onto them, as the item's text does.
 *
 * @param back - What runs the compile at the last commit back.
 * @param item - The item, as git committed it.
 * @param marked - The compile at the last commit, with its marks.
 * @param markdown - The compiled file now.
 * @param changes - The changes to the notes.
 * @param links - Where the file's links go. None where the compile writes none.
 * @throws {@link EditError} When the notes refuse the changes, as `item import` refuses them.
 */
async function notesBack(
  run: RunBack,
  item: BinderItem,
  marked: BoundText,
  markdown: string,
  changes: readonly CompiledChange[],
  links: FileLinks | undefined,
): Promise<DocumentText | undefined> {
  const texts = fieldTexts(marked, markdown, item.id, 'notes', changes);
  if (texts === undefined) {
    return undefined;
  }
  const notes = notesAsText(run.model);
  const sizes = await sizesOf(run.model.project, notes.promises, item.id);
  const back: RunBack = { ...run, sizes };
  const [held] = await readItems({ project: back.model.project, documents: notes }, [item]);
  const shown = shownOf(held!, back.roles);
  const read = {
    was: readBack(asItWas(back), texts.was, shown),
    now: withStylesPicked(back.fits, `${item.id}/notes`, (fits) =>
      readBack({ ...back, fits }, texts.now, shown),
    ),
  };
  const linked = links === undefined ? read : sidesWithLinks(read, shown, [], links);
  const sides = withoutStyleLook(back.model, shown, linked);
  const whole = (paragraphs: WrittenParagraph[]) => [{ first: 0, last: shown.length, paragraphs }];
  const was = await withParagraphs(back, item, whole(sides.was), notes);
  const now = await withParagraphs(back, item, whole(sides.now), notes);
  const base = await back.model.documents.promises.text(item.id, 'notes');
  return (await mergeDocument(back.model.project, was, base, now, () => 'theirs')).document;
}

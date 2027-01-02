/**
 * An item's title and text with changes to its compiled text run back, onto the item as git last
 * committed it. The changed compiled text runs back through the text steps, and reads as
 * Markdown, as `item import` reads it.
 */
import { unescapeMarks } from '../rtf/markdown-escapes.ts';
import type { BinderItem } from '../binder/binder-item.ts';
import { mergeDocument } from '../compare/document-merge.ts';
import type { DocumentText } from '../document/document.ts';
import { readParagraphs } from '../edit/edit-pieces.ts';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import { sizesOf } from '../edit/text-sizes.ts';
import type { TextSizes } from '../edit/text-sizes.ts';
import { readItems, shownOf } from '../markdown/item-forms.ts';
import type { StyleRoles } from '../markdown/style-mapping.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { ofKind } from '../rtf/bound-marks.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import type { BlockPlace, CompiledChange, CompiledPart } from './compiled-changes.ts';
import {
  checkGoneNotes,
  isNote,
  withDefinitions,
  withNotes,
  wordsOfNote,
} from './footnotes-back.ts';
import { commentsNow, linkedNotes, linkedSides } from './linked-notes.ts';
import { checkUnplaced, holdsPlaceholders, withPlaceholders } from './placeholders-back.ts';
import { theirsWithPlaceholders } from './placeholders-merge.ts';
import { asItWas, otherPlaces, paragraphCount, readBack, touchedLinks } from './read-back.ts';
import { sidesWithLinks } from './link-runs.ts';
import { withoutLabel } from './heading-label-text.ts';
import { withWordLinks, writtenNotes } from './word-links.ts';
import { frontCount, frontLines, frontNow } from './front-back.ts';
import { cameIn, fileEndAt, heldBeside, linesAfterAt, linesAt, rawIn } from './file-gaps.ts';
import { withParagraphs } from './written-paragraphs.ts';
import { rawReaderOf, rawSidesOf } from './raw-stretches.ts';
import type { RawSides, StretchText } from './raw-stretches.ts';
import { rawItemsBack } from './raw-items-back.ts';
import { plainRead } from './unconverted-back.ts';
import { withEmptyLines } from './lossy-layout.ts';
import type { ReadSides } from './lossy-layout.ts';
import { withoutLayoutText } from './layout-look-back.ts';
import { layoutOf } from './recompile.ts';
import type { SectionLayout } from './section-layout.ts';
import type { ReadFile } from './recompile.ts';
import { keptNotesRead } from './kept-notes-back.ts';
import { captionedRead } from './captions-back.ts';
import { captionsInPlace, withJoinedCells, withStyledCells } from './table-back.ts';
import { cutSpaces, withCutSpaces } from './trailing-space-back.ts';
import type { StylesBack } from './styles-back.ts';
import { withStylesPicked } from '../markdown/style-fits.ts';
import type { StyleFits } from '../markdown/style-fits.ts';
import { edited, foundEdits, foundNow, foundText, keptWords } from './text-steps-back.ts';
import type { TextStepName } from './text-steps.ts';
import { stretchReads } from './stretch-reads.ts';
import { replacedBlock, stretchesOf } from './stretches.ts';
import type { Stretch } from './stretches.ts';
import { isBeforeBreak, pastTable } from './table-end.ts';

/** What runs the compile at the last commit back: its model, its text steps and its styles' roles. */
export interface RunBack {
  /** The project as git committed it. */
  model: ScrivenerModel;
  /** The text steps that ran, in order. */
  chain: readonly TextStepName[];
  /** Which style means what, as `item import` reads Markdown, by the format's own styles. */
  roles: StyleRoles;
  /** The format's styles that run back. */
  styles: StylesBack;
  /** How text that more than one style, or no style, makes comes back. */
  fits: StyleFits;
  /** The size of the text of each paragraph of the item that runs back. */
  sizes?: TextSizes;
}

/**
 * The new text of a change: the block now, or none for a block that went. A block that came goes
 * in with empty lines around it, which Markdown reads as one break between blocks. At the start of
 * the file nothing stands before it, so no empty line goes there. The label of a heading is the
 * compile's, and no part of the text.
 */
function newText(
  marked: BoundText,
  { now, was, at, own }: CompiledChange,
  markdown: string,
): string {
  if (now === undefined) {
    return '';
  }
  const block = own ?? markdown.slice(now.start, now.end);
  if (was !== undefined) {
    return withoutLabel(marked, was, block);
  }
  return at === 0 ? `${block}\n\n` : `\n\n${block}\n\n`;
}

/**
 * The compiled text from `place.start` to `place.end`, with each change in it made: the block now
 * in place of the block that was, nothing for a block that went, and each block that came where it
 * goes.
 */
export function changedText(
  marked: BoundText,
  markdown: string,
  place: BlockPlace,
  changes: readonly CompiledChange[],
): string {
  return edited(
    marked.text.slice(place.start, place.end),
    changes.map((change) => {
      const { start, end } = replacedBlock(change);
      return {
        start: start - place.start,
        end: end - place.start,
        text: newText(marked, change, markdown),
      };
    }),
  );
}

/**
 * The compiled text of a place with each change in it made, as `changedText` gives it, run back:
 * what each replacement row found stands in the place of what it wrote, where no change touched
 * that text.
 */
export function changedBack(
  marked: BoundText,
  markdown: string,
  place: BlockPlace,
  changes: readonly CompiledChange[],
): string {
  const blocks = changes.map((change) => {
    const { start, end } = replacedBlock(change);
    const text = newText(marked, change, markdown);
    return {
      start: start - place.start,
      end: end - place.start,
      text: change.was === undefined ? text : foundNow(marked, change.was, text),
    };
  });
  const kept = foundEdits(marked, place).filter(
    (found) => !blocks.some(({ start, end }) => start < found.end && found.start < end),
  );
  return edited(marked.text.slice(place.start, place.end), [...blocks, ...kept]);
}

/** What reads a stretch's compiled text as paragraphs, beside those that the item holds there. */
function readerOf(back: RunBack, layout: SectionLayout | undefined) {
  const read = (text: string, held: WrittenParagraph[]): WrittenParagraph[] =>
    // Blocks that all went take the empty paragraphs between them.
    text.trim() === '' ? [] : readBack(back, withEmptyLines(layout, text), held);
  const captioned = captionedRead(read, back.styles.caption);
  return back.model.settings.text.convertLists ? captioned : plainRead(captioned);
}

/**
 * The two reads of a stretch with each cell of a table as the item holds it, where a compile that
 * converts tables writes more or less in it.
 */
const withCells = (
  { model, styles }: RunBack,
  { was, now }: { was: WrittenParagraph[]; now: WrittenParagraph[] },
  held: readonly WrittenParagraph[],
) =>
  model.settings.text.convertLists
    ? withStyledCells(withJoinedCells(was, now, held), held, styles.marked)
    : { was, now };

/**
 * What a stretch's text read as, or the item's own paragraphs where the text went and Markdown reads
 * it as no paragraph, such as a link's definition.
 */
const orHeld = (
  read: WrittenParagraph[],
  { was, now }: { was: string; now: string },
  held: WrittenParagraph[],
): WrittenParagraph[] =>
  read.length === 0 && was.trim() !== '' && now.trim() === '' ? held : read;

/** What gives both sides of a stretch their links as the project holds them. */
async function linksRead(
  back: RunBack,
  marked: BoundText,
  { links, blocks }: Pick<ReadFile, 'links' | 'blocks'>,
): Promise<(sides: ReadSides, held: WrittenParagraph[]) => ReadSides> {
  if (links === undefined) {
    return (sides) => sides;
  }
  const elsewhere = await touchedLinks(back, marked, blocks, links);
  return (sides, held) => sidesWithLinks(sides, held, elsewhere, links);
}

/**
 * The text of a stretch now. One that was raw markup ends before the line breaks that a style can write
 * after its text, so it gets them.
 */
const formText = ({ now }: StretchText, { was }: RawSides): string =>
  was === undefined ? now : `${now}\n\n`;

/**
 * What reads the stretches of an item, as they were and as they are. It reads all of them as they
 * are before it stops on text that several styles fit, so that it names each such text.
 */
function readsOf(
  back: RunBack,
  item: BinderItem,
  layout: SectionLayout | undefined,
  committed: DocumentText,
  paragraphOf: ReadonlyMap<WrittenParagraph, number>,
  { marked, stretches }: { marked: BoundText; stretches: readonly Stretch[] },
): (texts: readonly StretchText[], raw: readonly RawSides[]) => ReadSides[] {
  const placedBy = (by: RunBack, at: number, text: string, held: WrittenParagraph[]) => {
    const asRead = readerOf(by, layout);
    const read = keptNotesRead(
      (words, own) => {
        by.fits.texts!.next();
        return asRead(words, own);
      },
      back.model,
      committed,
      paragraphOf,
    );
    const end = stretches[at]!.start === 0 ? frontNow(marked, text) : 0;
    const lines = end === 0 ? [] : frontLines(text.slice(0, end), held[0]);
    const rest = read(text.slice(end), end === 0 ? held : held.slice(frontCount(held)));
    return [...lines, ...captionsInPlace(rest, held, back.styles.caption)];
  };
  const past = asItWas(back);
  return (texts, raw) => {
    const rawRead = (side: keyof RawSides, at: number) =>
      rawReaderOf(back, texts[at]!, raw[at]![side])?.(texts[at]![side]);
    const now = withStylesPicked(back.fits, item.id, (fits) =>
      texts.map(
        (text, at) =>
          rawRead('now', at) ??
          placedBy({ ...back, fits }, at, formText(text, raw[at]!), text.held),
      ),
    );
    return texts.map((text, at) => ({
      was: rawRead('was', at) ?? orHeld(placedBy(past, at, text.was, text.held), text, text.held),
      now: now[at]!,
    }));
  };
}

/** The item's text with its stretches as they were, and with them as they are. */
async function versionsOf(
  back: RunBack,
  item: BinderItem,
  marked: BoundText,
  markdown: string,
  sides: readonly (ReadSides & { stretch: Stretch; raw: RawSides })[],
  shown: readonly WrittenParagraph[],
): Promise<{ was: DocumentText; now: DocumentText }> {
  const styles = { ...back.styles, rawItems: rawItemsBack(back, shown) };
  const countOf = (block: string) => paragraphCount({ ...back, styles }, block, shown);
  const cameOf = ({ start, end, changes }: Stretch, count: number, raw: RawSides) =>
    raw.now !== undefined
      ? rawIn(markdown, changes, count)
      : cameIn(
          marked,
          markdown,
          changes,
          count,
          countOf,
          linesAt(marked.text, end),
          (to = end, before) =>
            changedBack(marked, markdown, { start, end: Math.max(to, start) }, before),
          raw.was !== undefined,
        );
  const now = sides.map((each) => ({
    ...each.stretch,
    paragraphs: each.now,
    isRaw: each.raw.now !== undefined,
    came: cameOf(each.stretch, each.now.length, each.raw),
    fileEnd: fileEndAt(marked.text, markdown, each.stretch.end),
    linesAfter: linesAfterAt(marked.text, markdown, each.stretch),
  }));
  const was = sides.map(({ stretch, was: paragraphs, raw }, at) => {
    const isRaw = raw.was !== undefined;
    const { came, paragraphs: after } = now[at]!;
    const beside = heldBeside(marked.text, stretch, paragraphs.length, {
      count: after.length,
      came,
    });
    const fileEnd = fileEndAt(marked.text, marked.text, stretch.end);
    return { ...stretch, paragraphs, isRaw, came: beside, fileEnd };
  });
  return { was: await withParagraphs(back, item, was), now: await withParagraphs(back, item, now) };
}

/**
 * The item's text with its changes run back, on the text as it was committed. The compiled text
 * of each stretch, as it was and with the changes, runs back through the text steps and reads as
 * paragraphs. Each makes a version of the committed text. Those two merge onto the committed
 * text, so that what the changes did not touch stays as the item held it, such as a placeholder
 * or a curly quote that a step changed one way. A changed definition of a footnote changes the
 * footnote's words in the committed text first. The file's `notes` give the marker that a footnote
 * had, by its new one, for each that moved to another paragraph. With `takes` off, a paragraph or
 * a note that came from another item keeps none of its placeholders, but the words they printed.
 */
export async function textBack(
  run: RunBack,
  item: BinderItem,
  marked: BoundText,
  markdown: string,
  changes: CompiledChange[],
  file: Pick<ReadFile, 'notes' | 'blocks' | 'written' | 'links'>,
  takes = true,
): Promise<{ document: DocumentText; from: string[] }> {
  const moved = file.notes.moved;
  const { model, roles } = run;
  const sizes = await sizesOf(model.project, model.documents.promises, item.id);
  const back: RunBack = { ...run, sizes };
  const [whole] = await readItems(model, [item]);
  const shownAt = new Map(whole!.read.map(({ paragraph }, at) => [paragraph, at]));
  const shown = shownOf(whole!, roles);
  checkGoneNotes(marked, changes);
  const layout = layoutOf(model, item);
  const blocks = changes.filter((change) => !isNote(change));
  const cut = cutSpaces(shown, model.settings.text);
  const changeReads = stretchReads(model.format, marked, markdown);
  const stretches = stretchesOf(marked, item.id, shownAt, shown, blocks, cut, changeReads);
  const committed = await model.documents.promises.text(item.id);
  const written = writtenNotes(committed, model.settings.text);
  const paragraphOf = new Map(whole!.read.map(({ paragraph }, at) => [shown[at]!, paragraph]));
  const texts = stretches.map((stretch) => ({
    was: foundText(marked, stretch),
    now: changedBack(marked, markdown, stretch, stretch.changes),
  }));
  const linked = await linkedNotes(
    model,
    marked,
    item.id,
    texts.flatMap(({ was, now }) => [was, now]),
    moved,
    (marker, old) => wordsOfNote(marked, markdown, changes, marker, old),
    !takes,
  );
  const { elsewhere, writ } = await otherPlaces(back, marked, file, takes);
  const withFileLinks = await linksRead(back, marked, file);
  const definitions = stretches.map((stretch, at) => {
    const held = shown.slice(stretch.first, stretch.last);
    return { held, ...withDefinitions(marked, markdown, changes, texts[at]!, linked, held) };
  });
  const read = readsOf(back, item, layout, committed, paragraphOf, { marked, stretches });
  const raw = await rawSidesOf(back, definitions);
  const sides = read(definitions, raw).map((reads, at) => {
    const stretch = stretches[at]!;
    const { held } = definitions[at]!;
    const noted = linkedSides(reads, held, linked);
    const sided = withCells(back, withWordLinks(withFileLinks(noted, held), held, written), held);
    const own = withoutLayoutText(layout, model, held, sided);
    return {
      stretch,
      raw: raw[at]!,
      ...withPlaceholders(withCutSpaces(own, stretch, cut), held, elsewhere, writ),
    };
  });
  const base = await withNotes(model, marked, markdown, changes, committed, file.links);
  checkUnplaced(
    sides.map(({ unplaced }) => unplaced),
    elsewhere.filter(({ went, item: id }) => went && id !== item.id),
  );
  // A linked footnote that came from another item with placeholders is that item's, moved.
  const notesFrom = [...linked.values()].flatMap(({ comment, item: id }) =>
    readParagraphs(model.project, comment.text).some(holdsPlaceholders) ? [id] : [],
  );
  // Its own paragraphs at other places are no other item's.
  const from = [...new Set([...sides.flatMap((side) => side.from), ...notesFrom])].filter(
    (id) => id !== item.id,
  );
  if (stretches.length === 0) {
    return { document: base, from };
  }
  const { was, now } = await versionsOf(back, item, marked, markdown, sides, shown);
  now.comments = commentsNow(
    now.comments,
    linked,
    texts.map((text) => text.was),
    texts.map((text) => text.now),
  );
  const { document } = await mergeDocument(model.project, was, base, now, theirsWithPlaceholders);
  const isSetApart = model.format.markdown?.tablesApart === true;
  pastTable(document, committed, !isSetApart && isBeforeBreak(marked, stretches.at(-1)!.end));
  return { document, from };
}

/**
 * The item's title with a change to its heading run back, or none when the layout's text around
 * the title did not stay as it was. Words that the change did not touch keep the committed title's
 * letters, such as those of a title that the layout writes in capitals.
 *
 * @param back - What runs the compile at the last commit back.
 * @param item - The item, as git committed it.
 * @param marked - The compile at the last commit, with its marks.
 * @param markdown - The compiled file now.
 * @param change - The change to the heading, which is still there.
 */
export function titleBack(
  back: RunBack,
  item: BinderItem,
  marked: BoundText,
  markdown: string,
  change: TitleChange,
): string | undefined {
  const was = change.was!;
  const now = change.now!;
  const mark = marked.marks
    .filter(ofKind('heading'))
    .find((each) => each.part === 'title' && each.heading === item.id)!;
  const before = marked.text.slice(was.start, mark.start);
  const after = marked.text.slice(mark.end, was.end);
  const block = markdown.slice(now.start, now.end);
  if (
    block.length < before.length + after.length ||
    !block.startsWith(before) ||
    !block.endsWith(after)
  ) {
    return undefined;
  }
  const title = foundNow(marked, mark, block.slice(before.length, block.length - after.length));
  const typed = (shown: string) =>
    back.model.settings.text.richText?.escape ? unescapeMarks(shown) : shown;
  return keptWords(typed(foundText(marked, mark)), item.title ?? '', typed(title));
}

/** A change to an item's title. */
export type TitleChange = CompiledChange & { part: Extract<CompiledPart, { kind: 'title' }> };

/** Whether a change is to an item's title. */
export const isTitle = (change: CompiledChange): change is TitleChange =>
  change.part.kind === 'title';

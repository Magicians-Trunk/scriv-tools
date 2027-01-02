/** An item's text with paragraphs that were read from a compiled file in the place of its own. */
import type { BinderItem } from '../binder/binder-item.ts';
import { endsInBreak, keepBreak } from '../compare/document-merge.ts';
import type { DocumentText } from '../document/document.ts';
import { spacingOf } from './sample-spacing.ts';
import { spaceOfLines, spacingLines } from '../document/paragraph-spacing.ts';
import { EditError } from '../edit/edit-pieces.ts';
import { makeEdits } from '../edit/document-edits.ts';
import { alignLists, listRuns } from '../edit/list-runs.ts';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import { sizesOf } from '../edit/text-sizes.ts';
import type { TextSizes } from '../edit/text-sizes.ts';
import { compiledWith } from '../markdown/checking-model.ts';
import { noCodeStyle, noLanguages } from '../markdown/fence-languages.ts';
import { readItems, shownOf } from '../markdown/item-forms.ts';
import type { FormEdits, ItemsModel, ReadItem } from '../markdown/item-forms.ts';
import { isListFenceName, LIST_FENCE_LINE } from '../markdown/fence-words.ts';
import { isHeldText } from '../markdown/held-styles.ts';
import { isRawName } from '../markdown/raw-names.ts';
import { usedStyles } from '../markdown/code-styles.ts';
import { itemEdits } from '../markdown/item-edits.ts';
import type { StyleRoles } from '../markdown/style-mapping.ts';
import { PlainLooks } from '../rtf/plain-look.ts';
import type { PlainLook } from '../rtf/plain-look.ts';
import type { ScrivenerModel } from '../project/model.ts';
import type { CompileFormat } from './compile-format.ts';
import { compileFormat } from './compiled-format.ts';
import { gapsWanted, lastBreaks, weightOf, withFileGaps } from './file-gaps.ts';
import type { Gaps, PutStretch } from './file-gaps.ts';
import type { RunBack } from './item-back.ts';
import { withListLines } from './list-lines.ts';
import { withQuoteLines } from './quote-lines.ts';
import { empty, isGap, separated } from './paragraph-joins.ts';
import type { SpacedAt } from './paragraph-joins.ts';
import { layoutOf } from './recompile.ts';

/** How many empty lines the compile writes for the empty paragraphs that set a table apart. */
const LINES_AFTER_TABLE = 2;

/**
 * The look that new text takes in an item with no plain text of its own. An item whose blocks have
 * empty paragraphs between them gives it no spacing.
 */
async function newLook(
  looks: PlainLooks,
  { item, read }: ReadItem,
): Promise<PlainLook | undefined> {
  const look = await looks.of(item);
  if (look === undefined || !read.some((each) => each.style === undefined && empty(each))) {
    return look;
  }
  const { spaceBefore: _before, spaceAfter: _after, ...format } = look.format;
  return { ...look, format };
}

/**
 * Gives the model's compile format the styles of the languages that new code of an item is in, as
 * the edit gives them to the format's file.
 *
 * @throws {@link EditError} When the format cannot take one, with why and what to do.
 */
async function takeLanguages(
  { project, format }: ScrivenerModel,
  { read }: ReadItem,
  paragraphs: readonly WrittenParagraph[],
  roles: StyleRoles,
  formats: FormEdits['formats'] = [],
): Promise<void> {
  const held = new Set(read.map(({ style }) => style));
  const lacking = paragraphs.flatMap(({ style }) =>
    style === undefined ||
    held.has(style) ||
    format.styles.has(style) ||
    usedStyles([style], roles, []).length === 0
      ? []
      : [style],
  );
  if (lacking.length === 0) {
    return;
  }
  const own = formats.find(compiledWith({ format }));
  if (own === undefined) {
    const refused = await noLanguages(project, roles, lacking, compiledWith({ format }));
    throw new EditError(refused?.refusal ?? noCodeStyle(format.name, roles));
  }
  const { styles } = compileFormat(own, format.fileType);
  // Such code in a list item has its fence in the style of its first line.
  const withLine = lacking.some(isListFenceName) ? [...lacking, LIST_FENCE_LINE] : lacking;
  for (const name of withLine) {
    format.styles.set(name, styles.get(name)!);
  }
}

/**
 * A document with these paragraphs in the place of its own. Text that ends in a line break still does,
 * unless `endsItself` says that its last paragraph now writes the line break that the text ended in.
 */
async function written(
  model: ScrivenerModel,
  items: ItemsModel,
  item: BinderItem,
  read: ReadItem,
  paragraphs: WrittenParagraph[],
  roles: StyleRoles,
  endsItself: (document: DocumentText) => boolean = () => false,
): Promise<DocumentText> {
  const looks = new PlainLooks(items.project, items.documents.promises);
  const asked = [{ item: item.id, paragraphs }];
  const { edits, refused, formats } = await itemEdits(items, [read], asked, roles, looks);
  if (refused.length > 0) {
    throw new EditError(refused[0]!.reason);
  }
  await takeLanguages(model, read, paragraphs, roles, formats);
  const document = structuredClone(await items.documents.promises.text(item.id));
  const isBroken = endsInBreak(document);
  const runs = listRuns(document);
  await makeEdits(
    items.project,
    document,
    edits.map(({ edit }) => edit),
    await newLook(looks, read),
  );
  alignLists(document, runs);
  if (isBroken && endsItself(document)) {
    const last = document.paragraphs.at(-1)!;
    last.end = { ...last.end, kind: 'document' };
  } else if (isBroken) {
    // The line break stands after the paragraph that ends the text now.
    keepBreak(document);
  }
  return document;
}

/**
 * Numbers the tables of a text's paragraphs in order. Two cells are of one table where `parts` names
 * one part of the text for both, and that part gives them one table.
 */
function numberTables(shown: WrittenParagraph[], parts: readonly number[]): void {
  const tables = new Map<string, number>();
  for (const [at, paragraph] of shown.entries()) {
    const { cell } = paragraph;
    if (cell !== undefined) {
      const key = `${parts[at]} ${cell.table}`;
      const table = tables.get(key) ?? tables.size;
      tables.set(key, table);
      if (table !== cell.table) {
        shown[at] = { ...paragraph, cell: { ...cell, table } };
      }
    }
  }
}

/**
 * A stretch that only adds text, past the empty lines that end the item where these are lines of the
 * raw markup above them. Text that comes after the markup comes after each of its lines.
 */
function pastRawEnd(
  stretch: PutStretch,
  shown: readonly WrittenParagraph[],
  isRaw: (style?: string) => boolean,
): PutStretch {
  const { first, last } = stretch;
  const isAfterRaw =
    first === last && isRaw(shown[first - 1]?.style) && shown.slice(first).every(empty);
  return isAfterRaw ? { ...stretch, first: shown.length, last: shown.length } : stretch;
}

/**
 * The part of the text that each paragraph is in, once each stretch is in place of those that the item
 * held. A stretch's paragraphs count its tables from 0, so each stretch is a part of its own.
 */
function partsOf(held: readonly WrittenParagraph[], stretches: readonly PutStretch[]): number[] {
  const parts = held.map(() => 0);
  for (const [at, { first, last, paragraphs }] of [...stretches.entries()].toReversed()) {
    parts.splice(first, last - first, ...paragraphs.map(() => at + 1));
  }
  return parts;
}

/** An item's paragraphs with each stretch in place of those it held. */
const withStretches = (
  held: readonly WrittenParagraph[],
  stretches: readonly PutStretch[],
): WrittenParagraph[] =>
  stretches.reduceRight(
    (shown, { first, last, paragraphs }) => shown.toSpliced(first, last - first, ...paragraphs),
    [...held],
  );

/** Whether the last paragraph takes no space from the one that it stands for: text in a list item, or after a list. */
const isNewEnd = (now: WrittenParagraph | undefined, was: WrittenParagraph | undefined): boolean =>
  isHeldText(now?.style) ||
  (was?.list !== undefined &&
    now !== undefined &&
    [now.list, now.style, now.cell].every((own) => own === undefined));

/**
 * An item's stretches, with the line breaks that end its file. Space after a paragraph writes them for
 * text, and an empty paragraph for each writes them for raw markup. So where raw markup ends the item
 * before the change or after it, the new last paragraph gets them in its own way. So does new text in
 * a list item, or after a list, which has no space from the text before it. A new quote whose style ends
 * in a line break gets no space, which would write the quote's mark.
 *
 * @param stretches - The stretches, in order.
 * @param held - The item's paragraphs before them.
 * @param spacedAt - The empty lines that the compile writes for the space of each of those.
 * @param isRaw - Whether a style is raw markup.
 * @param suffixEnds - How many line breaks end the text that a style writes after its own.
 * @param sizes - The size of each paragraph's text.
 * @param quote - The style of quotes.
 */
function withFileEnd(
  stretches: readonly PutStretch[],
  held: readonly WrittenParagraph[],
  spacedAt: SpacedAt,
  isRaw: (style?: string) => boolean,
  suffixEnds: (style?: string) => number,
  sizes: TextSizes,
  quote: string,
): PutStretch[] {
  const [before, end] = [stretches.slice(0, -1), stretches.at(-1)];
  if (end?.fileEnd === undefined || !held.slice(end.last).every(empty)) {
    return [...stretches];
  }
  const whole = withStretches(held, stretches);
  const now = whole.findLast((each) => !empty(each));
  const at = held.findLastIndex((each) => !empty(each));
  const isNew = isNewEnd(now, held[at]) && !held.includes(now!);
  const isQuote = now?.style === quote && suffixEnds(quote) > 0 && !held.includes(now);
  if (now === undefined || !(isNew || isQuote || isRaw(now.style) || isRaw(held[at]?.style))) {
    return [...stretches];
  }
  // The space after a quote can write the quote's mark, which is no line break at the end of the file.
  const spaces = spacedAt(at).after + suffixEnds(held[at]?.style);
  // The compile ends the last line of a list itself, where no style or space does.
  const ends = isNew && held[at]?.list !== undefined ? Math.max(spaces, 1) : spaces;
  const own = Math.min(ends + held.length - 1 - at, end.fileEnd.was);
  const kept = suffixEnds(now.style) + whole.length - 1 - whole.lastIndexOf(now);
  const stood = held.indexOf(now);
  const space = stood >= 0 && stood !== at ? spacedAt(stood).after : 0;
  const lines = Math.max(end.fileEnd.now - (end.fileEnd.was - own) - kept - space, 0);
  if (isRaw(now.style)) {
    const breaks = Array.from({ length: lines }, () => ({ style: now.style!, text: [] }));
    return [...before, { ...end, paragraphs: [...end.paragraphs, ...breaks] }];
  }
  if (now.style !== undefined && end.paragraphs.length === 0) {
    // The last text went, or joined a quote above it that is raw markup then. Its line ends stay.
    return [...before, { ...end, paragraphs: held.slice(at + 1).slice(0, lines) }];
  }
  const spaced = end.paragraphs.map((each) =>
    each === now && (each.style === undefined || isNew || isQuote)
      ? { ...each, spaceAfter: isQuote ? 0 : spaceOfLines(lines, sizes(each.style, each)) }
      : each,
  );
  return [...before, { ...end, paragraphs: spaced }];
}

/**
 * An item's stretches, with the space after a list on the point that ends it now, where the last ones
 * went or changed. That space sets the list apart from what stands after the item, and it went with
 * them. Where the file has more empty lines after the item than the last compile, or fewer, so does it.
 */
function withListEnd(
  stretches: readonly PutStretch[],
  held: readonly WrittenParagraph[],
  spacedAt: SpacedAt,
  suffixEnds: (style?: string) => number,
  sizes: TextSizes,
): PutStretch[] {
  const end = stretches.at(-1);
  const lines = held.length === 0 ? 0 : spacedAt(held.length - 1).after;
  if (end?.last !== held.length || lines === 0 || !held.at(-1)!.list) {
    return [...stretches];
  }
  const now = withStretches(held, stretches).at(-1);
  const { linesAfter } = end;
  if (!now?.list || suffixEnds(now.style) > 0 || (linesAfter === undefined && now.spaceAfter)) {
    return [...stretches];
  }
  const wanted = linesAfter ? Math.max(lines + linesAfter.now - linesAfter.was, 0) : lines;
  const spaced = { ...now, spaceAfter: spaceOfLines(wanted, sizes(now.style, now)) };
  if (held.includes(now)) {
    // The items after it went, so it takes their place with the space.
    return [...stretches.slice(0, -1), { ...end, first: end.first - 1, paragraphs: [spaced] }];
  }
  return stretches.map((stretch) => ({
    ...stretch,
    paragraphs: stretch.paragraphs.map((each) => (each === now ? spaced : each)),
  }));
}

/** How many line breaks the last paragraph with text writes after it, by its space and its style. */
function linesAtEnd(
  paragraphs: readonly WrittenParagraph[],
  spacedAt: SpacedAt,
  suffixEnds: (style?: string) => number,
): number {
  const end = paragraphs.findLastIndex((each) => !empty(each));
  return end === -1 ? 0 : spacedAt(end).after + suffixEnds(paragraphs[end]!.style);
}

/** How many line breaks the empty paragraphs after the last one with text write. */
function linesPastEnd(paragraphs: readonly WrittenParagraph[], spacedAt: SpacedAt): number {
  const end = paragraphs.findLastIndex((each) => !empty(each));
  const empties = Array.from({ length: paragraphs.length - 1 - end }, (_, at) => end + 1 + at);
  return weightOf(empties, spacedAt);
}

/**
 * An item's paragraphs with each stretch in place of those it held, without the empty ones that set a
 * table apart from the next section, where the table is the item's end no more. The block that ends the
 * item now writes one line break itself, so only the empty lines past the first one of the file are
 * paragraphs. It gives the same paragraphs where the item ends as it did.
 *
 * @param put - The item's paragraphs, with those that came.
 * @param held - Those that it held before.
 * @param end - The last stretch.
 */
function withoutTableEnd(
  put: WrittenParagraph[],
  held: readonly WrittenParagraph[],
  end: PutStretch | undefined,
): WrittenParagraph[] {
  const [was, now] = [held, put].map((each) => each.findLastIndex((one) => !isGap(one)));
  const empties = held.slice(was! + 1);
  const isGone = held[was!]?.cell !== undefined && put[now!]?.cell === undefined;
  // Where the table went with no text in its place, the next section stands as far from the text above.
  const lines = end?.linesAfter?.now ?? 1;
  if (!isGone || empties.length === 0 || end?.fileEnd || lines > LINES_AFTER_TABLE) {
    return put;
  }
  return [...put.slice(0, now! + 1), ...empties.slice(0, Math.max(lines - 1, 0))];
}

/**
 * An item's paragraphs, where raw markup ended the item before and other text does now, with as many of
 * the empty ones at their end as the file has lines there. Raw markup writes none itself, and the text
 * that ends the item now can. It gives the same paragraphs where the item ends as it did.
 *
 * @param put - The item's paragraphs, with those that came.
 * @param held - Those that it held before.
 * @param end - The last stretch, with the lines that stand after it or that end the file.
 * @param isRaw - Whether a style is raw markup.
 * @param ownLines - Gives how many line breaks the text that ends the item now writes.
 */
async function withoutRawEnd(
  put: WrittenParagraph[],
  held: readonly WrittenParagraph[],
  end: PutStretch | undefined,
  isRaw: (style?: string) => boolean,
  ownLines: () => Promise<number>,
): Promise<WrittenParagraph[]> {
  const [was, now] = [held, put].map((each) => each.findLastIndex((one) => !isGap(one)));
  const last = put[now!];
  const isGone = isRaw(held[was!]?.style) && last !== undefined && !isRaw(last.style) && !last.cell;
  const inFile = end?.linesAfter ?? end?.fileEnd;
  if (!isGone || inFile === undefined) {
    return put;
  }
  const own = await ownLines();
  const empties = put.length - 1 - now!;
  const lines = held.length - 1 - was! + inFile.now - inFile.was - own;
  return own === 0 || lines >= empties ? put : put.slice(0, now! + 1 + Math.max(lines, 0));
}

/** Whether a paragraph goes on with the raw markup before it. One that came as a block of its own doesn't. */
const goesOn = ({ paragraphs, came = [] }: PutStretch, at: number): boolean =>
  paragraphs[at]!.style === paragraphs[at - 1]!.style &&
  !came.some(({ first, before = 0 }) => first === at && before > 0);

/** The paragraphs of some stretches that are each a line of raw markup after another line of it. */
const rawLinesIn = (
  stretches: readonly PutStretch[],
  isMarkup: (style?: string) => boolean,
  hasCode: boolean,
): Set<WrittenParagraph> =>
  new Set(
    stretches.flatMap((stretch) =>
      stretch.paragraphs.filter(
        (_, at) =>
          at > 0 &&
          (stretch.isRaw === true ||
            (isMarkup(stretch.paragraphs[at - 1]!.style) && (hasCode || goesOn(stretch, at)))),
      ),
    ),
  );

/** What the paragraphs of an item are fitted to the file by. */
interface FileFit {
  /** The empty lines that the file has beside the paragraphs that came. */
  gaps: Gaps;
  roles: StyleRoles;
  /** The styles of the compile format. */
  styles: CompileFormat['styles'];
  sizes: TextSizes;
  /** How many empty lines ended the item before the change. */
  endedIn: number;
  /** The empty lines that the compile writes for the space of each paragraph of a document. */
  spacedIn: (paragraphs: WrittenParagraph[], document: DocumentText) => SpacedAt;
  /** The document that some paragraphs come to. */
  made: (paragraphs: WrittenParagraph[]) => Promise<DocumentText>;
}

/**
 * An item's paragraphs with the empty lines of the file: those inside its quotes, those beside what
 * came, and those that its list styles write. `spaced` is the document that they come to.
 */
async function fittedToFile(
  shown: WrittenParagraph[],
  held: readonly WrittenParagraph[],
  { gaps, roles, styles, sizes, endedIn, spacedIn, made }: FileFit,
): Promise<{ fitted: WrittenParagraph[]; spaced: DocumentText }> {
  let fitted = shown;
  let spaced = await made(shown);
  const take = async (next: WrittenParagraph[]) => {
    if (next !== fitted) {
      fitted = next;
      spaced = await made(next);
    }
  };
  const quote = styles.get(roles.quote);
  if (lastBreaks(quote?.suffix ?? '') > 0 && !quote?.spacing) {
    await take(withQuoteLines(shown, held, roles.quote, spacedIn(shown, spaced), sizes));
  }
  const own = new Map(
    [...gaps].map(([each, lines]) => [fitted[shown.indexOf(each)] ?? each, lines]),
  );
  await take(withFileGaps(fitted, own, roles, spacedIn(fitted, spaced), styles, endedIn));
  await take(withListLines(fitted, own, roles, spacedIn(fitted, spaced), styles, sizes, endedIn));
  return { fitted, spaced };
}

/**
 * A document with each stretch's paragraphs in place of those it held. Where the compile writes no
 * empty line between two Markdown blocks for their spacing, an empty paragraph sets them apart.
 * Where it writes a paragraph on its own line, each line of a block is a paragraph of its own.
 * `documents` gives the document as an item's text.
 */
export async function withParagraphs(
  back: RunBack,
  item: BinderItem,
  stretches: PutStretch[],
  documents: ItemsModel['documents'] = back.model.documents,
): Promise<DocumentText> {
  const { model, roles } = back;
  const items: ItemsModel = {
    project: model.project,
    documents,
    isUsed: compiledWith(model),
  };
  const [read] = await readItems(items, [item]);
  const held = shownOf(read!, roles);
  const { paragraphSpacing, styles } = model.format;
  const layout = layoutOf(model, item) ?? {};
  // The spacing of a paragraph that came is the one that it takes in the document.
  const spacedIn = (paragraphs: WrittenParagraph[], document: DocumentText) => (at: number) =>
    spacingLines(model.format, layout, paragraphs[at]!.style, spacingOf(document.paragraphs[at]!));
  // The format gets a new raw markup style only with the edits.
  const isMarkup = (style = '') => styles.get(style)?.rawMarkup ?? isRawName(style);
  const suffixEnds = (style = '') => lastBreaks(styles.get(style)?.suffix ?? '');
  const heldSpace = spacedIn(held, await documents.promises.text(item.id));
  const sizes = await sizesOf(model.project, documents.promises, item.id);
  const past = withListEnd(
    stretches.map((stretch) => pastRawEnd(stretch, held, isMarkup)),
    held,
    heldSpace,
    suffixEnds,
    sizes,
  );
  const placed = paragraphSpacing
    ? withFileEnd(past, held, heldSpace, isMarkup, suffixEnds, sizes, roles.quote)
    : past;
  const gaps = gapsWanted(placed);
  const endedBy = (spacedAt: SpacedAt, paragraphs = held) =>
    linesAtEnd(paragraphs, spacedAt, suffixEnds);
  const endedWith = (spacedAt: SpacedAt) => endedBy(spacedAt) + linesPastEnd(held, spacedAt);
  const rawLines = rawLinesIn(placed, isMarkup, back.styles.mdxCode !== undefined);
  const put = withStretches(held, placed);
  numberTables(put, partsOf(held, placed));
  const shown = withoutTableEnd(put, held, placed.at(-1));
  if (!paragraphSpacing) {
    // The conversion of rich text writes an empty line after each paragraph but raw markup.
    const converts = model.settings.text.richText !== undefined;
    const apartIn = (paragraphs: WrittenParagraph[]) => (at: number) => ({
      before: 0,
      after: converts && !isMarkup(paragraphs[at]!.style) ? 1 : 0,
    });
    const fitted = withFileGaps(
      shown,
      gaps,
      roles,
      apartIn(shown),
      styles,
      endedWith(apartIn(held)),
    );
    const beside = converts ? new Map() : gaps;
    const whole = separated(model, fitted, roles, apartIn(fitted), held, beside, rawLines);
    return await written(model, items, item, read!, whole, roles);
  }
  const hasMore = placed.some(({ linesAfter }) => linesAfter && linesAfter.now > linesAfter.was);
  const made = (paragraphs: WrittenParagraph[]) =>
    written(model, items, item, read!, paragraphs, roles, (document) => {
      const isMore = endedBy(spacedIn(paragraphs, document), paragraphs) > endedBy(heldSpace);
      return shown !== put || (!hasMore && isMore && !held.includes(paragraphs.at(-1)!));
    });
  const ended = await withoutRawEnd(shown, held, placed.at(-1), isMarkup, async () =>
    linesAtEnd(shown, spacedIn(shown, await made(shown)), suffixEnds),
  );
  const { fitted, spaced } = await fittedToFile(ended, held, {
    gaps,
    roles,
    styles,
    sizes,
    endedIn: endedWith(heldSpace),
    spacedIn,
    made,
  });
  const spacedAt = spacedIn(fitted, spaced);
  const whole = separated(model, fitted, roles, spacedAt, held, new Map(), rawLines);
  return whole.length === fitted.length ? spaced : await made(whole);
}

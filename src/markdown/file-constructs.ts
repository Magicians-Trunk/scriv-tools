/**
 * The constructs of a file's top-level blocks: which keep their place in a project, and which come in
 * as raw markup, since a project can't hold all that they mean.
 */
import { rawLinesIn } from './raw-lines.ts';
import type { RootContent } from 'mdast';
import { meantStyle } from './block-style.ts';
import { paragraphLook } from '../edit/edit-pieces.ts';
import { blockConstructs, found, plainListConstructs } from './classify-constructs.ts';
import { styleByRules } from './prefix-styles.ts';
import type { LineStyle } from './prefix-styles.ts';
import { writesOnce, styleRuns } from './style-runs.ts';
import type { StyleRuns } from './style-runs.ts';
import type { ClassifyReading, FileReading, FoundConstruct } from './classify-constructs.ts';
import { joinedRun, partsRunsAtLines } from './character-runs.ts';
import { joinsRun, lineNumber, losesMeaning, whyApart } from './construct-notes.ts';
import { lineOf } from './inline-constructs.ts';
import { hasOwnPlace } from './block-places.ts';
import { doublesHashes } from './doubled-hashes.ts';
import { endStyle, startStyle } from './found-styles.ts';
import { notesIn } from './notes-in.ts';
import type { Notes } from './markdown-tree.ts';
import {
  firstLoss,
  isAlert,
  isListBeside,
  joinsBefore,
  keptNotes,
  meaningLoss,
  notesReferredTo,
} from './meaning-kept.ts';
import { heldLoss } from './held-losses.ts';
import { lostWords } from './lost-words.ts';
import { goesOn, heldPlace } from './split-lists.ts';
import { hasItemParagraphs } from './list-losses.ts';
import type { MeaningReading } from './meaning-kept.ts';
import { cutsAlert, lostMarks, namesLostMarks } from './lost-quote-marks.ts';
import { firstOf, noPlaceReason } from './raw-reasons.ts';
import type { RawReason } from './raw-reasons.ts';
import { withoutLook } from './style-looks.ts';
import { marksOfList } from './style-lists.ts';
import { spanOf, styledRuns, typedPlaces } from './typed-places.ts';
import { holdsLineMarkup } from './soft-wraps.ts';
import type { StyleRoles } from './style-mapping.ts';
import { COMPILE_LABEL } from './written-marks.ts';

/**
 * Whether a block's own text takes a style by a rule, or by the text that a style writes. A quote or
 * a heading in the style that its Markdown means takes none.
 */
function isGivenStyle(
  { construct: { style } }: FoundConstruct,
  node: RootContent,
  roles: StyleRoles,
): boolean {
  const heading =
    node.type === 'heading' ? meantStyle({ kind: 'heading', depth: node.depth }, roles) : undefined;
  return (
    style.by === 'rules' ||
    (style.by === 'format' && style.style !== roles.quote && style.style !== heading)
  );
}

/**
 * What a project can't hold of a block, in the styles that its text gives it, if anything. The bold or
 * italics of such a style are no loss, where each paragraph has the same.
 */
function lossInStyle(
  node: RootContent,
  placed: readonly FoundConstruct[],
  meaning: MeaningReading,
  isText: boolean,
): RawReason | undefined {
  if (isText && node.type === 'list') {
    return firstLoss(
      node.children.flatMap(({ children }) => children),
      meaning,
    );
  }
  const markers = new Set(
    placed.flatMap(({ construct: { kind, marker } }) =>
      kind === 'paragraph' || kind === 'heading' ? [marker] : [],
    ),
  );
  const [marker] = markers;
  return marker === undefined || markers.size > 1
    ? meaningLoss(node, meaning)
    : meaningLoss(withoutLook(node, marker), { ...meaning, looksMarked: new Set() });
}

/** Whether a list item of more than one paragraph has one in a style that its text gives it. */
const partsItem = (node: RootContent, words: readonly FoundConstruct[]): boolean =>
  node.type === 'list' &&
  hasItemParagraphs(node) &&
  words.some(({ construct }) => construct.style.by !== 'markdown');

/** Whether a construct is a paragraph, which can take a paragraph style. */
const isWords = ({ construct: { kind } }: FoundConstruct) =>
  kind === 'paragraph' || kind === 'heading';

/**
 * Whether the marks that Markdown reads a block by are text that a style writes: the marks of a
 * list, or those of a quote that goes on in the run of the paragraph before it. A prefix rule is a
 * person's choice, so where rules give each item its style, the marks are the rules' text.
 */
function isStylesText(
  read: FileReading,
  node: RootContent,
  placed: readonly FoundConstruct[],
): boolean {
  const words = placed.filter(isWords);
  if (node.type !== 'list') {
    return words[0]?.construct.continues === true;
  }
  if (words.some(({ construct }) => construct.style.by === 'rules')) {
    return words.every(({ construct }) => construct.textFrom !== undefined);
  }
  const marks = marksOfList(read, node, words);
  if (marks !== 'either') {
    return marks === 'style';
  }
  const place = {
    start: read.from + node.position!.start.offset!,
    end: read.from + node.position!.end.offset!,
  };
  const style = endStyle(words[0])!;
  read.lists.set(place.start, { place, style });
  return read.answerAt({ kind: 'list', start: place.start, style }) === 'style';
}

/** The constructs of a file's blocks, and the blocks that come in raw. */
interface FoundBlocks {
  constructs: FoundConstruct[];
  raw: RootContent[];
  /** The lists whose marks are Markdown's own. */
  lists: RootContent[];
}

/** Whether the text of a block in no style of its own has a line that a reader takes by itself. */
const holdsLines = ({ body, from, textAt, reading: { writing } }: FileReading, node: RootContent) =>
  holdsLineMarkup({ body, from, textAt, constructAt: () => undefined, writing }, node);

/** A block as raw markup, in the format's own style where that style can hold its lines. */
function rawLineOf(
  { body, reading: { rawStyle, writing } }: FileReading,
  node: RootContent,
): LineStyle {
  const { start, end } = spanOf(node);
  const isHeld =
    rawStyle !== undefined && rawLinesIn(body.slice(start, end), rawStyle, writing) !== undefined;
  return { style: { by: 'raw', ...(isHeld && { style: rawStyle }) } };
}

/** Where the own text of a construct starts in the body, where a style writes text before it. */
const ownStart = (first: FoundConstruct | undefined, from: number): number | undefined =>
  first?.construct.textFrom === undefined ? undefined : first.construct.textFrom - from;

/** The style that the first construct of a block gives it, if any. */
const styleOf = (first: FoundConstruct | undefined): string | undefined =>
  first && 'style' in first.construct.style ? first.construct.style.style : undefined;

/** What says if a project holds the meaning of blocks, with the text of `placed` in their styles. */
const meaningIn = (
  { body, from, isMdx, reading: { roles, escapes, looksMarked, writing, model } }: FileReading,
  notes: ReadonlySet<string>,
  placed: readonly FoundConstruct[] = [],
): MeaningReading => ({
  body,
  isMdx,
  roles,
  given: paragraphLook(model.project, styleOf(placed[0])),
  scripts: writing.scripts,
  escapes,
  escapesEmphasis: writing.escapesEmphasis,
  looksMarked,
  markdown: model.format.markdown,
  writesStruck: model.format.writesStruck === true && !model.settings.text.deleteStruckThrough,
  notes,
  typed: typedPlaces(
    placed.map(({ construct }) => construct),
    writing,
    'all',
    from,
  ),
  runs: styledRuns(
    placed.map(({ construct }) => construct),
    from,
  ),
  ownFrom: ownStart(placed[0], from),
  quotesByLine: writing.ownLines(roles.quote),
});

/** Says of each paragraph with a line that starts its style again that the two join. */
function namesJoinedRuns(read: FileReading, words: readonly FoundConstruct[]): void {
  for (const each of words) {
    const line = each.construct.more?.find(({ again }) => again !== undefined);
    if (line !== undefined) {
      each.otherwise = joinsRun(read, lineNumber(read, line.again!), line.style!);
    }
  }
}

/** Whether a list would become one with the raw list before it, or with the list after it, as the file has them. */
function joinsList(
  { body, reading }: FileReading,
  nodes: readonly RootContent[],
  at: number,
  raw: readonly RootContent[],
): boolean {
  const before = nodes[at - 1];
  return [raw.at(-1) === before ? before : undefined, nodes[at + 1]].some((beside) =>
    isListBeside(nodes[at]!, beside, body, reading.model.format.markdown),
  );
}

/** Whether a block that loses meaning keeps the style that its text gives it, with each footnote that it refers to. */
const staysInStyle = (
  first: FoundConstruct | undefined,
  node: RootContent,
  roles: StyleRoles,
  kept: ReadonlySet<string>,
): first is FoundConstruct =>
  first !== undefined &&
  isGivenStyle(first, node, roles) &&
  node.type !== 'code' &&
  notesReferredTo([node]).every((note) => kept.has(note));

/** What a list that comes in raw loses in the words of its items, if anything. */
function lostIn(
  read: FileReading,
  node: RootContent,
  kept: ReadonlySet<string>,
  notes: Notes,
): Pick<FoundConstruct, 'lost'> {
  const isWhole = node.type === 'list' && heldPlace(node) === undefined;
  const lost = isWhole ? lostWords(node, meaningIn(read, kept), notes) : [];
  return lost.length === 0 ? {} : { lost: new Map(lost) };
}

/** The construct of a block that has no place in a project: in the style that a rule gives it, or raw. */
function unplacedConstruct(
  read: FileReading,
  node: RootContent,
  kept: ReadonlySet<string>,
  notes: Notes,
): FoundConstruct {
  const byRules = styleByRules(read.reading, lineOf(read, node));
  const { construct, ...own } = found(read, node, byRules ?? rawLineOf(read, node));
  const isItem = node.type === 'list' && heldPlace(node) !== undefined;
  const placed = { ...construct, ...(isItem ? { isItem: true as const } : {}) };
  if (byRules !== undefined) {
    return { ...own, construct: placed };
  }
  const why = heldLoss(read.body, read.reading, node) ?? noPlaceReason(node);
  return { ...own, ...lostIn(read, node, kept, notes), construct: { ...placed, why } };
}

/** The constructs of each top-level block, where the project keeps the footnotes in `kept`. */
function blocksWith(
  read: FileReading,
  nodes: readonly RootContent[],
  kept: ReadonlySet<string>,
  { runs, unplaced }: { runs: StyleRuns; unplaced: ReadonlySet<RootContent> },
): FoundBlocks {
  const { roles } = read.reading;
  const notes = notesIn([...nodes]);
  const rawLine = (node: RootContent) => rawLineOf(read, node);
  const { constructs, raw, lists }: FoundBlocks = { constructs: [], raw: [], lists: [] };
  /** The list before, where it has a place, which the next one may join. */
  let before: RootContent | undefined;
  for (const [at, node] of nodes.entries()) {
    // A block that a list item holds ends no list.
    const isHeld = heldPlace(node) !== undefined;
    if (unplaced.has(node)) {
      constructs.push(unplacedConstruct(read, node, kept, notes));
      raw.push(node);
      before = isHeld ? before : undefined;
      continue;
    }
    const styled = blockConstructs(read, node, runs);
    // Text that a style writes at the start of a line is no list's mark, and no quote's of its own.
    const isText = isStylesText(read, node, styled);
    const isList = node.type === 'list' && !isText;
    const placed = isList ? plainListConstructs(read, node) : styled;
    if (isList) {
      lists.push(node);
    }
    // An empty paragraph keeps any other two blocks apart, as `withPartedRuns` has it.
    const joins =
      isList && !goesOn(node) && (joinsBefore(node, before) || joinsList(read, nodes, at, raw));
    const words = placed.filter(isWords);
    const again = secondStart(read.reading, words);
    namesJoinedRuns(read, words);
    const [first, ...others] = placed;
    const marks = lostMarks(read, node, words);
    const isCut = cutsAlert(read, node, marks);
    const isBeside = joinedRun(placed) !== undefined;
    const isParted = isCut || isBeside || partsRunsAtLines(read, placed);
    const loss = lossInStyle(node, placed, meaningIn(read, kept, placed), isText);
    const losesAlert = isAlert(node, read.body) && loss !== undefined;
    const isLines = !(first && isGivenStyle(first, node, roles)) && holdsLines(read, node);
    const why =
      firstOf(
        [joins, 'listBeside'],
        [isLines, 'lineMarkup'],
        [isCut, 'alertMarks'],
        [isBeside, 'runsBeside'],
        [isParted, 'styleLines'],
        [doublesHashes(read.reading, node, endStyle(first)), 'hashes'],
        [again !== undefined, 'startsAgain'],
        [partsItem(node, words), 'itemStyle'],
      ) ?? loss;
    if (why === undefined) {
      constructs.push(...placed);
      namesLostMarks(read, marks);
      if (!isHeld) {
        before = isList ? node : undefined;
      }
    } else if (
      !isParted &&
      !losesAlert &&
      again === undefined &&
      staysInStyle(first, node, roles, kept)
    ) {
      constructs.push({ ...first, otherwise: losesMeaning(read, node) }, ...others);
      before = node;
    } else {
      const { construct, ...own } = found(read, node, rawLine(node));
      const apart = joins || again !== undefined ? { apart: true } : {};
      constructs.push({
        ...own,
        ...whyApart(read, placed, again),
        ...(isList && why === loss ? lostIn(read, node, kept, notes) : {}),
        construct: { ...construct, ...apart, why },
      });
      raw.push(node);
      before = isHeld ? before : undefined;
    }
  }
  return { constructs, raw, lists };
}

/**
 * The constructs of each top-level block. One with no place comes in by a rule, or raw. So does one
 * that has a place, but that means more than a project holds, and a list that the project would join
 * to the list before it or after it. Where a rule or the format gives such a block its style, it keeps
 * its place, and a note says that it loses meaning. Each raw block says why it is raw.
 *
 * A footnote comes in raw with the block that refers to it, and that block with a footnote whose text
 * comes in raw. Each other block that refers to it then
 * comes in raw too. Where such a footnote has a label that the compile can write, each footnote comes
 * in raw, so that no two get one label.
 *
 * @param read - The file's Markdown, and what the classification reads.
 * @param nodes - The top-level blocks.
 * @returns Each construct in reading order, with the prefix rules that match its line.
 */
export function constructsOf(read: FileReading, nodes: readonly RootContent[]): FoundConstruct[] {
  const { escapes, writing } = read.reading;
  const reading = { body: read.body, escapes, escapesEmphasis: writing.escapesEmphasis };
  const kept = keptNotes(nodes, reading, read.sectionAt);
  const notes = notesIn([...nodes]);
  const unplaced = new Set(
    nodes.filter(
      (node) =>
        heldLoss(read.body, read.reading, node) !== undefined || !hasOwnPlace(read, node, notes),
    ),
  );
  // The blocks that no run holds: those with no place, and then each one that comes in raw.
  const apart = new Set(unplaced);
  const lostWith = (raw: readonly RootContent[]) => {
    const defined = raw.flatMap((node) =>
      node.type === 'footnoteDefinition' ? [node.identifier] : [],
    );
    const referred = [...notesReferredTo(raw), ...defined];
    const isTaken = referred.some((note) => !kept.has(note) && COMPILE_LABEL.test(note));
    return isTaken ? [...kept] : referred.filter((note) => kept.has(note));
  };
  for (;;) {
    const runs = styleRuns(read, nodes, apart);
    const blocks = blocksWith(read, nodes, kept, { runs, unplaced });
    const lost = lostWith(blocks.raw);
    const alone = [...blocks.raw, ...blocks.lists];
    const cut = runs.size > 0 ? alone.filter((node) => !apart.has(node)) : [];
    if (lost.length === 0 && cut.length === 0) {
      return blocks.constructs;
    }
    lost.forEach((note) => kept.delete(note));
    cut.forEach((node) => apart.add(node));
  }
}

/** Whether a paragraph starts a style again right after a run of it, so that the compile makes one of the two. */
const startsAgain = (
  { openings }: ClassifyReading,
  style: string,
  { construct: { continues } }: FoundConstruct,
): boolean =>
  !continues && openings.some((opening) => opening.style === style && writesOnce(opening));

/**
 * The first paragraph of a block that starts a style again right after a run of it in the block. The
 * compile would write the text of the style once for the two.
 */
const secondStart = (
  reading: ClassifyReading,
  words: readonly FoundConstruct[],
): FoundConstruct | undefined =>
  words.find((each, at) => {
    const style = startStyle(each);
    return (
      style !== undefined && style === endStyle(words[at - 1]) && startsAgain(reading, style, each)
    );
  });

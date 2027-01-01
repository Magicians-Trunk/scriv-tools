/**
 * The section types that a section of compiled Markdown fits, by the format's layouts run in
 * reverse. Each layout writes a section through the compile's own `assembleSection`, with pieces
 * in place of the parts: its fixed text must stand as written, and the placeholders, the title and
 * the item's parts may hold anything. A section with no title or no parts is written another way,
 * so each layout has a form for each way. Each fixed text that shows something, and the hashes,
 * count as one mark. A section fits every section type whose layout can write it, whatever the
 * marks: where more than one fits, they compile to the same text, and the Source rules choose. A
 * layout that writes no marks fits every section.
 */
import { backLinkEnds } from '../compile/back-links.ts';
import type { BackLink } from '../compile/back-links.ts';
import { AS_IS_LAYOUT } from '../compile/compile-settings.ts';
import type { CompileSettings } from '../compile/compile-settings.ts';
import type { CompileFormat } from '../compile/compile-format.ts';
import { assembleSection } from '../compile/section-assembly.ts';
import type { SectionForm } from '../compile/section-assembly.ts';
import { formatLayout } from '../compile/section-layout.ts';
import { lateSuffixParts } from '../compile/layout-lines.ts';
import { sectionTypesInUse } from '../steps/scrivener-steps.ts';
import type { SectionLayout } from '../compile/section-layout.ts';
import { compileInput } from '../project/model.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { withOwnBlocks } from '../compile/own-blocks.ts';
import type { RunBack } from './classify-steps.ts';
import { fixed, HASHES, labelledSuffix, ownTextPieces } from './layout-pieces.ts';
import type { LayoutPart, OwnPiece, Piece } from './layout-pieces.ts';
import { layoutRow, lateSuffixes, ownParts } from './layout-rows.ts';
import type { LateSuffixes, LayoutRow } from './layout-rows.ts';
import { stepsOf } from './text-parts.ts';
import type { Steps, TextPart } from './text-parts.ts';
import { layoutDefinitions } from './layout-definitions.ts';

/** The name of the item's title, on its line. */
export const TITLE = 'title';

/** The name of the item's title where a `<$title>` placeholder writes it, as it stands. */
export const PLACED_TITLE = 'placed';

/** The item's parts: any text. */
const ITEM_PARTS: Piece = { part: { kind: 'parts' }, mark: false, parts: true };

/** What the compile writes to lead back to each item. */
type BackLinks = CompileSettings['backLinks'];

/** The link back to an item as pieces, which hold any place and any ID. */
function backLinkPieces(backLinks: BackLinks): BackLink<Piece[]> | undefined {
  if (!backLinks) {
    return undefined;
  }
  const { open, close, end } = backLinkEnds(backLinks);
  const ways: TextPart[] = [
    { kind: 'text', text: open },
    { kind: 'line' },
    { kind: 'text', text: close },
  ];
  return { text: ways.map((part) => ({ part, mark: true })), end };
}

/** One way that a layout writes a section, as parts of its compiled text, run back. */
export interface LayoutForm {
  /** What it writes before the item's parts, or all of it where it writes none of them. */
  before: LayoutRow;
  /** What it writes after the item's parts. None where it writes none of them. */
  after?: Steps;
  /** Whether it writes nothing at all. */
  isEmpty: boolean;
  /** Whether it writes nothing of the item: the layout's own text alone. */
  bare: boolean;
  /** Whether it writes the item's title: on a title line, or by a `<$title>` placeholder. */
  titled: boolean;
  /** The section's opening, up to its first mark. None without one. */
  opening?: Steps;
  /** Whether it writes marks of bold or italics before the item's title, on the title's line. */
  marksTitle: boolean;
  /** Whether the opening's first mark is a heading's hashes, which an item's text writes too. */
  headed?: boolean;
}

/** A section type, and the layout of the format that its sections take, if any. */
export interface UsedLayout {
  /** The section type's ID. */
  sectionType: string;
  /** The layout's ID, `AS-IS` for Scrivener's As-Is, or none for no layout. */
  assigned?: string;
  /** The format's layout. None for As-Is, no layout, or a layout whose step did not run. */
  layout?: SectionLayout;
}

/** What a section type's layout writes in its section's compiled text, run back. */
export interface LayoutPattern {
  /** The section type's ID. */
  sectionType: string;
  /** Its layout's ID, `AS-IS` for Scrivener's As-Is, or none for no layout. */
  layout?: string;
  /** Each way that the layout writes a section. */
  forms: LayoutForm[];
  /** Its suffix, where that waits for the item's subdocuments and writes text. */
  late?: readonly TextPart[];
  /** The definitions of the pictures that its prefix and suffix hold. */
  definitions: RegExp[];
  /** The most line breaks that one way writes around the item's parts, with a late suffix. */
  lines: number;
  /** The late suffixes that can end any section. */
  ended: LateSuffixes;
}

/** The pieces with a name on the first that a `<$title>` placeholder writes, to read the title by. */
function withPlacedTitle(pieces: Piece[]): Piece[] {
  const first = pieces.findIndex(({ placed }) => placed);
  return pieces.map((piece, at) =>
    at === first ? { ...piece, part: { kind: 'line', name: PLACED_TITLE } } : piece,
  );
}

/** A title's hashes: from the item's level, or a fixed number. None for no heading. */
function hashesOf(hashCount: number | undefined): SectionForm<Piece[]>['hashes'] {
  if (hashCount === undefined) {
    return {
      opening: [{ part: { kind: 'some', of: 'hashes', name: HASHES }, mark: true, hashes: true }],
      again: [{ part: { kind: 'again' }, mark: true }],
    };
  }
  const part: TextPart = { kind: 'text', text: '#'.repeat(hashCount) };
  return hashCount > 0
    ? { opening: [{ part, mark: true, hashes: true }], again: [{ part, mark: true }] }
    : undefined;
}

/** Whether a layout writes any of an item's parts: its text, synopsis, notes or metadata. */
const writesParts = (layout: SectionLayout) =>
  layout.includeText || layout.includeSynopsis || layout.includeNotes || layout.includeMetadata;

/**
 * Each way that a layout writes a section, as pieces. A section has a title line where the layout
 * includes titles or decorates them, though an item with no title has none. It has parts or none,
 * and none where the layout includes no part of an item.
 */
function piecesOf(
  layout: SectionLayout,
  format: CompileFormat,
  backLink: BackLink<Piece[]> | undefined,
): Piece[][] {
  const { titles } = layout;
  const decorated = titles.prefix.length > 0 || titles.suffix.length > 0;
  // A layout that decorates titles but does not include them writes the decoration alone.
  const title: Piece[] = layout.includeTitles
    ? [{ part: { kind: 'line', name: TITLE }, mark: false, title: true }]
    : [];
  const titled = layout.includeTitles || decorated;
  const isLabelled = !format.usePandocSyntax && !titles.runIn && titles.hashCount !== 0;
  // An item with no title writes the decoration alone, with none of the title's own styles.
  const untitled = decorated ? (layout.styles.title ? [[]] : []) : [undefined];
  const titleForms = titled ? [title, ...untitled] : [undefined];
  const partsForms = [...(writesParts(layout) ? [[ITEM_PARTS]] : []), undefined];
  return titleForms.flatMap((written) =>
    partsForms.map((parts) => {
      const { written: pieces } = assembleSection<Piece[]>(layout, format, {
        layoutText: ownTextPieces,
        titlePart: (text, part) =>
          part === 'suffix' && isLabelled
            ? labelledSuffix(text, !titles.suffixInsideHashes)
            : fixed(text),
        spacing: (text) => text,
        title: written,
        hasTitle: written !== undefined && written.length > 0,
        hashes: hashesOf(titles.hashCount),
        backLink,
        parts,
      });
      return withPlacedTitle(
        pieces.flatMap((piece) => (typeof piece === 'string' ? fixed(piece) : piece)),
      );
    }),
  );
}

/** How many line breaks the fixed text of a part holds. */
function breaksOf(part: LayoutPart): number {
  if (part.kind === 'text') {
    return part.text.split('\n').length - 1;
  }
  return part.kind === 'either' ? Math.max(...part.ways.map(breaksIn)) : 0;
}

/** How many line breaks the fixed text of some parts holds. */
const breaksIn = (parts: readonly LayoutPart[]): number =>
  parts.reduce((sum, part) => sum + breaksOf(part), 0);

/**
 * A section's opening, up to its first mark, and whether that mark is a heading's hashes. None
 * without a mark before its parts.
 */
function openingOf(pieces: readonly Piece[]): Pick<LayoutForm, 'opening' | 'headed'> {
  const first = pieces.findIndex(({ mark, parts }) => mark || parts);
  if (first === -1 || pieces[first]!.parts) {
    return {};
  }
  return {
    opening: stepsOf(ownParts(pieces.slice(0, first + 1))),
    ...(pieces[first]!.hashes ? { headed: true } : {}),
  };
}

/** One way that a layout writes a section, from its pieces. */
function formOf(pieces: readonly Piece[]): LayoutForm {
  const at = pieces.findIndex(({ parts }) => parts);
  return {
    before: layoutRow(at < 0 ? pieces : pieces.slice(0, at)),
    ...(at < 0 ? {} : { after: stepsOf(ownParts(pieces.slice(at + 1))) }),
    isEmpty: pieces.length === 0,
    bare: pieces.every(({ title, placed, parts, hashes }) => !(title || placed || parts || hashes)),
    marksTitle: pieces.some(
      ({ title }, place) => title === true && pieces[place - 1]?.text?.includes('*') === true,
    ),
    titled: pieces.some(({ title, placed }) => title === true || placed === true),
    ...openingOf(pieces),
  };
}

/**
 * The layout that each section type's sections take, in the project's order, as the compile
 * assigns it. A section type whose layout step did not run takes none. A section type that no
 * compiled item takes, whose layout the format lacks, is left out: the compile never looks for it.
 *
 * @param model - The model, whose format gives the layouts and whose project assigns them.
 * @param layoutsOff - The section types whose layout step did not run.
 * @returns Each section type with its layout.
 * @throws {UnsupportedError} Where a compiled item takes a section type whose layout is one that
 *   the format lacks, which the compile refuses too.
 */
export async function usedLayouts(
  model: ScrivenerModel,
  layoutsOff: RunBack['layoutsOff'],
): Promise<UsedLayout[]> {
  const { project, assignment } = model;
  const taken = new Set(await sectionTypesInUse(model));
  // The assigned layouts, with the Markdown that their prefixes and suffixes write.
  const { format } = await withOwnBlocks(compileInput(model), assignment.layouts.values());
  return project.sectionTypes.definitions.flatMap(({ id }): UsedLayout[] => {
    const off = layoutsOff.has(id);
    const assigned = off ? undefined : assignment.layouts.get(id);
    if (assigned === undefined || assigned === AS_IS_LAYOUT) {
      return [{ sectionType: id, ...(assigned === undefined ? {} : { assigned }) }];
    }
    if (!taken.has(id) && !format.layouts.has(assigned)) {
      return [];
    }
    const layout = formatLayout(format.layouts, assigned);
    return [{ sectionType: id, assigned, layout }];
  });
}

/** A suffix that waits for subdocuments, after its leading line breaks, as pieces. */
function lateText(layout: SectionLayout): OwnPiece[] {
  const { rest, marks } = lateSuffixParts(layout.suffixLines, layout.suffixMarks);
  return ownTextPieces(rest, marks);
}

/** A layout's suffix after an item's subdocuments. None where it writes none there. */
function lateParts(layout: SectionLayout | undefined): TextPart[] | undefined {
  const parts = layout?.suffixAfterSubdocuments ? lateText(layout).map(({ part }) => part) : [];
  return parts.length === 0 ? undefined : parts;
}

/**
 * What each section type's layout writes in its section's text. A section can end with the
 * suffixes that wait for subdocuments, and with line breaks.
 *
 * @param used - Each section type with its layout, as `usedLayouts` gives them.
 * @param format - The format, which closes headings with hashes and styles the title suffix.
 * @param backLinks - What the compile writes to lead back to each item, if anything.
 * @returns What each section type's layout writes, in the project's order.
 */
export function layoutPatterns(
  used: readonly UsedLayout[],
  format: CompileFormat,
  backLinks?: BackLinks,
): LayoutPattern[] {
  const late = used
    .map(({ layout }) => lateParts(layout))
    .filter((parts): parts is TextPart[] => parts !== undefined);
  const ended = lateSuffixes(late);
  const lateBreaks = late.map(breaksIn).reduce((sum, count) => sum + count, 0);
  return used.map((each) => patternOf(each, format, ended, lateBreaks, backLinkPieces(backLinks)));
}

/** What the layout of one section type writes. `ended` and `lateBreaks` are of the suffixes that wait. */
function patternOf(
  { sectionType, assigned, layout }: UsedLayout,
  format: CompileFormat,
  ended: LayoutPattern['ended'],
  lateBreaks: number,
  backLink: BackLink<Piece[]> | undefined,
): LayoutPattern {
  const forms =
    layout === undefined
      ? [[...(backLink ? [...backLink.text, ...fixed(backLink.end)] : []), ITEM_PARTS]]
      : piecesOf(layout, format, backLink);
  const own = lateParts(layout);
  return {
    sectionType,
    ...(assigned === undefined ? {} : { layout: assigned }),
    ...(own === undefined ? {} : { late: own }),
    definitions: layout === undefined ? [] : layoutDefinitions(layout, format),
    lines:
      Math.max(...forms.map((pieces) => breaksIn(pieces.map(({ part }) => part)))) + lateBreaks,
    ended,
    forms: forms.map(formOf),
  };
}

/**
 * What a compile format sets that a compile to Markdown goes on without, found once as the compile
 * reads the format. Each part of the format holds its own, and the compile warns of one only where it
 * uses that part.
 */
import type { DocumentText } from '../document/document.ts';
import { hasLines, linesOf } from '../document/paragraph-spacing.ts';
import { headingTagOf } from '../rtf/markup.ts';
import type { MarkupNode } from '../rtf/markup.ts';
import { CHARACTER, PARAGRAPH } from './compile-format.ts';
import { sampleLook } from './sample-look.ts';
import { sampleSpacing, spacingOf } from './sample-spacing.ts';
import type { GivenLook } from '../document/direct-look.ts';
import { layoutLines } from './layout-lines.ts';
import { LAYOUT_PARTS, PART_NAMES } from './layout-styles.ts';
import type { LayoutPart } from './layout-styles.ts';
import type { LeftOutId } from './register/left-out-id.ts';
import type { Scrformat } from './scrformat.ts';
import type { FormatStyleModel, SectionLayoutModel } from './scrformat-layouts.ts';

/** What the findings of a layout read of the format around it. */
type LayoutFormat = Pick<Scrformat, 'styles' | 'formattingOptions' | 'transformations'>;

/** A setting of a part of a format that the compile goes on without. */
export interface PartLeftOut {
  /** The setting. */
  setting: LeftOutId;
  /** Only Convert rich text to MultiMarkdown writes it, so with that off nothing is missing. */
  converting?: true;
  /** The part of a layout that sets it, such as `the synopsis`. */
  part?: string;
}

/**
 * Every node of a document, those in links and notes too.
 *
 * @yields Each node, before what it holds.
 */
export function* nodesOf(nodes: readonly MarkupNode[]): Generator<MarkupNode> {
  for (const node of nodes) {
    yield node;
    if ('content' in node) {
      yield* nodesOf(node.content);
    }
  }
}

/** Every node of a document's paragraphs. */
const documentNodes = (document: DocumentText): MarkupNode[] =>
  document.paragraphs.flatMap(({ content }) => [...nodesOf(content)]);

/** The HTML header level that a document sets, if it sets one. */
export const headerLevel = (document: DocumentText): number | undefined =>
  documentNodes(document)
    .map((node) => headingTagOf(node)?.level)
    .find((level) => level !== undefined);

/** Whether a paragraph has space around it that comes to an empty line. */
const isSpacedParagraph = (paragraph: DocumentText['paragraphs'][number]): boolean =>
  hasLines(spacingOf(paragraph));

/** Whether a document's first paragraph has space around it that comes to an empty line. */
const hasSpacing = ({ paragraphs }: DocumentText): boolean =>
  paragraphs.slice(0, 1).some(isSpacedParagraph);

/** Whether a format turns paragraph spacing into empty lines. */
const isConverting = ({ transformations }: LayoutFormat): boolean =>
  transformations?.plainTextConversion?.state === 'On';

/** Whether the title of a layout is on a line of its own, before any section prefix after it. */
const hasTitleLine = ({ include = {}, titles }: SectionLayoutModel): boolean =>
  include.titles === true && titles?.runInHead !== true;

/**
 * Whether a section prefix or suffix is one paragraph that runs into the text beside it: a prefix into
 * the title, which takes its spacing, and a suffix into the text, whose spacing it takes.
 */
function runsIn(side: Side, layout: SectionLayoutModel): boolean {
  return (
    layoutLines(layout[side]!.document).length === 1 &&
    (side === 'prefix'
      ? hasTitleLine(layout) && layout.prefix?.afterTitle !== true
      : layout.suffix?.afterSubdocs !== true)
  );
}

/** Whether a paragraph of a section prefix or suffix, or a style on its text, has such space. */
function isSpaced(side: SectionLayoutModel['prefix'], { styles = [] }: LayoutFormat): boolean {
  const document = side?.document;
  return (
    document !== undefined &&
    (document.paragraphs.some(isSpacedParagraph) ||
      styles.some(
        ({ id, format }) => document.styleIds.includes(id) && format && hasSpacing(format),
      ))
  );
}

/**
 * The bold and italics that a style of the format gives its text. A style that is only for
 * paragraphs gives none.
 */
export const givenLook = (style: FormatStyleModel): GivenLook | undefined =>
  style.type === PARAGRAPH || !style.format ? undefined : sampleLook(style.format);

/** The prefix and suffix of a section, as a warning names them. */
const SIDES = [
  { side: 'prefix', part: 'the section prefix' },
  { side: 'suffix', part: 'the section suffix' },
] as const;

/** A side of a section that a layout writes text of its own on. */
type Side = (typeof SIDES)[number]['side'];

/** The parts of a layout that make its title line. */
const TITLE_LINE: ReadonlySet<LayoutPart> = new Set(['title', 'titlePrefix', 'titleSuffix']);

/** The parts of a layout that its sections write. */
function writtenParts(layout: SectionLayoutModel, model: LayoutFormat): Set<LayoutPart> {
  const { include = {}, titles, formatting } = layout;
  const several = [include.synopses, include.notes, include.text].filter(Boolean).length > 1;
  const written: Record<LayoutPart, boolean> = {
    title: include.titles === true,
    titlePrefix: include.titles === true && !!titles?.prefix?.text,
    titleSuffix: include.titles === true && !!titles?.suffix?.text,
    metadata: include.metadata === true,
    synopsis: include.synopses === true,
    subtitles: model.formattingOptions?.includeSubtitles === true && several,
    notes: include.notes === true && formatting?.override === true,
    text: include.text === true && formatting?.override === true,
  };
  return new Set(LAYOUT_PARTS.flatMap((part) => (written[part] ? [part] : [])));
}

/**
 * Whether the compile goes on without the spacing of a part of the title line: of all of it where the
 * title runs into the text, and of a title prefix or suffix that comes to other lines than the title.
 */
function losesSpacing(part: LayoutPart, layout: SectionLayoutModel): boolean {
  const document = layout.formatting?.[part]?.document;
  if (!TITLE_LINE.has(part) || !document) {
    return false;
  }
  if (!hasTitleLine(layout)) {
    return hasSpacing(document);
  }
  const title = layout.formatting?.title;
  const [own, line] = [document, title?.document].map((sample) =>
    linesOf(sample && sampleSpacing(sample)),
  );
  return own!.before !== line!.before || own!.after !== line!.after;
}

/** What one part of a layout sets that the compile goes on without. */
function partLeftOut(
  part: LayoutPart,
  layout: SectionLayoutModel,
  model: LayoutFormat,
): PartLeftOut[] {
  return isConverting(model) && losesSpacing(part, layout)
    ? [{ setting: 'section-layouts/part-spacing', part: PART_NAMES[part] }]
    : [];
}

/**
 * What a section layout sets that the compile goes on without.
 *
 * @param layout - The layout, as the format's file holds it.
 * @param model - The format.
 * @returns Each setting. One can be there more than once.
 */
export function layoutLeftOut(layout: SectionLayoutModel, model: LayoutFormat): PartLeftOut[] {
  const parts = writtenParts(layout, model);
  return [
    ...LAYOUT_PARTS.flatMap((part) => (parts.has(part) ? partLeftOut(part, layout, model) : [])),
    ...SIDES.flatMap(({ side, part }): PartLeftOut[] =>
      isConverting(model) && isSpaced(layout[side], model) && !runsIn(side, layout)
        ? [{ setting: 'section-layouts/part-spacing', part }]
        : [],
    ),
  ];
}

/**
 * What a style of a format sets that the compile goes on without.
 *
 * @param style - The style, as the format's file holds it.
 * @param model - The format.
 * @returns Each setting.
 */
export function styleLeftOut(
  style: FormatStyleModel,
  { styles = [] }: Pick<Scrformat, 'styles'>,
): PartLeftOut[] {
  const isCharacter = style.type === CHARACTER;
  const repeated =
    styles.filter(({ name, type }) => name === style.name && (type === CHARACTER) === isCharacter)
      .length > 1;
  return repeated ? [{ setting: 'styles/same-name' }] : [];
}

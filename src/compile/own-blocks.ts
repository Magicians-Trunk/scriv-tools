/**
 * A section prefix or suffix with lists, tables, links, pictures or styles. The compile renders it
 * once, as the small document that it is. The layout then holds the Markdown that it writes, a line
 * for each line. A style there writes no prefix or suffix of its own, and its other options apply.
 */
import { oneImageEach } from './image-names.ts';
import type { MissingImage } from '../document/compiled-images.ts';
import { plainDocument } from '../document/document.ts';
import type { DocumentText } from '../document/document.ts';
import { renderText } from '../document/document-text.ts';
import type { TextInput } from '../document/document-text.ts';
import type { UnlistedStyle } from '../document/unlisted-styles.ts';
import { groupParagraphs } from '../document/grouping.ts';
import type { Grouped } from '../document/grouping.ts';
import type { CompileInput } from '../project/model.ts';
import type { ProjectStyle } from '../project/project-styles.ts';
import { namingStops } from '../project/unsupported.ts';
import type { Mark } from '../rtf/bound-marks.ts';
import { BoundText } from '../rtf/bound-text.ts';
import type { MarkupNode } from '../rtf/markup.ts';
import { isDrawn, same } from '../rtf/rich-text.ts';
import type { CharacterFormat } from '../rtf/rich-text.ts';
import type { UnlistedInLayout } from './compile-render.ts';
import type { CompileFormat, FormatStyle } from './compile-format.ts';
import { checkLinked } from './lost-links.ts';
import { nodesOf } from './format-left-out.ts';
import { placeholderText, readPlaceholders } from './placeholder-syntax.ts';
import { settingStop } from './register/setting-stop.ts';
import type { SectionLayout } from './section-layout.ts';

/** A layout's prefix or suffix that holds more than text, before the compile renders it. */
export interface OwnBlocks {
  /** Its document, whose style markers number `styleIds`. */
  document: DocumentText;
  /** The format's styles that it uses, by ID. One that the format does not have is not there. */
  styles: Pick<ProjectStyle, 'id' | 'name'>[];
  /** It holds text alone, some of it struck through, so only a compile that deletes that renders it. */
  struckAlone?: true;
}

/** The side of a section that a layout writes text of its own on. */
type Side = 'prefix' | 'suffix';

/** The line breaks that set a list or a table apart from the text next to it. */
const APART = 2;

/** The marks that a layout's own text keeps. The others bind text to a document of the project. */
const KEPT: ReadonlySet<Mark['kind']> = new Set([
  'link',
  'image',
  'image-tag',
  'binding',
  'list',
  'trimmed',
  'cell',
]);

/** The kinds of markup that only a render writes. */
const RENDERED: ReadonlySet<MarkupNode['kind']> = new Set(['link', 'picture', 'image', 'style']);

/** What a layout's prefix or suffix holds that the compile stops on, as a stop names it. */
function unwritten(node: MarkupNode, document: DocumentText): string | undefined {
  if (node.kind === 'link' && node.target.kind === 'comment') {
    return 'comment';
  }
  if (node.kind === 'style') {
    return document.styleIds[node.index] === undefined ? 'style with no ID' : undefined;
  }
  return ['footnote', 'annotation', 'preserved', 'tag'].includes(node.kind) ? node.kind : undefined;
}

/** Whether a list or a table is in a document. */
const hasBlocks = (document: DocumentText) =>
  groupParagraphs(document, []).some(({ list, row }) => list !== undefined || row !== undefined);

/** Whether a piece of markup is struck through. */
const isStruck = (node: MarkupNode) => 'format' in node && isDrawn(node.format.strike);

/** The kinds of markup that a new text for a prefix or suffix writes again. */
const TEXT: ReadonlySet<MarkupNode['kind']> = new Set(['text', 'placeholder', 'break']);

/** The look of each piece of text in a prefix or suffix, but for spaces alone. */
const looksIn = ({ paragraphs }: DocumentText): CharacterFormat[] =>
  paragraphs.flatMap(({ content }) =>
    [...nodesOf(content)].flatMap((node) =>
      node.kind === 'placeholder' || (node.kind === 'text' && node.text.trim() !== '')
        ? [node.format]
        : [],
    ),
  );

/** The one look of all the text in a prefix or suffix. None where it has no text. */
export const ownLook = (document: DocumentText): CharacterFormat | undefined =>
  looksIn(document)[0];

/** Whether the text of a prefix or suffix has more than one look. */
function hasLooks(document: DocumentText): boolean {
  const [first, ...others] = looksIn(document);
  return others.some((look) => !same(look, first));
}

/**
 * Whether a prefix or suffix holds more than text in one look, which a new text for it would lose.
 */
export const holdsMore = (document: DocumentText): boolean =>
  hasBlocks(document) ||
  hasLooks(document) ||
  document.paragraphs
    .flatMap(({ content }) => [...nodesOf(content)])
    .some((node) => !TEXT.has(node.kind) || isStruck(node));

/**
 * What a layout's prefix or suffix holds that only a render writes: lists, tables, links, pictures,
 * styles and struck-through text. None where it holds other text alone.
 *
 * @param document - The prefix or suffix, whose style markers number its `styleIds`.
 * @param side - Which of the two it is.
 * @param styleName - The name of the format's style with an ID, or no text where it has none.
 * @throws {@link UnsupportedError} On a footnote, a comment, an annotation, or a style with no ID.
 */
export function ownBlocks(
  document: DocumentText,
  side: Side,
  styleName: (id: string) => string,
): OwnBlocks | undefined {
  const nodes = document.paragraphs.flatMap(({ content }) => [...nodesOf(content)]);
  for (const node of nodes) {
    const kind = unwritten(node, document);
    if (kind !== undefined) {
      throw settingStop(
        node.kind === 'style' ? `section-layouts/${side}-style` : `section-layouts/${side}`,
        `a section layout prefix or suffix with a ${kind}`,
        `Take the ${node.kind === 'style' ? 'style' : kind} out of the prefix or suffix`,
      );
    }
  }
  const isPlain = !nodes.some(({ kind }) => RENDERED.has(kind)) && !hasBlocks(document);
  const struck = nodes.some(isStruck);
  if (isPlain && !struck) {
    return undefined;
  }
  const styles = document.styleIds.map((id) => ({ id, name: styleName(id) }));
  return {
    document,
    styles: styles.filter(({ name }) => name !== ''),
    ...(isPlain ? { struckAlone: true } : {}),
  };
}

/** Whether the compile renders a prefix or suffix, or writes it as the text that it is. */
const isRendered = (
  blocks: OwnBlocks | undefined,
  { settings }: CompileInput,
): blocks is OwnBlocks =>
  blocks !== undefined && (!blocks.struckAlone || settings.text.deleteStruckThrough);

/** A document whose placeholders wait for the replacements, as text. Those of a link stay. */
const waiting = (document: DocumentText): DocumentText => ({
  ...document,
  paragraphs: document.paragraphs.map((paragraph) => ({
    ...paragraph,
    content: paragraph.content.map((node): MarkupNode =>
      node.kind === 'placeholder'
        ? { kind: 'text', text: placeholderText(node), format: node.format }
        : node,
    ),
  })),
});

/** A document with no pictures, which a conversion of rich text leaves out of a prefix or suffix. */
const withoutPictures = (document: DocumentText): DocumentText => ({
  ...document,
  paragraphs: document.paragraphs.map((paragraph) => ({
    ...paragraph,
    content: paragraph.content.filter(({ kind }) => kind !== 'picture' && kind !== 'image'),
  })),
});

/** A style as text in a section prefix or suffix takes it, with no text of its own. */
function withoutEnds({ paraSuffix: _paraSuffix, ...style }: FormatStyle): FormatStyle {
  return { ...style, prefix: '', suffix: '', paraPrefix: '' };
}

/** What the render of a prefix or suffix reads: the format's styles, with no text of their own. */
function ownInput(input: CompileInput, { styles }: OwnBlocks): TextInput {
  const { richText, ...kept } = input.settings.text;
  // Scrivener 3.5.2 converts nothing in a prefix or suffix while it converts rich text.
  const text = richText ? { ...kept, convertLinks: false, convertLists: false } : kept;
  const format: CompileFormat = {
    ...input.format,
    styles: new Map([...input.format.styles].map(([name, style]) => [name, withoutEnds(style)])),
    paragraphSpacing: false,
  };
  return {
    ...input,
    project: {
      ...input.project,
      styles: styles.map((style) => ({
        type: 'Para+Char' as const,
        format: plainDocument(''),
        ...input.project.styles.find(({ name }) => name === style.name),
        ...style,
      })),
    },
    format,
    settings: { text },
  };
}

/** Whether a paragraph writes nothing. */
const isEmpty = ({ content, row, list }: Grouped<MarkupNode[]>) =>
  row === undefined && list === undefined && content.length === 0;

/** Whether a paragraph is an item of a list or a row of a table. */
const isBlock = ({ row, list }: Grouped<MarkupNode[]>) => row !== undefined || list !== undefined;

/**
 * Whether the paragraph at `at` is an item of a list or a row of a table that a paragraph break ends. A
 * row ends its own paragraph.
 */
const endsApart = (grouped: readonly Grouped<MarkupNode[]>[], at: number) =>
  isBlock(grouped[at]!) && (at < grouped.length - 1 || grouped[at]!.row !== undefined);

/** The line breaks to add between a list or a table and what comes `breaks` line breaks from it. */
const missingBreaks = (breaks: number) => '\n'.repeat(Math.max(0, APART - breaks));

/**
 * A prefix or suffix with the empty line that MultiMarkdown needs between a list or a table and the
 * rest of the section. A list that ends a prefix with no paragraph break takes none.
 */
function setApart(text: BoundText, side: Side, grouped: readonly Grouped<MarkupNode[]>[]) {
  if (side === 'suffix') {
    const at = grouped.findIndex((paragraph) => !isEmpty(paragraph));
    return at > 0 && isBlock(grouped[at]!) ? BoundText.join([missingBreaks(at), text]) : text;
  }
  const at = grouped.findLastIndex((paragraph) => !isEmpty(paragraph));
  const breaks = grouped.length - 1 - at;
  const apart = at >= 0 && endsApart(grouped, at);
  return apart ? BoundText.join([text, missingBreaks(breaks)]) : text;
}

/** Whether a list or a table starts or ends a prefix or suffix. */
interface OwnEnds {
  /** One is its first paragraph, with no empty one before it. */
  startsWithBlock?: true;
  /** One is its last paragraph with text. */
  endsWithBlock?: true;
}

/** What the render of a layout's prefix or suffix adds to the layout. */
interface RenderedOwn extends OwnEnds {
  text: BoundText;
  missing: MissingImage[];
  unlisted: UnlistedInLayout[];
}

/** Whether a list or a table starts or ends a prefix or suffix, by its paragraphs. */
function ownEnds(grouped: readonly Grouped<MarkupNode[]>[]): OwnEnds {
  const last = grouped.findLastIndex((paragraph) => !isEmpty(paragraph));
  return {
    ...(grouped.length > 0 && isBlock(grouped[0]!) ? { startsWithBlock: true } : {}),
    ...(last >= 0 && isBlock(grouped[last]!) ? { endsWithBlock: true } : {}),
  };
}

/** The render of a layout's text. */
async function renderedText(document: DocumentText, own: TextInput, input: CompileInput) {
  const rendered = await renderText(document, own);
  checkLinked(input.index, rendered.text!);
  await oneImageEach(input)(rendered.text!);
  return rendered;
}

/**
 * Renders a layout's prefix or suffix.
 *
 * @throws {@link UnsupportedError} On what no compile writes, which names the layout and the side.
 */
async function renderedOwn(
  blocks: OwnBlocks,
  side: Side,
  { name }: SectionLayout,
  input: CompileInput,
): Promise<RenderedOwn> {
  const holder = `the ${side} of the section layout "${name}"`;
  const unlistedStyles: UnlistedStyle[] = [];
  const document = waiting(
    input.settings.text.richText ? withoutPictures(blocks.document) : blocks.document,
  );
  const own = {
    ...ownInput(input, blocks),
    unlistedStyles,
    leftOut: input.leftOut.within(holder),
  };
  const { text, missingImages } = await namingStops(
    () => renderedText(document, own, input),
    () => `in ${holder}`,
  );
  const grouped = own.settings.text.convertLists ? groupParagraphs(document, []) : [];
  return {
    ...ownEnds(grouped),
    text: setApart(text!, side, grouped),
    missing: missingImages.map((missing) => ({ ...missing, layout: holder })),
    unlisted: unlistedStyles.map(({ id }) => ({ id, layout: holder })),
  };
}

/** A text as a layout holds it: the parts of each line, and the marks that it keeps. */
const linesOf = ({ text, marks }: BoundText) => ({
  lines: text.split('\n').map((line) => readPlaceholders(line)),
  marks: marks.filter(({ kind }) => KEPT.has(kind)),
});

/** The text of a layout's suffix, as the layout holds it. */
function suffixText({ text }: RenderedOwn): NonNullable<SectionLayout['suffixInText']> {
  const { lines, marks } = linesOf(text);
  return { suffixLines: lines, suffixMarks: marks };
}

/**
 * A suffix whose first item of a list is text, with the marker that the editor draws. None where its
 * first paragraph is in no list.
 */
function withFirstAsText({ document, ...own }: OwnBlocks): OwnBlocks | undefined {
  const [start, ...rest] = document.paragraphs;
  if (!start?.marker) {
    return undefined;
  }
  const { marker, ...first } = start;
  const drawn = marker.map(({ text, format }): MarkupNode => ({ kind: 'text', text, format }));
  const paragraphs = [{ ...first, content: [...drawn, ...first.content] }, ...rest];
  return { ...own, document: { ...document, paragraphs } };
}

/** A layout whose prefix and suffix hold the Markdown that the compile writes for them. */
async function renderedLayout(layout: SectionLayout, input: CompileInput): Promise<SectionLayout> {
  const { prefixBlocks, suffixBlocks, ...rendered } = layout;
  const made: RenderedOwn[] = [];
  const parts: Partial<SectionLayout> = {};
  if (isRendered(prefixBlocks, input)) {
    const own = await renderedOwn(prefixBlocks, 'prefix', layout, input);
    const { lines, marks } = linesOf(own.text);
    Object.assign(parts, { prefixLines: lines, prefixMarks: marks });
    parts.prefixStartsWithBlock = own.startsWithBlock;
    parts.prefixEndsWithBlock = own.endsWithBlock;
    made.push(own);
  }
  if (isRendered(suffixBlocks, input)) {
    const own = await renderedOwn(suffixBlocks, 'suffix', layout, input);
    Object.assign(parts, suffixText(own));
    parts.suffixStartsWithBlock = own.startsWithBlock;
    const inText = own.startsWithBlock && withFirstAsText(suffixBlocks);
    if (inText) {
      parts.suffixInText = suffixText(await renderedOwn(inText, 'suffix', layout, input));
    }
    made.push(own);
  }
  return {
    ...rendered,
    ...parts,
    ownMissing: made.flatMap(({ missing }) => missing),
    ownUnlisted: made.flatMap(({ unlisted }) => unlisted),
  };
}

/**
 * The model with the prefix and suffix of each layout in use rendered, where one holds lists,
 * tables, links, pictures or styles. A layout that no section takes stays as it is.
 *
 * @param input - The model as the compile reads it.
 * @param used - The IDs of the layouts in use.
 * @returns The model, itself where no layout in use needs a render.
 */
export async function withOwnBlocks(
  input: CompileInput,
  used: Iterable<string>,
): Promise<CompileInput> {
  const { format } = input;
  const layouts = new Map(format.layouts);
  let changed = false;
  for (const id of new Set(used)) {
    const layout = layouts.get(id);
    if (
      layout &&
      [layout.prefixBlocks, layout.suffixBlocks].some((own) => isRendered(own, input))
    ) {
      layouts.set(id, await renderedLayout(layout, input));
      changed = true;
    }
  }
  return changed ? { ...input, format: { ...format, layouts } } : input;
}

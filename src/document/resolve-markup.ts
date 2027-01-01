import type { EscapedMarks } from '../rtf/markdown-escapes.ts';
import type { CompileFormat } from '../compile/compile-format.ts';
import type { DocumentText } from './document.ts';
import type { BinderIndex, Project } from '../project/project.ts';
import type { IncludeSource, LeftOut } from '../compile/left-out.ts';
import type { SettingId } from '../compile/register/setting-id.ts';
import type { ProjectStyle } from '../project/project-styles.ts';
import type { GroupedCell, RtfListItem } from './grouping.ts';
import { LINE_BREAK } from '../rtf/rich-text.ts';
import { struckIn } from '../rtf/struck-text.ts';
import { asRaw } from './raw-nodes.ts';
import type { ParagraphSpacing } from '../compile/sample-spacing.ts';
import { placeholder, text, written } from './text-node.ts';
import type { TextNode } from './text-node.ts';
import { annotationEnds, isAlone } from './kept-annotation.ts';
import { annotationAcross, annotationBetween } from './annotation-nodes.ts';
import { FOOTNOTE_PARAGRAPH } from './linked-footnote.ts';
import { commentNodes } from './comment-nodes.ts';
import type { ImageSource } from './image-source.ts';
import type { MissingImage } from './compiled-images.ts';
import { isNumbered } from '../rtf/link-target.ts';
import { isSpan } from '../rtf/markup.ts';
import type { IncludedText, RemarkWords } from '../rtf/bound-marks.ts';
import type { MarkupNode, SpanNode, StyleMarker } from '../rtf/markup.ts';
import { usedStyleName } from './unlisted-styles.ts';
import type { UnlistedStyle } from './unlisted-styles.ts';
import type { NotePart } from './notes-across.ts';
import { keepsPart, spanAcross } from './spans-across.ts';
import { imageNodes, linkedImageName, pictureNodes } from './markup-images.ts';
import { directLook } from './direct-look.ts';
import {
  boundPlaceholders,
  includedTitle,
  isWholeInclude,
  startsWithPlaceholder,
} from './link-placeholders.ts';
import { inlineIncludes } from './inline-includes.ts';

/** The project's compile options that change a paragraph's markup. */
export interface MarkupOptions {
  /** Whether the compile writes links as MultiMarkdown links. */
  convertLinks: boolean;
  /** Whether the compile leaves out inline annotations. */
  removeAnnotations: boolean;
  /** Whether the compile leaves out linked comments. */
  removeComments: boolean;
  /** Whether the compile leaves out footnotes. */
  removeFootnotes: boolean;
  /** Whether the compile leaves out struck-through text. */
  deleteStruckThrough: boolean;
  /** Convert rich text to MultiMarkdown, when it is on. */
  richText?: RichTextOptions;
}

/** How rich text converts to MultiMarkdown: `escape`, Markdown's punctuation in the text. */
export interface RichTextOptions {
  /** Whether the compile escapes all of Markdown's punctuation in the text, or a star and an underscore. */
  escape: boolean;
  /** Whether the text stays as typed, with no escapes, as raw markup does. */
  isRaw?: boolean;
  /** Treat "Preserve Formatting" as raw markup: whether such text stays as typed. */
  preservedRaw?: boolean;
}

/** The marks that the compile escapes in typed text. None where it converts no rich text. */
export function escapedMarks(richText: RichTextOptions | undefined): EscapedMarks | undefined {
  if (richText === undefined || richText.isRaw) {
    return undefined;
  }
  return richText.escape ? 'all' : 'emphasis';
}

/** What the resolve of markup reads from the compile. */
export interface MarkupInput {
  project: Pick<Project, 'dir' | 'files'> & {
    styles: Pick<ProjectStyle, 'id' | 'name' | 'lists'>[];
  };
  format: Pick<
    CompileFormat,
    | 'annotationPrefix'
    | 'annotationSuffix'
    | 'commentFormat'
    | 'commentsAsAnnotations'
    | 'htmlAnnotations'
    | 'markdown'
    | 'writesStruck'
  >;
  settings: { text: MarkupOptions };
  /** Where the image files are that the text names by path. The project's own files by default. */
  imageSource?: ImageSource | undefined;
  /** What the compile writes at each part of a comment's link that runs across paragraphs. */
  noteParts?: ReadonlyMap<MarkupNode, NotePart>;
  /** Takes each linked image whose file is not there. */
  missingImages?: MissingImage[];
  /** Takes each setting that the compile goes on without. */
  leftOut?: LeftOut;
  /** The binder's items, for what a document link goes to. */
  index?: Pick<BinderIndex, 'byId'>;
  /** The mark of the linked footnotes in the text, when the project uses one. */
  footnoteMarker?: () => Promise<string | undefined>;
  /** Takes each style that the text uses and the project's list of styles does not have. */
  unlistedStyles?: UnlistedStyle[];
  /** The included document that the markup is in, by binder ID, when it is in one. */
  included?: string | undefined;
}

/** A place for markup that is no paragraph of its own: an item of a list, or a cell of a table. */
export type MarkupPlace = 'list' | 'cell';

/** The paragraphs of the documents markup includes. */
export interface Includes {
  /** The document a link includes, by binder ID. */
  byId: (id: string) => Promise<IncludeNode>;
  /** What `<$include:name>` names: the document of that title, or the text file at that path. */
  byName: (name: string) => Promise<IncludeNode | undefined>;
}

/** A style marker with the name of the style it numbers. Empty when the document lists none. */
interface ResolvedStyle extends Omit<StyleMarker, 'index'> {
  name: string;
}

/**
 * A paragraph's markup resolved for the compile: text, style markers, kept footnotes, and the
 * paragraphs of an included document.
 */
export type ResolvedNode =
  | TextNode
  | ResolvedStyle
  /** A footnote: inline, or `linked` from a comment marked as one. */
  | { kind: 'footnote'; content: ResolvedNode[]; linked?: true }
  /** A comment or an annotation that the compile keeps, with what the format writes around it. */
  | { kind: 'remark'; content: ResolvedNode[]; setting: SettingId }
  /** What a person typed in a comment or an annotation that the compile keeps. */
  | { kind: 'remark'; content: ResolvedNode[]; words: RemarkWords }
  | IncludeNode
  /** An included document's text, set in place. Its styles do not reach the text around it. */
  | { kind: 'included'; content: ResolvedNode[]; of?: IncludedText }
  /** Placeholder text that describes another binder item: a document link's whole text. */
  | ({ kind: 'bound'; text: string; item: string } & Pick<TextNode, 'struck'>)
  /** One end of a document link written as MultiMarkdown. */
  | LinkEdgeNode;

/** The paragraphs that an include brings in, before they have their place. */
export interface IncludeNode {
  kind: 'include';
  paragraphs: ResolvedParagraph[];
  /** What the include names. */
  source: IncludeSource;
  /** The document that they are of, which their placeholders describe. A file has none. */
  of?: IncludedText;
  /** Text after the include goes on in the last cell, where a table ends the document. */
  joinsLastCell?: true;
}

export interface LinkEdgeNode {
  kind: 'edge';
  text: string;
  link: string;
  edge: 'open' | 'close';
  /** The compile writes the link as plain text, with its ends empty. */
  plain?: true;
}

/** A paragraph resolved for the compile, as a list item or a table row when it is one. */
export interface ResolvedParagraph {
  nodes: ResolvedNode[];
  list?: RtfListItem;
  row?: ResolvedCell[];
  /** Whether the row is the last of its table. */
  isLastRow?: true;
  /** Which of its document's paragraphs it is, when it is one and only one. */
  source?: number;
  /** Its HTML header level, which makes it a heading. */
  heading?: number;
  /** Whether all of it is in Preserve Formatting that the compile takes as raw markup. */
  raw?: true;
  /** Whether it is a paragraph of a table cell, in a table that the compile does not convert. */
  fromCell?: true;
  /** The spacing it has before and after, and the size of its text. */
  spacing?: ParagraphSpacing;
}

export type ResolvedCell = GroupedCell<ResolvedNode[]>;

/** A line break inside a list item continues the item in a paragraph of its own. */
export const LIST_ITEM_BREAK = '\n\n\t';

/** A link's text, as the compile options write a link to a comment, a document or an address. */
async function linkNodes(
  node: Extract<MarkupNode, { kind: 'link' }>,
  linkText: ResolvedNode[],
  comments: DocumentText['comments'],
  input: MarkupInput,
): Promise<ResolvedNode[]> {
  const { target } = node;
  const options = input.settings.text;
  if (target.kind === 'comment') {
    return await commentNodes(node, target.id, linkText, comments, input);
  }
  const convertsLink = options.convertLinks && !isNumbered(target);
  if (target.kind === 'document' && !convertsLink) {
    // Its text is the compile's to write, which can name the linked heading.
    const { id } = target;
    return [
      { kind: 'edge', text: '', link: id, edge: 'open', plain: true },
      ...linkText,
      { kind: 'edge', text: '', link: id, edge: 'close', plain: true },
    ];
  }
  if (!convertsLink) {
    return linkText;
  }
  if (target.kind === 'document') {
    const { id } = target;
    // The reference is the compile's to write, once every heading is final.
    const close = '][]';
    return [
      { kind: 'edge', text: '[', link: id, edge: 'open' },
      ...linkText,
      { kind: 'edge', text: close, link: id, edge: 'close' },
    ];
  }
  return [written('['), ...linkText, written(`](${target.address})`)];
}

/**
 * The includes of a table cell or of an annotation, where Scrivener 3.5.2 leaves `<$include:name>` as
 * written.
 *
 * @param includes - The includes of the text around it.
 */
export const linkedAlone = (includes: Includes): Includes => ({
  ...includes,
  byName: () => Promise.resolve(undefined),
});

/** Warns of an include that is struck through, since the look does not reach the text it brings in. */
function warnOfStruck(nodes: readonly MarkupNode[], { format, leftOut }: MarkupInput): void {
  if (nodes.some((node) => node.kind === 'placeholder' && struckIn(node.format, format).struck)) {
    leftOut?.add('text-to-markdown/strikethrough');
  }
}

/**
 * Typed text, with its direct formatting where the compile converts rich text, and struck through
 * where the compile writes that.
 */
function typedText(
  { text: typed, format }: Extract<MarkupNode, { kind: 'text' }>,
  { richText }: Pick<MarkupOptions, 'richText'>,
  { writesStruck, markdown }: Pick<CompileFormat, 'writesStruck' | 'markdown'>,
): TextNode {
  const struck = struckIn(format, { writesStruck });
  const { strike: _strike, ...unstruck } = format;
  return {
    ...text(typed),
    ...struck,
    ...(markdown?.looksAroundCode ? { own: struck.struck ? unstruck : format } : {}),
    ...(richText ? { look: directLook(struck.struck ? unstruck : format) } : {}),
  };
}

/** The nodes that `resolve` gives for each node of `content`, one after another. */
async function resolvedInOrder(
  content: MarkupNode[],
  resolve: (node: MarkupNode, index: number, siblings: MarkupNode[]) => Promise<ResolvedNode[]>,
): Promise<ResolvedNode[]> {
  const resolved: ResolvedNode[] = [];
  for (const [index, node] of content.entries()) {
    resolved.push(...(await resolve(node, index, content)));
  }
  return resolved;
}

/**
 * A link: the document that its placeholder includes, the placeholders that describe the linked
 * document, or its text as `linkNodes` writes it.
 */
async function linkMarkup(
  node: Extract<MarkupNode, { kind: 'link' }>,
  comments: DocumentText['comments'],
  input: MarkupInput,
  includes: Includes,
  resolve: (node: MarkupNode, index?: number, siblings?: MarkupNode[]) => Promise<ResolvedNode[]>,
): Promise<ResolvedNode[]> {
  const { target, content } = node;
  if (target.kind === 'document' && startsWithPlaceholder(content)) {
    // A document link on placeholders makes them describe the linked document (the link may
    // stop short of a placeholder's end), and the compile does not write the link itself.
    if (isWholeInclude(content)) {
      warnOfStruck(content, input);
      return [await includes.byId(target.id)];
    }
    return await boundPlaceholders(content, target.id, input.format, resolve);
  }
  const linkText = await resolvedInOrder(content, resolve);
  // An included text takes the place of the link whose whole text its placeholder is.
  const isIncluded = linkText.length === 1 && linkText[0]!.kind === 'include';
  return isIncluded && target.kind !== 'comment'
    ? linkText
    : await linkNodes(node, linkText, comments, input);
}

/**
 * Resolves links, linked comments, footnotes and annotations as the compile options say. Text and
 * style markers stay. A line break stays a line separator, except in a list item, where a run of
 * them starts one new paragraph. It resolves one node after another, and reads a document only where
 * an include brings it in.
 *
 * @throws Error When the read of an included document fails, which names its file.
 */
export async function resolveMarkup(
  nodes: MarkupNode[],
  { comments, styleIds }: Pick<DocumentText, 'comments' | 'styleIds'>,
  input: MarkupInput,
  includes: Includes,
  place?: MarkupPlace,
): Promise<ResolvedNode[]> {
  const { format, settings } = input;
  const options = settings.text;
  const resolve = async (
    node: MarkupNode,
    index = 0,
    siblings: MarkupNode[] = [],
  ): Promise<ResolvedNode[]> => {
    if (node.kind === 'text') {
      return [typedText(node, options, format)];
    }
    if (isSpan(node) && !keepsPart(node, options, place)) {
      throw spanAcross(node.kind);
    }
    if (node.kind === 'placeholder') {
      const title = includedTitle(node);
      const included = title && (await includes.byName(title));
      if (included) {
        warnOfStruck([node], input);
        return [included];
      }
      return [{ ...placeholder(node), ...struckIn(node.format, format) }];
    }
    if (node.kind === 'style') {
      const { index: listed, ...marker } = node;
      return [{ ...marker, name: usedStyleName(styleIds[listed], input) }];
    }
    if (node.kind === 'break') {
      if (place !== 'list') {
        return [text(LINE_BREAK)];
      }
      return siblings[index - 1]?.kind === 'break' ? [] : [text(LIST_ITEM_BREAK)];
    }
    if (node.kind === 'footnote') {
      if (options.removeFootnotes) {
        return [];
      }
      return [
        {
          kind: 'footnote',
          content: inlineIncludes(await resolveAll(node.content), 'a footnote', FOOTNOTE_PARAGRAPH),
        },
      ];
    }
    if (node.kind === 'picture') {
      return pictureNodes(node);
    }
    if (node.kind === 'image') {
      return await imageNodes(node, input);
    }
    if (node.kind === 'annotation') {
      if (options.removeAnnotations) {
        return [];
      }
      // Annotations keep their markup as typed.
      const typed = await resolveMarkup(
        node.content,
        { comments, styleIds },
        input,
        linkedAlone(includes),
        place,
      );
      const isBlock = place === undefined && isAlone(siblings);
      const { before, after } = annotationEnds(node, format, isBlock);
      return annotationBetween(before, typed, after);
    }
    // Heading and keep-with-next markers write nothing. Preserve Formatting writes its text.
    if (node.kind === 'tag') {
      return [];
    }
    if (node.kind === 'preserved') {
      const content = await resolveAll(node.content);
      return options.richText?.preservedRaw ? content.map(asRaw) : content;
    }
    const imageName = linkedImageName(node.target, siblings.slice(0, index), input);
    return imageName ?? (await linkMarkup(node, comments, input, includes, resolve));
  };
  const resolveAll = (content: MarkupNode[]) => resolvedInOrder(content, resolve);
  return await resolveAll(nodes);
}

/**
 * A footnote or annotation that runs across paragraphs, from its part in each, as Scrivener 3.5.2
 * compiles it: a footnote's paragraphs go on in one note, and an annotation in HTML has a `<br/>`
 * between its own. One that the compile leaves out leaves nothing.
 * `gatherSpans` joins no annotation that the compile writes between markers.
 *
 * @param parts - The span's part in each paragraph, in order.
 * @param resolve - Resolves a part's content.
 * @param input - The compile's format and text options.
 */
export async function resolveAcross(
  parts: SpanNode[],
  resolve: (nodes: MarkupNode[]) => Promise<ResolvedNode[]>,
  { format, settings }: Pick<MarkupInput, 'format' | 'settings'>,
): Promise<ResolvedNode[]> {
  const annotations = parts.filter((part) => part.kind === 'annotation');
  if (annotations.length > 0) {
    return settings.text.removeAnnotations
      ? []
      : await annotationAcross(annotations, resolve, format);
  }
  if (settings.text.removeFootnotes) {
    return [];
  }
  const content: ResolvedNode[] = [];
  for (const [index, part] of parts.entries()) {
    const own = inlineIncludes(await resolve(part.content), 'a footnote', FOOTNOTE_PARAGRAPH);
    content.push(...(index > 0 ? [text(FOOTNOTE_PARAGRAPH)] : []), ...own);
  }
  return [{ kind: 'footnote', content }];
}

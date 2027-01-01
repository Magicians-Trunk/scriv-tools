/** The pieces of a paragraph: what they are, how the library writes them, and how styles look. */
import type { MemoryFiles } from '../project/memory-files.ts';
import type { DocumentText } from '../document/document.ts';
import { listShape, listStarts } from './edit-lists.ts';
import type { ListShape } from './edit-lists.ts';
import type { CellLayout, TablePlace } from './edit-places.ts';
import { cellLayouts, tablePlaces } from './edit-places.ts';
import { fileSize, pictureFrom } from './picture-file.ts';
import { imageLink } from './picture-size.ts';
import type { Size } from './picture-size.ts';
import type { SpaceChange } from './paragraph-spacing.ts';
import { openAfter, openAtText, opensAt, styleMarker } from './edit-markers.ts';
import type { Open, Paragraph } from './edit-markers.ts';
import { linkField } from '../rtf/link-target.ts';
import type { LinkTarget } from '../rtf/link-target.ts';
import { isSpan, markupText } from '../rtf/markup.ts';
import type { MarkupNode } from '../rtf/markup.ts';
import { joinedLinks, linkPieces } from './link-pieces.ts';
import type { LinkNode } from './link-pieces.ts';
import type { Project } from '../project/project.ts';
import type { ProjectStyle } from '../project/project-styles.ts';
import { pictureKey } from '../rtf/picture-key.ts';
import { ownLook } from './own-look.ts';
import { raisedOf, withScript } from '../rtf/raised-text.ts';
import type { RaisedText } from '../rtf/raised-text.ts';
import { isDrawn } from '../rtf/rich-text.ts';
import { textLinks, withTextLinks } from '../rtf/text-links.ts';
import type { TextLink } from '../rtf/text-links.ts';
import type { Alignment, CharacterFormat, DrawnLine } from '../rtf/rich-text.ts';

/** What a paragraph holds that is no part of its text as it reads. */
export type NoteKind = 'footnote' | 'annotation' | 'preserved' | 'image' | 'picture';

/**
 * A piece of a paragraph: its text, the character style it is in, named as the project names it,
 * and what else it is. `bold` and `italic` say what the paragraph's style does not, and so do
 * `underline` and `strike`: a strike is the one the compile deletes when its options say to. A
 * `note` holds the note's text, or an image's path, and is no part of the text around it.
 */
export interface Inline {
  /** Its text, or a note's text, an image's path, a picture's name, or a new one's file. */
  text: string;
  /** The character style it is in, named as the project names it. */
  style?: string;
  /** Where it links to, when it is part of a link's text. */
  link?: LinkTarget;
  /** It is bold where the paragraph's style is not. */
  bold?: true;
  /** It is italic where the paragraph's style is not. */
  italic?: true;
  /** It is underlined where the paragraph's style is not. */
  underline?: true;
  /** It is struck through where the paragraph's style is not. */
  strike?: true;
  /**
   * It is a superscript or a subscript where the paragraph's style is not. `none` says that it is
   * neither, though the text that it takes the place of is one.
   */
  script?: RaisedText | 'none';
  /** What it is when it is no part of the text around it: a note, an image or a picture. */
  note?: NoteKind;
  /** The links in a footnote's text, where it holds any. */
  links?: readonly TextLink[];
  /** Text Scrivener reads as a placeholder, when a reader asks to know. */
  placeholder?: true;
  /** The size a new picture or image shows at, when not its file's own. */
  size?: Size;
  /** A new picture's file in base64, where no path holds it: one chosen in an editor. */
  data?: string;
  /** Which picture it is, when a reader asks to know: two that differ can have one name. */
  key?: string;
}

/**
 * A paragraph to add: its paragraph style, named as the project names it, and its text. Its HTML
 * header level is the style's, unless the caller gives it one.
 */
export interface NewParagraph {
  /** Its paragraph style, named as the project names it. With none, it is in no style. */
  style?: string;
  /** Its HTML header level, when not its style's. */
  level?: number;
  /** Its text, plain or as pieces with their looks. */
  text: string | Inline[];
  /** A list item, whether or not its style makes it one. */
  list?: ListShape;
  /** Its space before and after, where it is not what it takes from its style and the text before it. */
  space?: SpaceChange;
}

/** An edit that the library cannot make as asked. */
export class EditError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EditError';
  }
}

/**
 * A part of a project that a call names, and that the project does not have, such as an item, a
 * label or a compile format. The call changes nothing then.
 */
export class NotFoundError extends EditError {
  /** What the call looked for, such as `item` or `compile format`. */
  readonly what: string;

  /**
   * @param what - What the call looked for, such as `item` or `compile format`.
   * @param message - What is not there, and what is, in a sentence or two.
   */
  constructor(what: string, message: string) {
    super(message);
    this.what = what;
    this.name = 'NotFoundError';
  }
}

/**
 * Whether text that a person gives, such as a name, is empty or only white space: the one rule for
 * what an edit refuses as no name.
 */
export const isBlank = (text: string): boolean => text.trim() === '';

/** A project as the library needs it to read and style text: its styles and its files. */
export type Styles = Pick<Project, 'styles' | 'files'>;

/** The style with this name. An unknown name stops. */
export function namedStyle({ styles }: Styles, name: string): ProjectStyle {
  const style = styles.find((candidate) => candidate.name === name);
  if (!style) {
    throw new NotFoundError('style', `The project has no style called "${name}".`);
  }
  return style;
}

/** The style's index in the document. It lists it there if the document has not used it yet. */
export function styleIndex(document: DocumentText, style: ProjectStyle): number {
  const index = document.styleIds.indexOf(style.id);
  if (index >= 0) {
    return index;
  }
  document.styleIds.push(style.id);
  return document.styleIds.length - 1;
}

/** The first text in these nodes, whose formatting is the text's. */
export const firstText = (nodes: readonly MarkupNode[]) =>
  nodes.find((node): node is Extract<MarkupNode, { kind: 'text' }> => node.kind === 'text');

/**
 * What a style's sample says a paragraph in it looks like: its paragraph format, its text's
 * formatting, and the tags Scrivener writes around that text.
 */
export function sampleOf({ format: sample }: ProjectStyle) {
  const paragraph = sample.paragraphs[0];
  const text = firstText(paragraph?.content ?? []);
  if (!paragraph || !text) {
    return { format: {}, character: {}, before: [], after: [] };
  }
  const at = paragraph.content.indexOf(text);
  return {
    format: paragraph.format,
    character: text.format,
    before: paragraph.content.slice(0, at),
    after: paragraph.content.slice(at + 1),
  };
}

/**
 * The look a style gives text that looks like `text`, as Scrivener applies a style. A Paragraph
 * style changes no character attribute. A Character or Paragraph+Character style gives all of its
 * own. Either way the font family and size come from the style only where its `FontChange` names
 * them, and stay the text's own otherwise.
 */
export function styledLook(style: ProjectStyle, text: CharacterFormat): CharacterFormat {
  const { font, size, ...character } = sampleOf(style).character;
  const changes = new Set(style.fontChange?.split('+'));
  const { font: textFont, size: textSize, ...own } = text;
  const face = changes.has('Face') ? font : textFont;
  const sized = changes.has('Size') ? size : textSize;
  return {
    ...(style.type === 'Para' ? own : character),
    ...(face === undefined ? {} : { font: face }),
    ...(sized === undefined ? {} : { size: sized }),
  };
}

/** How a new annotation opens, in Scrivener's default colour. */
const ANNOTATION = String.raw`{\Scrv_annot \color={\R=1.0\G=0.0\B=0.0} \text=`;

/** The single underline and the single strike, as Scrivener's Format > Font commands write them. */
export const UNDERLINE: DrawnLine = { style: 'ul' };
export const STRIKE: DrawnLine = { style: 'strike' };

/**
 * One piece's text, as a link or note when it is one, in its formatting. A new picture, and an image
 * with no size of its own, wait for their file.
 */
export async function pieceNodes(
  { text, link, links, bold, italic, underline, strike, script, note, size, data }: Inline,
  base: CharacterFormat,
  files: MemoryFiles,
): Promise<MarkupNode[]> {
  const format = {
    ...(script ? withScript(base, script) : base),
    ...(bold ? { bold } : {}),
    ...(italic ? { italic } : {}),
    ...(underline ? { underline: UNDERLINE } : {}),
    ...(strike ? { strike: STRIKE } : {}),
  };
  if (link) {
    const linked = { ...format, field: linkField(link) };
    return [{ kind: 'link', target: link, content: [{ kind: 'text', text, format: linked }] }];
  }
  const written: MarkupNode = { kind: 'text', text, format };
  if (note === 'footnote' || note === 'preserved') {
    const content = links === undefined ? [written] : withTextLinks([written], links);
    return [{ kind: note, content, open: { format }, close: { format } }];
  }
  if (note === 'annotation') {
    const content: MarkupNode[] = [written];
    return [{ kind: note, opening: ANNOTATION, content, open: { format }, close: { format } }];
  }
  if (note === 'picture') {
    return [{ kind: 'picture', picture: await pictureFrom(files, text, size, data), format }];
  }
  if (note === 'image') {
    const source = imageLink(text, size ?? (await fileSize(files, text)));
    return [{ kind: 'image', path: text, source, format }];
  }
  return [written];
}

/**
 * The text's nodes: each character style's markers around its text, in the style's formatting. It
 * makes one piece after another, so the document lists each style in the order of the pieces.
 * Pieces side by side that link to one place are one link.
 */
export async function inlineNodes(
  project: Styles,
  document: DocumentText,
  text: string | Inline[],
  format: CharacterFormat,
): Promise<MarkupNode[]> {
  const inlines: Inline[] = typeof text === 'string' ? [{ text }] : text;
  const made: MarkupNode[] = [];
  for (const inline of inlines) {
    const { style } = inline;
    if (style === undefined) {
      made.push(...(await pieceNodes(inline, format, project.files)));
      continue;
    }
    const named = namedStyle(project, style);
    const index = styleIndex(document, named);
    const nodes = await pieceNodes(inline, styledLook(named, format), project.files);
    const [link] = nodes;
    // A linked piece's markers go inside its link, as Scrivener writes them: outside, the style
    // would hold the link, and a code span compile it as code.
    const around = inline.link ? { ...format, field: linkField(inline.link) } : format;
    const opening = styleMarker('character', index, false, around);
    const closing = styleMarker('character', index, true, around);
    if (link?.kind === 'link') {
      made.push({ ...link, content: [opening, ...link.content, closing] });
    } else {
      made.push(opening, ...nodes, closing);
    }
  }
  return joinedLinks(made);
}

/** The style a document's marker numbers, when the project has it. */
export function styleAt({ styles }: Styles, document: DocumentText, index: number | undefined) {
  const id = index === undefined ? undefined : document.styleIds[index];
  return styles.find((candidate) => candidate.id === id);
}

/** Whether a node is a piece of a paragraph: it has text, or is a note or image. */
export function isPiece(node: MarkupNode): boolean {
  return (
    markupText([node]) !== '' || isSpan(node) || node.kind === 'image' || node.kind === 'picture'
  );
}

/** A piece's text and what it is, apart from any character style. A link's are its pieces. */
export function pieceOf(node: Exclude<MarkupNode, LinkNode>, look: CharacterFormat): Inline {
  if (node.kind === 'image') {
    return { text: node.path, note: 'image' };
  }
  if (node.kind === 'picture') {
    return { text: node.picture.name ?? '', note: 'picture' };
  }
  if (isSpan(node)) {
    const links = node.kind === 'footnote' ? textLinks(node.content) : [];
    return {
      text: markupText(node.content),
      note: node.kind,
      ...(links.length === 0 ? {} : { links }),
    };
  }
  const { format } = node;
  const raised = raisedOf(format);
  const piece: Inline = {
    text: markupText([node]),
    ...(format.bold ? { bold: true } : {}),
    ...(format.italic ? { italic: true } : {}),
    ...(isDrawn(format.underline) ? { underline: true } : {}),
    ...(isDrawn(format.strike) ? { strike: true } : {}),
    ...(raised ? { script: raised } : {}),
  };
  return ownLook(piece, look);
}

/** The look a paragraph style gives its text, or none for no style. */
export function paragraphLook({ styles }: Styles, style: string | undefined): CharacterFormat {
  const named = styles.find(({ name }) => name === style);
  return named ? styledLook(named, {}) : {};
}

/** Each piece of a paragraph, with its character style. */
function inlinesOf(
  project: Styles,
  document: DocumentText,
  paragraph: number,
  { placeholders = false, pictures = false }: PieceOptions,
  start: Open,
): Inline[] {
  let open = start;
  const inlines: Inline[] = [];
  const styled = (piece: Inline, at: Open) => {
    const style = styleAt(project, document, at.character)?.name;
    inlines.push(style === undefined ? piece : { ...piece, style });
  };
  const lookAt = (at: Open): CharacterFormat => {
    const named = styleAt(project, document, at.paragraph);
    return named ? styledLook(named, {}) : {};
  };
  for (const node of document.paragraphs[paragraph]!.content) {
    const before = open;
    open = openAfter([node], open);
    if (node.kind === 'link') {
      linkPieces(node, before, lookAt(before), styled);
      continue;
    }
    if (!isPiece(node)) {
      continue;
    }
    const read = pieceOf(node, lookAt(open));
    const held = placeholders && node.kind === 'placeholder';
    const key = pictures && node.kind === 'picture' ? { key: pictureKey(node.picture) } : {};
    styled(held ? { ...read, placeholder: true } : { ...read, ...key }, open);
  }
  return inlines;
}

/**
 * A paragraph as it reads: where it is, its paragraph style, its HTML header level, which is the
 * text's own and not its style's, and its text.
 */
export interface ReadParagraph {
  /** Its index in the document, from 0. */
  paragraph: number;
  /** Its paragraph style, named as the project names it. Left out when it is in none. */
  style?: string;
  /** Its HTML header level, as its text's heading marker gives it. */
  level?: number;
  /** Its pieces, in order. */
  text: Inline[];
  /** The list it is an item of, when it is one. */
  list?: ListShape;
  /** Where it is in a table, when it is in one. */
  cell?: TablePlace;
  /** Its cell's layout, on the cell's first paragraph, which `layouts` reads and a save writes. */
  layout?: CellLayout;
  /** How its lines line up, where it is in a table and they do not start at the left. */
  alignment?: Alignment;
}

/** What a reader asks of a paragraph's pieces beside their words and looks. */
export interface PieceOptions {
  /** Says which text Scrivener reads as a placeholder. */
  placeholders?: boolean;
  /** Says which picture each stored one is. */
  pictures?: boolean;
}

/** A document's paragraphs, as typed data, with each cell's layout when a caller asks `layouts`. */
export function readParagraphs(
  project: Styles,
  document: DocumentText,
  { layouts = false, ...asked }: PieceOptions & { layouts?: boolean } = {},
): ReadParagraph[] {
  const [places, opens] = [tablePlaces(document), opensAt(document)];
  const laid = layouts ? cellLayouts(document) : [];
  const starts = listStarts(document);
  return document.paragraphs.map((_, at) => ({
    ...readOne(project, document, at, places[at], asked, opens[at]!, starts),
    ...(laid[at] && { layout: laid[at] }),
  }));
}

/**
 * One paragraph of a document, as `readParagraphs` reads it, from its place in a table and what
 * is open where it starts.
 */
export function readOne(
  project: Styles,
  document: DocumentText,
  paragraph: number,
  cell: TablePlace | undefined,
  asked: PieceOptions,
  open: Open,
  starts?: ReturnType<typeof listStarts>,
): ReadParagraph {
  const atText = openAtText(document, paragraph, open);
  const style = styleAt(project, document, atText.paragraph)?.name;
  const text = inlinesOf(project, document, paragraph, asked, open);
  const list = listShape(document, document.paragraphs[paragraph]!, starts);
  const { alignment } = document.paragraphs[paragraph]!.format;
  return {
    paragraph,
    ...(style === undefined ? {} : { style }),
    ...(atText.heading === undefined ? {} : { level: atText.heading }),
    text,
    ...(list ? { list } : {}),
    ...(cell ? { cell } : {}),
    ...(cell && alignment !== undefined && alignment !== 'left' ? { alignment } : {}),
  };
}

/** The paragraph at an index. None there stops. */
export function paragraphAt(document: DocumentText, paragraph: number): Paragraph {
  const target = document.paragraphs[paragraph];
  if (!target) {
    throw new NotFoundError('paragraph', `The document has no paragraph ${paragraph}.`);
  }
  return target;
}

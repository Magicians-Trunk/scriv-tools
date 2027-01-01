/**
 * The format styles that a section layout puts text in. Text in a style of its own ignores them, so
 * each stretch of the other text takes them, as if the document had them there.
 */
import { styleNamed } from '../compile/style-named.ts';
import type { PartStyle } from '../compile/layout-styles.ts';
import { settingStop } from '../compile/register/setting-stop.ts';
import type { SettingId } from '../compile/register/setting-id.ts';
import type { UnsupportedError } from '../project/unsupported.ts';
import type { TextInput } from './document-text.ts';
import { lineMarker, namedStyle, styleEnds } from './paragraph-styles.ts';
import type { NamedStyle } from './paragraph-styles.ts';
import type { ResolvedNode, ResolvedParagraph } from './resolve-markup.ts';

/** What the compile reads of a format to tell what a style writes. */
type StyledFormat = Pick<
  TextInput['format'],
  'styles' | 'codeSpanStyle' | 'blockQuoteStyle' | 'codeBlockStyle'
>;

/** The styles of a part of a layout, and the entry of the register that holds them. */
export interface LayoutStyle extends PartStyle {
  /** The setting that a stop names. */
  setting: SettingId;
  /** The part ends without the suffix of its paragraph style. */
  leavesOpen?: true;
}

/** Whether a style of the format writes or deletes any text, wherever it is. */
export function changesText(
  name: string | undefined,
  format: StyledFormat,
  scope: 'paragraph' | 'character' = 'paragraph',
): boolean {
  const style = styleNamed(format, name, scope);
  if (name === undefined || !style) {
    return false;
  }
  const { open, close } = styleEnds({ name, style }, format);
  return (
    `${open}${close}${style.paraPrefix}${style.paraSuffix ?? ''}${lineMarker(name, format)}` !==
      '' || style.deleteText
  );
}

/**
 * Whether a paragraph style writes text at the ends of its whole text alone, or none at all. A name
 * that the format lacks writes none.
 */
export function writesEndsAlone(name: string | undefined, format: StyledFormat): boolean {
  const style = name === undefined ? undefined : format.styles.get(name);
  return (
    !style ||
    (!style.deleteText &&
      `${lineMarker(name!, format)}${style.paraPrefix}${style.paraSuffix ?? ''}` === '')
  );
}

/** The stop on a style of a layout's part that no sample or text shows. */
export const partStyleStop = (setting: SettingId, style: string, where: string): UnsupportedError =>
  settingStop(
    setting,
    `the style "${style}" on ${where}`,
    'In the section layout, take the style off that part, or give the part a style that writes no text',
  );

/**
 * Stops on the styles of a part whose sample holds more than one of a kind, where one of them
 * changes the text.
 */
export function checkSeveral({ several = [], setting }: LayoutStyle, format: StyledFormat): void {
  const changing = several.find((name) => changesText(name, format));
  if (changing !== undefined) {
    throw partStyleStop(setting, changing, 'one of several lines of a layout');
  }
}

/** Where a style starts, or ends. */
const styleEdge = (
  scope: 'paragraph' | 'character',
  name: string,
  closing: boolean,
): ResolvedNode => ({ kind: 'style', scope, name, closing, source: '', format: {} });

/** Whether a node shows text, so that the styles before it start or end before the paragraph's text. */
const showsText = (node: ResolvedNode) =>
  node.kind !== 'style' && !('text' in node && node.text === '');

/** Whether a node ends a paragraph style. */
const isEnd = (node: ResolvedNode) =>
  node.kind === 'style' && node.scope === 'paragraph' && node.closing;

/** Whether a node starts a paragraph style. */
const isStart = (node: ResolvedNode) =>
  node.kind === 'style' && node.scope === 'paragraph' && !node.closing;

/** A paragraph's nodes, those up to the end of a style from above, before its text, apart. */
function partedNodes({ nodes }: ResolvedParagraph): { lead: ResolvedNode[]; rest: ResolvedNode[] } {
  const first = nodes.findIndex(showsText);
  const before = first === -1 ? nodes : nodes.slice(0, first);
  const at = before.findLastIndex(isEnd) + 1;
  return { lead: nodes.slice(0, at), rest: nodes.slice(at) };
}

/**
 * Nodes with a character style on all that is in no character style of its own. The style stops
 * before a footnote and starts again after it, and the footnote's own text is in it too.
 */
function inCharacterStyle(
  nodes: readonly ResolvedNode[],
  name: string,
  open: boolean,
): { nodes: ResolvedNode[]; open: boolean } {
  const start = styleEdge('character', name, false);
  const end = styleEdge('character', name, true);
  const styled: ResolvedNode[] = open ? [] : [start];
  let own = open;
  for (const node of nodes) {
    if (node.kind === 'style' && node.scope === 'character') {
      styled.push(...(own ? [] : [end]), node, ...(node.closing ? [start] : []));
      own = !node.closing;
    } else if (node.kind === 'footnote' && !own) {
      const { nodes: content } = inCharacterStyle(node.content, name, false);
      styled.push(end, { ...node, content }, start);
    } else {
      styled.push(node);
    }
  }
  return { nodes: own ? styled : [...styled, end], open: own };
}

/** Whether nodes hold a comment that is a footnote. Its text is apart from the document's. */
const holdsLinkedNote = (nodes: readonly ResolvedNode[]) =>
  nodes.some((node) => node.kind === 'footnote' && node.linked === true);

/** Gives a document's paragraphs the styles that its layout puts text in, one after another. */
class Styler {
  private readonly paragraphStyle: NamedStyle | undefined;
  private readonly character: string | undefined;
  private readonly layout: LayoutStyle;
  /** Whether a paragraph style of the document's own is open. */
  private paragraphOpen = false;
  /** Whether a character style of the document's own is open. */
  private characterOpen = false;
  /** The last paragraph of the open stretch in the layout's paragraph style. */
  private stretch: ResolvedParagraph | undefined;

  constructor(
    layout: LayoutStyle,
    paragraphStyle: NamedStyle | undefined,
    character: string | undefined,
  ) {
    this.layout = layout;
    this.paragraphStyle = paragraphStyle;
    this.character = character;
  }

  /** The paragraphs in the styles. */
  style(paragraphs: readonly ResolvedParagraph[]): ResolvedParagraph[] {
    const styled = paragraphs.map((paragraph) => this.paragraph(paragraph));
    if (!this.layout.leavesOpen) {
      this.end();
    }
    return styled;
  }

  /** Ends the open stretch, after its last paragraph. */
  private end(): void {
    if (this.stretch && this.paragraphStyle) {
      this.stretch.nodes.push(styleEdge('paragraph', this.paragraphStyle.name, true));
    }
    this.stretch = undefined;
  }

  private paragraph(paragraph: ResolvedParagraph): ResolvedParagraph {
    if (paragraph.row) {
      return this.row(paragraph, paragraph.row);
    }
    const { lead, rest } = partedNodes(paragraph);
    // An end before the text is of a style from above, which this paragraph is not in.
    const own = (lead.length === 0 && this.paragraphOpen) || rest.some(isStart);
    const last = rest.findLast((node) => isStart(node) || isEnd(node));
    this.paragraphOpen = last ? isStart(last) : own;
    this.takeCharacters(lead);
    if (own) {
      this.end();
      this.takeCharacters(rest);
      return paragraph;
    }
    const nodes = this.characters(rest);
    const starts = this.paragraphStyle !== undefined && this.stretch === undefined;
    const start = starts ? [styleEdge('paragraph', this.paragraphStyle.name, false)] : [];
    this.stretch = { ...paragraph, nodes: [...lead, ...start, ...nodes] };
    return this.stretch;
  }

  /**
   * A row of a table, whose cells take the character style alone. A stretch in the paragraph style
   * goes on past the table, with nothing written in it.
   */
  private row(paragraph: ResolvedParagraph, row: NonNullable<ResolvedParagraph['row']>) {
    const cells = row.map((cell) => ({
      ...cell,
      paragraphs: cell.paragraphs.map((nodes) => {
        const own = this.paragraphOpen || nodes.some((node) => isStart(node) || isEnd(node));
        return own ? nodes : this.characters(nodes);
      }),
    }));
    return { ...paragraph, row: cells };
  }

  /** Nodes in the layout's character style. */
  private characters(nodes: readonly ResolvedNode[]): ResolvedNode[] {
    if (this.character === undefined) {
      return [...nodes];
    }
    if (holdsLinkedNote(nodes)) {
      throw partStyleStop(
        this.layout.setting,
        this.character,
        'text that holds a footnote in the inspector',
      );
    }
    const styled = inCharacterStyle(nodes, this.character, this.characterOpen);
    this.characterOpen = styled.open;
    return styled.nodes;
  }

  /** Takes nodes that keep their own styles, which can open or close a character style. */
  private takeCharacters(nodes: readonly ResolvedNode[]): void {
    for (const node of nodes) {
      if (node.kind === 'style' && node.scope === 'character') {
        this.characterOpen = !node.closing;
      }
    }
  }
}

/** A document's paragraphs in the styles of its layout, and the paragraph style for text in none. */
export interface StyledText {
  paragraphs: ResolvedParagraph[];
  /** The layout's paragraph style, where it writes nothing at the ends of a stretch. */
  textStyle?: NamedStyle;
}

/**
 * Gives a document's paragraphs the styles that its layout puts text in. A paragraph style goes
 * around each stretch of paragraphs in no style of their own, and a character style around each
 * stretch of text in none. A paragraph style that writes no prefix and no suffix goes on through
 * the whole text, tables too.
 *
 * @param paragraphs - The document's paragraphs.
 * @param layout - The styles, or none.
 * @param input - The compile, whose format holds the styles.
 */
export function inLayoutStyles(
  paragraphs: ResolvedParagraph[],
  layout: LayoutStyle | undefined,
  input: TextInput,
): StyledText {
  if (!layout) {
    return { paragraphs };
  }
  const { format } = input;
  checkSeveral(layout, format);
  const { paragraph, character } = layout;
  const textStyle = paragraph === undefined ? undefined : namedStyle(paragraph, input, 'paragraph');
  const hasEnds =
    textStyle !== undefined && `${textStyle.style.prefix}${textStyle.style.suffix}` !== '';
  const styled = new Styler(
    layout,
    hasEnds ? textStyle : undefined,
    changesText(character, format, 'character') ||
      styleNamed(format, character, 'character')?.rawMarkup
      ? character
      : undefined,
  ).style(paragraphs);
  return { paragraphs: styled, ...(textStyle && !hasEnds ? { textStyle } : {}) };
}

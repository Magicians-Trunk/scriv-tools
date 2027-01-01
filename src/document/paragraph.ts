import { typedOutput } from './typed-output.ts';
import { lookMarker } from './direct-look.ts';
import { ParagraphLooks } from './paragraph-looks.ts';
import type { DirectLook } from './direct-look.ts';
import type { ResolvedNode } from './resolve-markup.ts';
import { ends, includeEnd, insertAfter, isBlank, markup, text } from '../compile/output.ts';
import type { OutputNode } from '../compile/output.ts';
import type { IncludedText } from '../rtf/bound-marks.ts';
import { NO_WAY_PAST } from '../project/unsupported.ts';
import { settingStop } from '../compile/register/setting-stop.ts';
import { CONVERTED, remarkOf, styleAt } from './paragraph-shapers.ts';
import { framesStillOpen, showsWords } from './paragraph-frames.ts';
import type {
  BuiltParagraph,
  EndedRun,
  Frame,
  LookRun,
  ParagraphKind,
  RunNode,
} from './paragraph-frames.ts';
import {
  endMarkup,
  lineMarker,
  linePrefix,
  openedRun,
  openKeepsAsTyped,
  styledLook,
} from './paragraph-styles.ts';
import type { NamedStyle, OpenStyles, StyleEnvironment } from './paragraph-styles.ts';

/**
 * Builds a paragraph's output, where `open` styles carry on from the paragraph before. A paragraph
 * style that ends in a list item with no text holds the item, and does not end above it.
 */
export function buildParagraph(
  nodes: ResolvedNode[],
  open: OpenStyles,
  environment: StyleEnvironment,
  kind: ParagraphKind = {},
): BuiltParagraph {
  return new Paragraph({ ...open }, environment).build(nodes, kind);
}

/** One paragraph's output, as the build visits its nodes. */
class Paragraph {
  /** The styles open as the paragraph goes, and after it. */
  private readonly open: OpenStyles;
  private readonly environment: StyleEnvironment;
  private readonly suffixesBefore: OutputNode[] = [];
  private readonly leftAsWritten: string[] = [];
  private readonly root: OutputNode[] = [];
  private readonly frames: Frame[] = [{ kind: 'paragraph', children: this.root }];
  private atStart = true;
  /** Whether the next text starts a line of the Markdown. */
  private startsLine = true;
  /** Whether the spaces at the paragraph's start go, as Scrivener's conversion of rich text cuts them. */
  private cutsLead = false;
  /** The paragraph style the line starts in. */
  private lineStyle: NamedStyle | undefined;
  private openedPrefix: OutputNode | undefined;
  /** A paragraph style opened before any text, and its prefix. */
  private start: { style: NamedStyle; prefix: OutputNode } | undefined;
  private ended: EndedRun | undefined;
  /** The paragraph style that ended after the text, and its suffix. */
  private closed: { style: NamedStyle | undefined; suffix: OutputNode } | undefined;
  private look: LookRun | undefined;
  /** The looks of the runs that write marks, and of the text with looks of its own. */
  private readonly looks: ParagraphLooks;
  /** The include that the text in hand is of. */
  private including: IncludedText | undefined;
  /** Whether it has no text at all, and whether that is a list item with a mark alone. */
  private isEmpty = false;
  private holdsMark = false;

  constructor(open: OpenStyles, environment: StyleEnvironment) {
    this.open = open;
    this.environment = environment;
    this.looks = new ParagraphLooks(environment);
  }

  build(nodes: ResolvedNode[], { isLine = true, isItem = false }: ParagraphKind): BuiltParagraph {
    this.isEmpty = nodes.every(({ kind }) => kind === 'style');
    this.holdsMark = isItem && this.isEmpty;
    this.cutsLead = this.environment.richText !== undefined && nodes.some(showsWords);
    if (this.open.character) {
      this.openRun(this.open.character);
    }
    nodes.forEach((node) => this.visit(node));
    if (this.atStart) {
      this.lineStyle = this.open.paragraph;
    }
    const { root, lineStyle } = this;
    this.looks.join(root, lineStyle);
    if (!isBlank(root) && lineStyle) {
      // The style's paragraph prefix follows its own prefix, where the style opens here, and
      // MultiMarkdown's line markers (`> `, a tab) come first of all.
      const prefix = linePrefix(lineStyle, this.environment, this.isEmpty);
      const isIn = lineStyle === this.start?.style && insertAfter(root, this.start.prefix, prefix);
      if (!isIn) {
        root.unshift(prefix);
      }
      if (isLine) {
        root.unshift(markup(lineMarker(lineStyle.name, this.environment.format)));
      }
      // The style's own suffix, where the style ends here, goes after its paragraph suffix.
      const paraSuffix = endMarkup('paraSuffix', lineStyle, this.environment);
      const end = this.closed?.style === lineStyle ? root.indexOf(this.closed.suffix) : -1;
      root.splice(end === -1 ? root.length : end, 0, paraSuffix);
    }
    return {
      nodes: root,
      deleted: lineStyle?.style.deleteText === true,
      open: this.open,
      suffixesBefore: this.suffixesBefore,
      leftAsWritten: this.leftAsWritten,
      ...(lineStyle && { style: lineStyle.name, named: lineStyle }),
      ...(this.openedPrefix && { openedPrefix: this.openedPrefix }),
    };
  }

  private top(): Frame {
    return this.frames.at(-1)!;
  }

  private add(node: OutputNode): void {
    this.look = undefined;
    this.place(node);
  }

  /** Writes a node where output goes, and leaves any bold or italic run able to run on. */
  private place(node: OutputNode): void {
    this.ended = undefined;
    this.top().children.push(node);
  }

  private openRun(style: NamedStyle): void {
    const { ended } = this;
    const resumes = ended?.style.name === style.name && ended.frame === this.top();
    const { paragraph } = this.open;
    const run =
      resumes && !ended.deleted ? ended.run : openedRun(style, paragraph, this.environment);
    if (resumes && ended.deleted) {
      const siblings = ended.frame.children;
      siblings.splice(siblings.indexOf(ended.run), 1);
      run.children.push(ended.run);
    }
    // The run of a style that deletes writes nothing, so the run before it is still the last one.
    if (style.style.deleteText) {
      this.top().children.push(run);
    } else if (run !== ended?.run) {
      this.add(run);
    }
    this.looks.noteRun(run, style.name);
    this.frames.push({ kind: 'run', children: run.children, run, style });
  }

  private closeRun(): void {
    const frame = this.top();
    if (frame.kind !== 'run') {
      return;
    }
    this.frames.pop();
    const { run, style } = frame;
    if (style.style.deleteText) {
      return;
    }
    this.ended = { run, style, frame: this.top(), deleted: false };
  }

  /** Adds a node, between the ends of struck-through text where it is struck through. */
  private visit(node: ResolvedNode): void {
    this.looks.visit(node, this.top().children, this.open, () => this.visitPlain(node));
  }

  private visitPlain(node: ResolvedNode): void {
    const look = node.kind === 'text' ? styledLook(node.look, this.open) : undefined;
    if (node.kind === 'text' && look) {
      this.addConverted(node.text, look);
    } else if (node.kind === 'text' && (node.image || node.imageFile || node.imageAddress)) {
      this.addText(node.text, node);
    } else if (node.kind === 'text' && node.placeholder) {
      // It is typed text for as long as the compile leaves it as written.
      this.addConverted(node.text, { bold: false, italic: false });
    } else if (node.kind === 'text') {
      this.addText(node.text, undefined, node.written);
    } else if (node.kind === 'bound' || node.kind === 'edge') {
      this.addText(node.text, node);
    } else if (node.kind === 'footnote') {
      this.addFootnote(node.content, node.linked);
    } else if (node.kind === 'remark') {
      this.addRemark(node);
    } else if (node.kind === 'included') {
      this.addIncluded(node.content, node.of);
    } else if (node.kind === 'include') {
      throw settingStop(
        'placeholders-pages/include-linked',
        'an included document inside a footnote or link',
        NO_WAY_PAST,
      );
    } else if (node.scope === 'character') {
      // An ending that does not name the open character style goes out as it is.
      if (node.closing && this.open.character?.name !== node.name) {
        this.leftAsWritten.push(node.source);
        this.addText(node.source);
        return;
      }
      const opened = styleAt(node, this.environment);
      this.closeRun();
      if (!node.closing) {
        this.openRun(opened);
      }
      this.open.character = node.closing ? undefined : opened;
    } else if (node.closing) {
      this.closeParagraphStyle(styleAt(node, this.environment));
    } else {
      this.openParagraphStyle(styleAt(node, this.environment));
    }
  }

  /**
   * Adds the document's text. Text that describes another item, or ends a link to one, keeps
   * that item with it.
   */
  private addText(
    segment: string,
    marked?: Extract<OutputNode, { kind: 'text' | 'bound' | 'edge' }>,
    written?: true,
  ): void {
    // A plain link's empty ends take no place in the line, but mark where its text is.
    if (marked?.kind === 'edge' && marked.plain) {
      if (!this.deletes()) {
        this.add(marked);
      }
      return;
    }
    if (!this.takesText(segment)) {
      return;
    }
    this.add(marked ?? (written ? { kind: 'text', text: segment, written } : text(segment)));
  }

  /** Text starts the line if nothing did. False when there is none, or a style deletes it. */
  private takesText(segment: string): boolean {
    if (segment === '') {
      return false;
    }
    if (this.atStart) {
      this.lineStyle = this.open.paragraph;
    }
    this.atStart = false;
    if (this.deletes()) {
      if (this.ended) {
        this.ended.deleted = true;
      }
      return false;
    }
    if (this.startsLine && this.environment.richText?.escape) {
      this.top().children.push({ kind: 'line-start', text: '' });
    }
    this.startsLine = false;
    return true;
  }

  /** Whether an open style deletes its text. */
  private deletes(): boolean {
    const { paragraph, character } = this.open;
    return paragraph?.style.deleteText === true || character?.style.deleteText === true;
  }

  /**
   * The document's text, converted from rich text to MultiMarkdown: its punctuation escaped when
   * the option says, and bold and italic between their markers, with whitespace outside them.
   */
  private addConverted(typed: string, look: DirectLook): void {
    if (openKeepsAsTyped(this.open, this.environment.format)) {
      this.addText(typed);
      return;
    }
    const segment = this.cutsLead && this.atStart ? typed.trimStart() : typed;
    if (segment.trim() !== '') {
      for (const setting of look.leftOut ?? []) {
        this.environment.leftOut?.add(setting);
      }
    }
    const marker = lookMarker(look);
    if (marker === '') {
      if (this.takesText(segment)) {
        this.add(typedOutput(this.environment.richText, segment));
      }
      return;
    }
    if (!this.takesText(segment)) {
      return;
    }
    const { lead, core, trail } = ends(segment);
    const children = this.top().children;
    const last = this.look;
    const runsOn =
      last?.marker === marker &&
      last.run.look?.setting === look.given?.setting &&
      children.at(-1) === (last.trail ?? last.run);
    if (runsOn && core === '') {
      if (last.trail) {
        last.trail.text += lead;
      } else {
        this.placeTrail(last, lead);
      }
      return;
    }
    if (runsOn) {
      if (last.trail) {
        last.run.children.push(children.pop()!);
      }
      last.run.children.push(...(lead ? [text(lead)] : []));
      last.run.children.push(typedOutput(this.environment.richText, core));
      delete last.trail;
      if (trail) {
        this.placeTrail(last, trail);
      }
      return;
    }
    if (core === '') {
      this.add(text(segment));
      return;
    }
    if (lead) {
      this.add(text(lead));
    }
    // Bold or italics that a layout or a style gives get their marks once the text is final.
    const run: RunNode = look.given
      ? { kind: 'run', open: '', close: '', children: [], look: { marker, ...look.given } }
      : { kind: 'run', open: marker, close: marker, children: [] };
    if (this.environment.keepsShapers) {
      run.shapers = CONVERTED;
    }
    run.children.push(typedOutput(this.environment.richText, core));
    this.add(run);
    this.look = { marker, run };
    if (trail) {
      this.placeTrail(this.look, trail);
    }
  }

  /** Whitespace after a bold or italic run, outside its markers, which may yet run on. */
  private placeTrail(look: LookRun, whitespace: string): void {
    look.trail = { kind: 'text', text: whitespace };
    this.place(look.trail);
  }

  /**
   * A footnote's text takes the character style open where it starts, and a character style can
   * start or end inside it.
   */
  private addFootnote(content: ResolvedNode[], linked?: true): void {
    const children = includeEnd(this.including, 'open');
    const note: OutputNode = { kind: 'footnote', children, ...(linked ? { linked } : {}) };
    this.add(note);
    const { startsLine } = this;
    this.startsLine = true;
    const depth = this.frames.push({ kind: 'footnote', children });
    if (this.open.character) {
      this.openRun(this.open.character);
    }
    content.forEach((node) => this.visit(node));
    this.looks.join(children, this.lineStyle);
    children.push(...includeEnd(this.including, 'close'));
    this.frames.length = depth - 1;
    this.startsLine = startsLine;
    const { character } = this.open;
    if (character && this.top().kind !== 'run') {
      this.openRun(character);
    }
    if (!character) {
      this.closeRun();
    }
  }

  /** A comment or an annotation, whose text is in the styles that are open around it. */
  private addRemark(remark: Extract<ResolvedNode, { kind: 'remark' }>): void {
    const children: OutputNode[] = [];
    const depth = this.frames.push({ ...this.top(), children });
    remark.content.forEach((node) => this.visit(node));
    this.frames.length = depth - 1;
    this.looks.join(children, this.lineStyle);
    if (!isBlank(children)) {
      this.add(remarkOf(children, remark, this.environment));
    }
  }

  /** Included text keeps its own styles: the styles open around it are open again after it. */
  private addIncluded(content: ResolvedNode[], of: IncludedText | undefined): void {
    const { character, paragraph } = this.open;
    const { including } = this;
    const before = [...this.frames];
    this.including = of ?? including;
    this.top().children.push(...includeEnd(this.including, 'open'));
    content.forEach((node) => this.visit(node));
    this.top().children.push(...includeEnd(this.including, 'close'));
    this.including = including;
    this.frames.length = framesStillOpen(before, this.frames);
    this.open.character = character;
    this.open.paragraph = paragraph;
    if (character && this.top().kind !== 'run') {
      this.openRun(character);
    }
  }

  private closeParagraphStyle(ended: NamedStyle): void {
    const suffix = endMarkup('suffix', ended, this.environment);
    if (this.atStart && (this.holdsMark || (this.isEmpty && this.openedPrefix))) {
      this.lineStyle = this.open.paragraph;
      this.atStart = false;
    }
    if (this.atStart) {
      this.suffixesBefore.push(suffix);
    } else {
      this.add(suffix);
      this.closed = { style: this.open.paragraph, suffix };
    }
    this.open.paragraph = this.environment.textStyle;
  }

  private openParagraphStyle(opened: NamedStyle): void {
    const prefix = endMarkup('prefix', opened, this.environment);
    // A style that sets no character attributes opens before any character style that opened at
    // the start of the paragraph.
    if (this.atStart && opened.style.paragraphOnly) {
      this.root.unshift(prefix);
    } else {
      this.add(prefix);
    }
    this.open.paragraph = opened;
    if (this.atStart) {
      this.start = { style: opened, prefix };
    }
    if (opened.style.prefix) {
      this.openedPrefix = prefix;
    }
  }
}

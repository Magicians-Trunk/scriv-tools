/**
 * The reader of a paragraph's markup from its runs of formatted text: Scrivener's markup, which
 * the RTF stores as literal text, read into nodes, each with its own character formatting.
 */
import { LINE_BREAK } from './rich-text.ts';
import type { CharacterFormat, Run } from './rich-text.ts';
import { readPlaceholders } from '../compile/placeholder-syntax.ts';
import { hyperlinkTarget, linkTarget } from './link-target.ts';
import type { Formatted, MarkupNode, SpanNode } from './markup.ts';

/** A text's placeholders as nodes, the text between them as text, all in `format`. */
function withPlaceholders(text: string, format: CharacterFormat): MarkupNode[] {
  return readPlaceholders(text).map((part) => ({ ...part, format }));
}

type SpanKind = SpanNode['kind'];

/**
 * Scrivener's markup tokens. Style markers name a paragraph (`Ps`) or character (`Cs`) style.
 * Heading (`H`) and keep-with-next markers carry nothing a MultiMarkdown compile uses. An
 * annotation's opening runs through its colour to `\text=`. A linked image gives its size, then
 * its path.
 */
/** Text that is nothing but character style markers. */
const CHARACTER_MARKERS = /^(?:<!?\$Scr_Cs::\d+>)+$/;

const TOKEN = new RegExp(
  [
    String.raw`<(?<closing>!?)\$Scr_(?<scope>Ps|Cs)::(?<index>\d+)>`,
    String.raw`<!?\$Scr_H::\d+>`,
    String.raw`<!?\$ScrKeepWithNext>`,
    String.raw`\{\\Scrv_(?<opening>fn|ps)=`,
    String.raw`\{\\Scrv_(?<annotation>annot) [\s\S]*?\\text=`,
    String.raw`\\end_Scrv_(?<ending>fn|annot|ps)\}`,
    String.raw`\{\$SCRImageLink\[[^\]]*\]=(?<image>[^}]*)\}`,
  ].join('|'),
  'g',
);

const SPANS: Record<string, SpanKind> = { fn: 'footnote', annot: 'annotation', ps: 'preserved' };

/** A span in the read: how it opened, and `open` when its opening is in this paragraph. */
interface OpenSpan {
  kind: SpanKind;
  opening: string;
  open?: Formatted;
}

interface Frame {
  span?: OpenSpan;
  nodes: MarkupNode[];
  /** Inside an annotation, where markup stays as typed. */
  literal: boolean;
}

/** A span's node, from its frame's text and its ends. */
function spanNode({ kind, opening, open }: OpenSpan, content: MarkupNode[], close?: Formatted) {
  const ends = { content, ...(open ? { open } : {}), ...(close ? { close } : {}) };
  return kind === 'annotation' ? { kind, opening, ...ends } : { kind, ...ends };
}

/**
 * Reads a paragraph's markup. Inside an annotation, Scrivener's markup stays as typed. Text
 * keeps its formatting, run by run. Markup takes that of the characters around it.
 */
export function parseMarkup(runs: Run[]): MarkupNode[] {
  return splitPlaceholders(new MarkupReader(false).read(runs));
}

/** Reads a document's paragraphs' markup: a span still open where one ends goes on in the next. */
export function parseParagraphs(paragraphs: Run[][]): MarkupNode[][] {
  let open: OpenSpan[] = [];
  return paragraphs.map((runs) => {
    const reader = new MarkupReader(false, open);
    const nodes = splitPlaceholders(reader.read(runs));
    open = reader.left;
    return nodes;
  });
}

/** Reads markup from formatted text, one paragraph (or one link's text) at a time. */
class MarkupReader {
  private readonly frames: Frame[];
  /** The text since the last link or line break, and the formatting of each of its characters. */
  private pending = '';
  private formats: CharacterFormat[] = [];

  /** The spans still open at the end of what the reader read, outermost first. */
  left: OpenSpan[] = [];

  /** `literal`: inside an annotation. `going`: the spans still open from the paragraph before. */
  constructor(literal: boolean, going: OpenSpan[] = []) {
    this.frames = [{ nodes: [], literal }];
    for (const { kind, opening } of going) {
      this.openSpan({ kind, opening });
    }
  }

  private openSpan(span: OpenSpan): void {
    const literal = this.top().literal || span.kind === 'annotation';
    this.frames.push({ span, nodes: [], literal });
  }

  /** Reads runs. A hyperlink field's runs are a link, read as its text, unless `inLink`. */
  read(runs: Run[], inLink = false): MarkupNode[] {
    let index = 0;
    while (index < runs.length) {
      const { field } = runs[index]!.format;
      const target = field === undefined || inLink ? undefined : hyperlinkTarget(field);
      if (target === undefined) {
        this.addRun(runs[index]!);
        index += 1;
        continue;
      }
      // Character style markers between two of its fields are inside it: Scrivener reads them as
      // styles, so the fields join into one link.
      let end = index + 1;
      for (let next = end; next < runs.length; next += 1) {
        const run = runs[next]!;
        if (run.format.field === field) {
          end = next + 1;
        } else if (run.format.field !== undefined || !CHARACTER_MARKERS.test(run.text)) {
          break;
        }
      }
      this.scan();
      const content = new MarkupReader(this.top().literal).read(runs.slice(index, end), true);
      this.add({ kind: 'link', target: linkTarget(target), content });
      index = end;
    }
    this.scan();
    return this.endSpans();
  }

  /** What the reader read, with each span still open a part that goes on past it. */
  private endSpans(): MarkupNode[] {
    this.left = this.frames.flatMap(({ span }) => (span ? [span] : []));
    while (this.frames.length > 1) {
      const { span, nodes } = this.frames.pop()!;
      this.add(spanNode(span!, nodes));
    }
    return this.top().nodes;
  }

  private top(): Frame {
    return this.frames.at(-1)!;
  }

  private add(node: MarkupNode): void {
    this.top().nodes.push(node);
  }

  /** A run's text joins the pending text. A line break ends it. */
  private addRun({ text, format: { picture, ...format } }: Run): void {
    if (picture) {
      this.scan();
      for (let at = 0; at < text.length; at += 1) {
        this.add({ kind: 'picture', picture, format });
      }
      return;
    }
    text.split(LINE_BREAK).forEach((piece, index) => {
      if (index > 0) {
        this.scan();
        this.add({ kind: 'break', format });
      }
      this.pending += piece;
      for (let at = 0; at < piece.length; at += 1) {
        this.formats.push(format);
      }
    });
  }

  /** Reads the pending text's markup, and the text between it. */
  private scan(): void {
    let last = 0;
    for (const match of this.pending.matchAll(TOKEN)) {
      this.addText(last, match.index);
      last = match.index + match[0].length;
      this.token(match);
    }
    this.addText(last, this.pending.length);
    this.pending = '';
    this.formats = [];
  }

  /** One piece of Scrivener's markup. */
  private token(match: RegExpExecArray): void {
    const [whole] = match;
    const end = match.index + whole.length;
    const written = this.formatted(match.index, end);
    const { closing, scope, index, ending, image } = match.groups!;
    const opening = match.groups!.opening ?? match.groups!.annotation;
    const span = this.top().span;
    if (ending !== undefined) {
      const kind = SPANS[ending]!;
      if (span?.kind !== kind) {
        this.addText(match.index, end);
        return;
      }
      const { nodes } = this.frames.pop()!;
      this.add(spanNode(span, nodes, written));
    } else if (this.top().literal) {
      this.addText(match.index, end);
    } else if (opening !== undefined) {
      this.openSpan({ kind: SPANS[opening]!, opening: whole, open: written });
    } else if (image !== undefined) {
      this.add({ kind: 'image', path: image, source: whole, ...written });
    } else if (scope !== undefined) {
      this.add({
        kind: 'style',
        scope: scope === 'Ps' ? 'paragraph' : 'character',
        index: Number(index),
        closing: closing === '!',
        source: whole,
        ...written,
      });
    } else {
      this.add({ kind: 'tag', source: whole, ...written });
    }
  }

  /** The pending text from `start` to `end`, a node for each run of one formatting. */
  private addText(start: number, end: number): void {
    const { formats } = this;
    let from = start;
    for (let at = start + 1; at <= end; at += 1) {
      if (at < end && formats[at] === formats[from]) {
        continue;
      }
      const text = this.pending.slice(from, at);
      const last = this.top().nodes.at(-1);
      if (last?.kind === 'text' && last.format === formats[from]) {
        last.text += text;
      } else {
        this.add({ kind: 'text', text, format: formats[from]! });
      }
      from = at;
    }
  }

  /** The formatting of the pending characters from `start` to `end`. */
  private formatted(start: number, end: number): Formatted {
    const mixed: { length: number; format: CharacterFormat }[] = [];
    for (let at = start; at < end; at += 1) {
      const last = mixed.at(-1);
      if (last && last.format === this.formats[at]) {
        last.length += 1;
      } else {
        mixed.push({ length: 1, format: this.formats[at]! });
      }
    }
    const [first, ...rest] = mixed;
    return rest.length === 0 ? { format: first!.format } : { format: first!.format, mixed };
  }
}

/** A node with each placeholder in its text as a node of its own. */
function splitNodePlaceholders(node: MarkupNode): MarkupNode[] {
  if (node.kind === 'text') {
    return withPlaceholders(node.text, node.format);
  }
  if ('content' in node) {
    return [{ ...node, content: splitPlaceholders(node.content) }];
  }
  return [node];
}

/** Markup with each text's placeholders as nodes of their own, in the text's formatting. */
function splitPlaceholders(nodes: MarkupNode[]): MarkupNode[] {
  return nodes.flatMap(splitNodePlaceholders);
}

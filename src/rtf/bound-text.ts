import type { EscapedMarks } from './markdown-escapes.ts';
import { ofKind } from './bound-marks.ts';
import { linkEnd } from './written-links.ts';
import type { LinkWriter } from './written-links.ts';
import type {
  Cased,
  Deferred,
  HeadingPart,
  LinkEdge,
  ListLine,
  Mark,
  NoteMarker,
  Section,
  Source,
  Trimmed,
  Typed,
  WholeMark,
} from './bound-marks.ts';
import type { Heading } from './heading-text.ts';
import {
  casedKept,
  editedText,
  isLost,
  KEEPS_PLACE,
  landedAt,
  marksAdded,
  partsPut,
  typedKept,
  trimEdits,
} from './bound-edits.ts';
import { headingFrom } from './heading-text.ts';
import { unmarkedText } from './look-markers.ts';
import { marksOf } from './mark-index.ts';
import type { Edit, Part } from './bound-edits.ts';

/**
 * Compiled text with its marks: the ranges bound to other binder items, text written trimmed,
 * and list lines.
 * Scrivener runs replacements and placeholders over rich text, links and tables and all, and only
 * then writes MultiMarkdown tables. So the compile keeps these marks on the text until the end,
 * and moves them with every edit as Scrivener's text attributes move.
 */
export class BoundText {
  /** The compiled text. */
  readonly text: string;
  /** Its marks, each on a range of `text`. */
  readonly marks: readonly Mark[];

  constructor(text = '', marks: readonly Mark[] = []) {
    this.text = text;
    this.marks = marks;
  }

  /**
   * Text with no marks.
   *
   * @example
   * ```ts
   * BoundText.join([BoundText.of('Chapter '), BoundText.bound('One', 'item-id')]);
   * ```
   */
  static of(text: string): BoundText {
    return new BoundText(text);
  }

  /** Text bound, all of it, to `item`. */
  static bound(text: string, item: string): BoundText {
    return new BoundText(
      text,
      text === '' ? [] : [{ kind: 'binding', start: 0, end: text.length, item }],
    );
  }

  /** Text that Scrivener writes trimmed at `side` once it is final. */
  static trimmed(content: string | BoundText, side: Trimmed['trim']): BoundText {
    const bound = typeof content === 'string' ? BoundText.of(content) : content;
    const mark: Trimmed = { kind: 'trimmed', start: 0, end: bound.text.length, trim: side };
    return new BoundText(bound.text, [...bound.marks, mark]);
  }

  /** A list line. */
  static listLine(line: BoundText): BoundText {
    const mark: ListLine = { kind: 'list', start: 0, end: line.text.length };
    return new BoundText(line.text, [...line.marks, mark]);
  }

  /** Text a document holds. */
  static own(text: string | BoundText): BoundText {
    const { text: value, marks } = typeof text === 'string' ? BoundText.of(text) : text;
    return new BoundText(value, [...marks, { kind: 'own', start: 0, end: value.length }]);
  }

  /** Typed text, whose marks the compile escapes once its text steps ran. */
  static typed(text: string, escaped: EscapedMarks = 'all'): BoundText {
    return new BoundText(text, [{ kind: 'typed', start: 0, end: text.length, escaped }]);
  }

  /** The place where the text of a line starts. */
  static lineStart(): BoundText {
    return new BoundText('', [{ kind: 'line-start', start: 0, end: 0 }]);
  }

  /** A paragraph's compiled form, which keeps its place even with no text. */
  static source(
    content: BoundText,
    item: string,
    paragraph: number,
    facts: Pick<Source, 'runsIn' | 'isRaw'> = {},
  ): BoundText {
    const place = { start: 0, end: content.text.length };
    const mark: Source = { kind: 'source', ...place, item, paragraph, ...facts };
    return new BoundText(content.text, [...content.marks, mark]);
  }

  /** Compiled text that is `item`'s, which keeps its place even with no text. */
  static section(content: BoundText, item: string): BoundText {
    const mark: Section = { kind: 'section', start: 0, end: content.text.length, item };
    return new BoundText(content.text, [...content.marks, mark]);
  }

  /** A footnote's marker. */
  static noteMarker(marker: string): BoundText {
    const mark: NoteMarker = { kind: 'note', start: 0, end: marker.length };
    return new BoundText(marker, [mark]);
  }

  /** One end of a document link to `item`. */
  static linkEdge(text: string, link: string, edge: LinkEdge['edge'], plain?: true): BoundText {
    const mark: LinkEdge = { kind: 'link', start: 0, end: text.length, link, edge };
    return new BoundText(text, [{ ...mark, ...(plain ? { plain } : {}) }]);
  }

  /** Part of the heading of section `item`. */
  static headingPart(
    content: BoundText,
    item: string,
    part: HeadingPart['part'],
    { letters, outside }: Pick<HeadingPart, 'letters' | 'outside'> = {},
  ): BoundText {
    const mark: HeadingPart = {
      kind: 'heading',
      start: 0,
      end: content.text.length,
      heading: item,
      part,
      ...(letters ? { letters } : {}),
      ...(outside ? { outside } : {}),
    };
    return new BoundText(content.text, [...content.marks, mark]);
  }

  /** Text whose placeholders wait for the replacements. */
  static deferred(text: string): BoundText {
    const mark: Deferred = { kind: 'deferred', start: 0, end: text.length };
    return new BoundText(text, [mark]);
  }

  /** The parts one after another, with `separator` between them. */
  static join(parts: readonly (string | BoundText)[], separator = ''): BoundText {
    let text = '';
    const marks: Mark[] = [];
    parts.forEach((part, index) => {
      if (index > 0) {
        text += separator;
      }
      const bound = typeof part === 'string' ? BoundText.of(part) : part;
      const offset = text.length;
      for (const mark of bound.marks) {
        marks.push({ ...mark, start: mark.start + offset, end: mark.end + offset });
      }
      text += bound.text;
    });
    return new BoundText(text, marks);
  }

  /** Text that one mark covers whole, such as a footnote's definition. */
  static marked(content: string | BoundText, mark: WholeMark): BoundText {
    const { text, marks } = typeof content === 'string' ? BoundText.of(content) : content;
    return new BoundText(text, [...marks, { ...mark, start: 0, end: text.length }]);
  }

  /**
   * Replaces each match of the global `pattern` with what `replacer` returns. A `how` with
   * `replaces` has each text it writes keep what it replaced, so that it can run back. A replacer
   * that gives parts of the match says where each is in the match, so that they stay typed text.
   */
  replace(
    pattern: RegExp,
    replacer: (match: RegExpExecArray) => string | readonly Part[],
    how: Pick<Edit, 'replaces' | 'staysTyped' | 'by'> = {},
  ): BoundText {
    const cased = () => marksOf(this).of('cased');
    const edits = [...this.text.matchAll(pattern)].map((match): Edit => {
      const put = replacer(match);
      const range = { start: match.index, end: match.index + match[0].length };
      const { uncased, ...edit } = typeof put === 'string' ? { text: put } : partsPut(put);
      return {
        ...range,
        ...edit,
        ...(uncased !== undefined && cased().touching(range).length > 0 ? { uncased } : {}),
        ...how,
      };
    });
    return this.edit(edits);
  }

  /**
   * Makes the edits, which must be in order and must not overlap. Marks work as Scrivener's text
   * attributes do: text left alone keeps its own, and an edit's text takes those of the first
   * character it replaces.
   */
  edit(edits: readonly Edit[]): BoundText {
    if (edits.length === 0) {
      return this;
    }
    const { text, placed, firstEndingAfter, moved } = editedText(this.text, edits);
    const marks = this.marks.flatMap((mark): Mark[] => {
      const keptOf = (kept: Typed | Cased) =>
        typedKept(kept, edits, placed, firstEndingAfter(kept.start), moved);
      if (mark.kind === 'typed') {
        return keptOf(mark);
      }
      if (mark.kind === 'cased') {
        return casedKept(mark, keptOf);
      }
      if (isLost(mark, edits, firstEndingAfter)) {
        return [];
      }
      let start: number | undefined;
      let end = 0;
      const take = (from: number, to: number) => {
        if (from >= to) {
          return;
        }
        start ??= from;
        end = to;
      };
      let cursor = mark.start;
      // An empty mark's place is its end too, so an edit put in there can belong to it.
      const first = firstEndingAfter(mark.start === mark.end ? mark.start - 1 : mark.start);
      for (let index = first; index < edits.length; index += 1) {
        const edit = edits[index]!;
        const atSectionEnd = edit.inSection && mark.kind === 'section' && edit.start === mark.end;
        if (edit.start >= mark.end && !atSectionEnd) {
          break;
        }
        if (cursor < edit.start) {
          take(moved(cursor), moved(cursor) + edit.start - cursor);
        }
        if (edit.start >= mark.start) {
          take(placed[index]!, placed[index]! + edit.text.length);
        }
        cursor = Math.max(cursor, edit.end);
      }
      if (cursor < mark.end) {
        take(moved(cursor), moved(cursor) + mark.end - cursor);
      }
      // Such a mark still has its place in the text with no text of its own.
      if (KEEPS_PLACE.has(mark.kind) && mark.start === mark.end && start === undefined) {
        return [landedAt(mark, edits, placed, firstEndingAfter(mark.start), moved)];
      }
      return start === undefined ? [] : [{ ...mark, start, end }];
    });
    return new BoundText(text, [...marks, ...marksAdded(this, edits, placed)]);
  }

  /** The text of each item's sections, in order, by the item's binder ID. */
  sections(): Map<string, string[]> {
    const sections = new Map<string, string[]>();
    const ordered = this.marks.filter(ofKind('section')).toSorted((a, b) => a.start - b.start);
    for (const { item, start, end } of ordered) {
      sections.set(item, [...(sections.get(item) ?? []), this.text.slice(start, end)]);
    }
    return sections;
  }

  /** The item bound to the whole range from `start` to `end`, if one is. */
  itemAt(start: number, end: number): string | undefined {
    const binding = this.marks
      .filter(ofKind('binding'))
      .find((mark) => mark.start <= start && end <= mark.end);
    return binding?.item;
  }

  /** Whether a binding covers part of the range from `start` to `end`, but not all of it. */
  isPartlyBound(start: number, end: number): boolean {
    return (
      this.itemAt(start, end) === undefined &&
      this.marks.some((mark) => mark.kind === 'binding' && mark.start < end && start < mark.end)
    );
  }

  /**
   * The letter case of the title prefix or suffix that holds the whole range from `start` to
   * `end`. The layout writes the title itself in its case, so the title's placeholders keep
   * theirs.
   */
  lettersAt(start: number, end: number): HeadingPart['letters'] {
    return this.marks
      .filter(ofKind('heading'))
      .find((mark) => mark.part !== 'title' && mark.start <= start && end <= mark.end)?.letters;
  }

  /** Whether the whole range from `start` to `end` waits for the replacements. */
  isDeferred(start: number, end: number): boolean {
    return this.marks.some(
      (mark) => mark.kind === 'deferred' && mark.start <= start && end <= mark.end,
    );
  }

  /**
   * When the text ends with a list, the line breaks after the list's last line. Nothing when
   * other text follows it.
   */
  breaksAfterList(): number | undefined {
    const lists = this.marks.filter(ofKind('list'));
    const end = Math.max(-1, ...lists.map((mark) => mark.end));
    const after = this.text.slice(Math.max(end, 0));
    return end >= 0 && after === '\n'.repeat(after.length) ? after.length : undefined;
  }

  /** Whether the text starts with a list. */
  startsWithList(): boolean {
    return this.marks.some((mark) => mark.kind === 'list' && mark.start === 0);
  }

  /** Each section's heading, by the section's binder ID. */
  headings(): Map<string, Heading> {
    const marks = Map.groupBy(this.marks.filter(ofKind('heading')), (mark) => mark.heading);
    return new Map([...marks].map(([id, parts]) => [id, headingFrom(this, parts)]));
  }

  /** The item whose text, layout or footnote holds a place. */
  private sectionAt(start: number): string {
    return marksOf(this)
      .of('section')
      .touching({ start, end: start + 1 })[0]!.item;
  }

  /** Writes each document link as `write` has it. */
  writeLinks(write: LinkWriter): BoundText {
    const edges = this.marks.filter(ofKind('link')).toSorted((a, b) => a.start - b.start);
    const edits: Edit[] = [];
    for (let index = 0; index + 1 < edges.length; index += 2) {
      const open = edges[index]!;
      const close = edges[index + 1]!;
      const text = unmarkedText(this, open.end, close.start);
      const written = write(open.link, text, open.plain === true, () => this.sectionAt(open.start));
      if (open.plain) {
        if (written && written.text !== text) {
          edits.push({ start: open.end, end: close.start, text: written.text });
        }
        continue;
      }
      const isPlain = !written || 'plain' in written;
      if (isPlain) {
        edits.push({ start: open.start, end: open.end, text: '' });
      }
      if (written && written.text !== text) {
        edits.push({ start: open.end, end: close.start, text: written.text });
      }
      edits.push({ start: close.start, end: close.end, text: isPlain ? '' : linkEnd(written) });
    }
    return this.edit(edits);
  }

  /** The text without the layout's: the document's own. */
  ownText(): string {
    const layout = this.marks.filter(ofKind('deferred')).toSorted((a, b) => a.start - b.start);
    let own = '';
    let last = 0;
    for (const { start, end } of layout) {
      own += this.text.slice(last, Math.max(last, start));
      last = Math.max(last, end);
    }
    return own + this.text.slice(last);
  }

  /** Where the text's last paragraph starts, layout text at its end aside. */
  lastParagraphStart(): number {
    const layout = this.marks.find(
      (mark) => mark.kind === 'deferred' && mark.end === this.text.length && mark.start < mark.end,
    );
    const end = layout ? layout.start : this.text.length;
    return this.text.lastIndexOf('\n', end - 1) + 1;
  }

  /** Whether the project holds how many line breaks end the text. */
  holdsEnd(): boolean {
    return this.marks.some((mark) => mark.kind === 'held-end' && mark.end === this.text.length);
  }

  /** Whether the text ends with a table that the compile sets apart from the next section. */
  endsWithTable(): boolean {
    return this.marks.some((mark) => mark.kind === 'table' && mark.end === this.text.length);
  }

  /** Whether the text ends with a footnote's marker. */
  endsWithNote(): boolean {
    return this.marks.some((mark) => mark.kind === 'note' && mark.end === this.text.length);
  }

  /**
   * The finished text, with each trimmed range written as Scrivener writes it, innermost first:
   * a trimmed range can hold another, as the metadata block holds the metadata document.
   */
  finish(): BoundText {
    const pending = this.marks.filter(ofKind('trimmed'));
    if (pending.length === 0) {
      return this;
    }
    // In order, outer ranges before the ones they hold: a range the next one does not start
    // inside holds no other, and those never overlap.
    const ordered = pending.toSorted((a, b) => a.start - b.start || b.end - a.end);
    const innermost = ordered.filter(
      (mark, index) => (ordered[index + 1]?.start ?? Infinity) >= mark.end,
    );
    const edits = innermost.flatMap((mark) => trimEdits(this.text, mark));
    const done = new Set<Mark>(innermost);
    const marks = this.marks.filter((mark) => !done.has(mark));
    return new BoundText(this.text, marks).edit(edits).finish();
  }
}

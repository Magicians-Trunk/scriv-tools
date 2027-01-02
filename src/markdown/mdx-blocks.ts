/**
 * The blocks of code in an MDX file: its `import` and `export` lines, the braces that stand on lines of
 * their own, such as a comment in MDX, and an element with a fence in its lines. Markdown alone reads
 * such code as text, and joins its lines. So the read of an MDX file takes each block as HTML, whose
 * lines stay as the file has them. MDX itself has no comment in HTML, and stops on one. The files that
 * people have hold them, so the read takes each as one block too.
 */
import type { gfmTable } from 'micromark-extension-gfm-table';
import { CodeReader } from './code-depth.ts';
import { ElementReader } from './mdx-elements.ts';
import { QuotedText } from './quoted-text.ts';

type Extension = ReturnType<typeof gfmTable>;
type Constructs = NonNullable<Extension['flow']>[string];
type Construct = Exclude<NonNullable<Constructs>, unknown[]>;
type State = ReturnType<Construct['tokenize']>;
type Code = Parameters<State>[0];

/** The parser's code of a tab. Each code below it ends a line. */
const TAB = -2;

/** The parser's codes of the characters that a block of code starts with. */
const STARTS = Array.from('ie{<', (character) => character.codePointAt(0)!);

/** The parser's code of the character that a tag starts with. */
const TAG_START = '<'.codePointAt(0)!;

/** The parser's codes of a tab, of a space that a tab stands for, and of a space. */
const SPACES: ReadonlySet<Code> = new Set([TAB, -1, 32]);

/** The end of a line whose next line is in the same quote or list item. */
const LINE_IN_BLOCK: Construct = {
  partial: true,
  tokenize(effects, ok, nok) {
    return (code) => {
      effects.enter('lineEnding');
      effects.consume(code);
      effects.exit('lineEnding');
      return (next) => (next === null || this.parser.lazy[this.now().line] ? nok(next) : ok(next));
    };
  },
};

/** Takes the spaces before an element into it, as the parser does for its own HTML. */
const withIndent: NonNullable<Construct['resolveTo']> = (events, context) => {
  const at = events.findLastIndex(([kind, { type }]) => kind === 'enter' && type === 'htmlFlow');
  const [element, data] = [events[at]![1], events[at + 1]![1]];
  const indent = events[at - 2]?.[1];
  if (indent?.type !== 'linePrefix' || context.sliceSerialize(data)[0] !== '<') {
    return events;
  }
  element.start = { ...indent.start };
  data.start = { ...indent.start };
  return events.toSpliced(at - 2, 2);
};

/** Whether the parser is at the end of a line, or of what it reads. */
const isLineEnd = (code: Code): boolean => code === null || code < TAB;

/** Whether HTML that the read of an MDX text gives is a comment in HTML. */
export const isHtmlComment = (html: string): boolean => /^\s*<!--/.test(html);

/**
 * Reads each tag in a sentence as HTML, as MDX reads it. Markdown alone reads no tag with braces that hold
 * a space or a quote mark, so it would read the code in them as text.
 */
function inlineTags(elements: QuotedText<ElementReader>): Construct {
  /** The last sentence that ended in a tag: where that tag starts, and where the sentence ends. */
  let cut = { from: 0, to: 0 };
  return {
    tokenize(effects, ok, nok) {
      const start = this.now().offset;
      const { from, reader } = elements.at(start);
      const end = from + (reader.tagAt(start - from)?.end ?? NaN);
      const isCut = cut.from <= start && start < cut.to && end > cut.to;
      if (Number.isNaN(end) || isCut) {
        return nok;
      }
      const inTag: State = (code) => {
        const isEnd = this.now().offset >= end;
        if (isEnd || isLineEnd(code)) {
          effects.exit('htmlTextData');
          if (isEnd) {
            effects.exit('htmlText');
            return ok(code);
          }
          if (code === null) {
            cut = { from: start, to: this.now().offset };
            return nok(code);
          }
          return lineEnd(code);
        }
        effects.consume(code);
        return inTag;
      };
      const lineEnd: State = (code) => {
        effects.enter('lineEnding');
        effects.consume(code);
        effects.exit('lineEnding');
        return startOfLine;
      };
      const startOfLine: State = (code) => {
        if (!SPACES.has(code)) {
          effects.enter('htmlTextData');
          return inTag(code);
        }
        effects.enter('linePrefix');
        return indent(code);
      };
      const indent: State = (code) => {
        if (SPACES.has(code)) {
          effects.consume(code);
          return indent;
        }
        effects.exit('linePrefix');
        effects.enter('htmlTextData');
        return inTag(code);
      };
      return (code) => {
        effects.enter('htmlText');
        effects.enter('htmlTextData');
        return inTag(code);
      };
    },
  };
}

/**
 * Reads each block of code of an MDX text as HTML. The code of a module starts at the start of a line
 * after an empty one, and in no quote or list. A block ends where the quote or the list around it does.
 * An MDX file has no indented code: a line with four spaces before it is text, or an element.
 * A component with words after it is text, so the parser's own HTML is off there.
 *
 * @param text - The whole text that the parser reads.
 */
export function mdxBlocks(text: string): Extension {
  /** The blocks that the parser reads none of while its HTML is off, and those before that. */
  let off: { now: string[]; before: string[] } | undefined;
  const whole = new CodeReader(text);
  const elements = new QuotedText(text, (stretch) => new ElementReader(stretch));
  const ends = (offset: number, isModule: boolean, isUnderText: boolean): number | undefined => {
    switch (text[offset]) {
      case '{':
        return whole.bracesEnd(offset);
      case '<': {
        const { from, reader } = elements.at(offset);
        const end = reader.markupEnd(offset - from, isUnderText);
        return end === undefined ? undefined : from + end;
      }
      default:
        return isModule ? whole.moduleEnd(offset) : undefined;
    }
  };
  const construct: Construct = {
    concrete: true,
    resolveTo: withIndent,
    tokenize(effects, ok, nok) {
      const { column, offset } = this.now();
      const { disable } = this.parser.constructs;
      const on = disable.null!;
      const before = on === off?.now ? off.before : on;
      const { from, reader } = elements.at(offset);
      const hasWords = reader.hasWordsAfter(offset - from);
      off = hasWords ? { now: [...before, 'htmlFlow'], before } : undefined;
      disable.null = off?.now ?? before;
      if (hasWords) {
        return nok;
      }
      const isModule = column === 1 && !this.interrupt;
      const end = ends(offset, isModule, this.interrupt === true);
      if (end === undefined) {
        return nok;
      }
      const done: State = (code) => {
        effects.exit('htmlFlow');
        return ok(code);
      };
      const line: State = (code) => {
        if (!isLineEnd(code)) {
          effects.consume(code);
          return line;
        }
        effects.exit('htmlFlowData');
        return atLineEnd(code);
      };
      const atLineEnd: State = (code) =>
        code === null || this.now().offset >= end
          ? done(code)
          : effects.check(LINE_IN_BLOCK, lineEnd, done)(code);
      const lineEnd: State = (code) => {
        effects.enter('lineEnding');
        effects.consume(code);
        effects.exit('lineEnding');
        return startOfLine;
      };
      const startOfLine: State = (code) => {
        if (isLineEnd(code)) {
          return atLineEnd(code);
        }
        effects.enter('htmlFlowData');
        return line(code);
      };
      return (code) => {
        effects.enter('htmlFlow');
        return startOfLine(code);
      };
    },
  };
  return {
    flow: Object.fromEntries(STARTS.map((code) => [code, construct])),
    text: { [TAG_START]: inlineTags(elements) },
    disable: { null: ['codeIndented'] },
  };
}

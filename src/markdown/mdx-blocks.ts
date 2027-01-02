/**
 * The blocks of code in an MDX file: its `import` and `export` lines, the braces that stand on lines of
 * their own, such as a comment in MDX, and an element with a fence in its lines. Markdown alone reads
 * such code as text, and joins its lines. So the read of an MDX file takes each block as HTML, whose
 * lines stay as the file has them. MDX itself has no comment in HTML, and stops on one. The files that
 * people have hold them, so the read takes each as one block too.
 */
import type { gfmTable } from 'micromark-extension-gfm-table';
import { bracesEnd, moduleEnd } from './code-depth.ts';
import { hasWordsAfter, markupEnd } from './mdx-elements.ts';

type Extension = ReturnType<typeof gfmTable>;
type Constructs = NonNullable<Extension['flow']>[string];
type Construct = Exclude<NonNullable<Constructs>, unknown[]>;
type State = ReturnType<Construct['tokenize']>;
type Code = Parameters<State>[0];

/** The parser's code of a tab. Each code below it ends a line. */
const TAB = -2;

/** The parser's codes of the characters that a block of code starts with. */
const STARTS = Array.from('ie{<', (character) => character.codePointAt(0)!);

/** The end of a line whose next line is in the same quote or list. */
const LINE_IN_BLOCK: Construct = {
  partial: true,
  tokenize(effects, ok, nok) {
    return (code) => {
      effects.enter('lineEnding');
      effects.consume(code);
      effects.exit('lineEnding');
      return (next) => (this.parser.lazy[this.now().line] ? nok(next) : ok(next));
    };
  },
};

/** Whether the parser is at the end of a line, or of what it reads. */
const isLineEnd = (code: Code): boolean => code === null || code < TAB;

/** Whether HTML that the read of an MDX text gives is code, and no element. */
export const isMdxCode = (html: string): boolean => !/^\s*</.test(html);

/** Whether HTML that the read of an MDX text gives is a comment in HTML. */
export const isHtmlComment = (html: string): boolean => /^\s*<!--/.test(html);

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
  const construct: Construct = {
    concrete: true,
    tokenize(effects, ok, nok) {
      const { column, offset } = this.now();
      const { disable } = this.parser.constructs;
      const on = disable.null!;
      const before = on === off?.now ? off.before : on;
      const hasWords = hasWordsAfter(text, offset);
      off = hasWords ? { now: [...before, 'htmlFlow'], before } : undefined;
      disable.null = off?.now ?? before;
      if (hasWords) {
        return nok;
      }
      const isModule = column === 1 && !this.interrupt;
      const moduleOrNone = isModule ? moduleEnd(text, offset) : undefined;
      const ends = { '{': bracesEnd, '<': markupEnd }[text[offset]!];
      const end = ends ? ends(text, offset) : moduleOrNone;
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
    disable: { null: ['codeIndented'] },
  };
}

/**
 * Places in a Markdown where a line goes on, with the text before it cut away: the text that a
 * style writes before its own, such as the `# ` of a heading, or the `**` of bold. No block starts
 * inside a line (CommonMark, Blocks and inlines). So text there that looks like the start of one is
 * words, such as the `~~~` of `# ~~~ one`.
 */
import type { gfmTable } from 'micromark-extension-gfm-table';

type Extension = ReturnType<typeof gfmTable>;
type Constructs = NonNullable<Extension['flow']>[string];
type Construct = Exclude<NonNullable<Constructs>, unknown[]>;

/** The parser's name of each block that the first characters of a line start or mark. */
const BLOCKS = [
  'blockQuote',
  'codeFenced',
  'codeIndented',
  'definition',
  'gfmFootnoteDefinition',
  'headingAtx',
  'htmlFlow',
  'list',
  'setextUnderline',
  'thematicBreak',
];

/** The parser's code of a tab, of a space that a tab stands for, and of a space. */
const SPACES = [-2, -1, 32];

/** The parser's codes of characters. */
const codesOf = (characters: string) =>
  Array.from(characters, (character) => character.codePointAt(0)!);

/** Each code with the same construct. */
const each = (codes: readonly number[], construct: Construct): Record<number, Construct> =>
  Object.fromEntries(codes.map((code) => [code, construct]));

/**
 * Reads no block at a place where a line goes on. The parser asks it first at each character that
 * can start a block, and it takes none itself. It turns the parser's blocks off at such a place, and
 * on at any other.
 *
 * @param places - Where a line goes on, by offset in the Markdown.
 */
export function begunLines(places: readonly number[]): Extension {
  const begun = new Set(places);
  const construct: Construct = {
    tokenize(_effects, _ok, nok) {
      this.parser.constructs.disable.null = begun.has(this.now().offset) ? BLOCKS : [];
      return nok;
    },
  };
  return {
    document: each(codesOf('*+-0123456789>['), construct),
    contentInitial: each(codesOf('['), construct),
    flowInitial: each(SPACES, construct),
    flow: each(codesOf('#*-<=_`~'), construct),
  };
}

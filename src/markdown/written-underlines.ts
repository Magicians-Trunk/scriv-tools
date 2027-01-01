/**
 * The headings with a line under them that the compile of a project writes itself. A style, a section
 * layout or a separator can write a line of `=` or `-` right under other text, which Markdown reads as
 * a heading. Such a line runs back with what wrote it, so it starts no section of its own.
 */
import type { RootContent } from 'mdast';
import type { LayoutLine } from '../compile/layout-lines.ts';
import { textStepsBack } from '../compile/text-steps-back.ts';
import type { ScrivenerModel } from '../project/model.ts';
import type { UsedLayout } from './classify-layouts.ts';
import type { Opening, RunBack } from './classify-steps.ts';
import type { SeparatorsBack } from './separator-texts.ts';
import { spanOf } from './typed-places.ts';
import { separatorsRead } from './written-separators.ts';

/** A line that makes a heading of the text over it. */
const UNDERLINE = /^ {0,3}(?:=+|-+)[ \t]*$/;

/** Text whose last line is such a line. */
const UNDERLINED = /\n {0,3}(?:=+|-+)[ \t]*$/;

/** A placeholder as the format has it. */
const PLACEHOLDER = /<\$[^>\n]*>/;

/** The marks of bold and italics, and the backslash of an escape, which a layout's text has none of. */
const MARKS = /[\\*_]/g;

/** What of a format writes a line under other text. */
export interface WrittenUnderlines {
  /** The styles whose text after their own ends in such a line. */
  styles: RunBack['underlining'];
  /** The last two lines of a heading that a layout or a separator writes, with no marks. */
  lines: readonly RegExp[];
}

/** What a style writes after its own text that ends in a line under it. */
const endsOf = ({ closing, lineEnd }: Opening): string[] =>
  [closing, lineEnd].map((text) => text.trimEnd()).filter((text) => UNDERLINED.test(text));

/** A line that a layout writes as a pattern, which takes any value of a placeholder. */
const patternOf = (line: string): string =>
  line
    .replaceAll(MARKS, '')
    .split(PLACEHOLDER)
    .map((text) => text.replaceAll(/[.+?^${}()|[\]]/g, String.raw`\$&`))
    .join('.*');

/**
 * The patterns of the headings that some text makes, each of the heading's last two lines.
 *
 * @param text - The text, with its placeholders as the format has them.
 * @param follows - What can stand right before the text: other text on its first line, a line of text
 *   over it, or an empty line.
 */
function headingsOf(text: string, follows: 'text' | 'line' | 'nothing'): RegExp[] {
  const lines = text.split('\n');
  return lines.flatMap((line, at) => {
    if (!UNDERLINE.test(line)) {
      return [];
    }
    const above = at === 0 ? '' : patternOf(lines[at - 1]!);
    const isAfter = at === 0 ? follows === 'line' : at === 1 && follows === 'text';
    return above === '' && !isAfter
      ? []
      : [new RegExp(`(?:^|\\n)${isAfter ? '.*' : ''}${above}\\n${line.trim()}$`)];
  });
}

/** The lines of a layout as text, with its placeholders as the format has them. */
const textOf = (lines: readonly LayoutLine[]): string =>
  lines
    .map((line) => line.map((part) => (part.kind === 'text' ? part.text : '<$>')).join(''))
    .join('\n');

/**
 * What of a project writes a line under other text.
 *
 * @param underlining - The styles that do.
 * @param used - The layouts in use.
 * @param separators - What the compile writes between sections.
 */
function writtenUnderlines(
  underlining: RunBack['underlining'],
  used: readonly UsedLayout[],
  { separators, separatorTexts }: Pick<SeparatorsBack, 'separators' | 'separatorTexts'>,
): WrittenUnderlines {
  // After a single return, the first line of a section stands right under the text before it.
  const before = separators.some((text) => /(?:^|[^\n])\n$/.test(text)) ? 'line' : 'nothing';
  const layouts = used.flatMap(({ layout }) =>
    layout === undefined
      ? []
      : [
          ...headingsOf(textOf(layout.prefixLines), layout.prefixAfterTitle ? 'line' : before),
          ...headingsOf(textOf(layout.suffixLines), 'text'),
          ...headingsOf(textOf([layout.titles.prefix]), before),
          ...headingsOf(textOf([layout.titles.suffix]), 'text'),
        ],
  );
  const between = new Set([...separators, ...separatorTexts.keys()]);
  return {
    styles: underlining,
    lines: [...layouts, ...[...between].flatMap((text) => headingsOf(text, 'text'))],
  };
}

/**
 * What the compile of a model writes between sections, as `separatorsRead` gives it, with what of the
 * project writes a line under other text.
 */
export async function writtenBetween(
  model: ScrivenerModel,
  { chain, underlining }: Pick<RunBack, 'chain' | 'underlining'>,
  used: readonly UsedLayout[],
) {
  const separators = await separatorsRead(model, chain, used);
  return { ...separators, underlines: writtenUnderlines(underlining, used, separators) };
}

/** The Markdown that a file's headings are in, and what runs it back. */
export interface UnderlineReading extends Pick<RunBack, 'chain'> {
  model: ScrivenerModel;
  /** What of the project writes a line under other text, which reads as a heading. */
  underlines: WrittenUnderlines;
}

/**
 * Whether a paragraph before the heading starts the run of a style that ends with the heading. The
 * style writes its text before a run of paragraphs once.
 *
 * @param before - The text of each block before the heading, run back, the nearest first. None for a
 *   block that is no paragraph or heading.
 */
function startsBefore(
  { text, line, closing, lineEnd }: Opening,
  before: Iterable<string | undefined>,
): boolean {
  for (const back of before) {
    if (back === undefined || (closing !== lineEnd && back.endsWith(closing.trimEnd()))) {
      return false;
    }
    if (back.startsWith(text)) {
      return true;
    }
    if (!back.startsWith(line)) {
      return false;
    }
  }
  return false;
}

/** Whether a heading's text, run back, ends with the line that a style writes under its own text. */
const endsAs = (opening: Opening, back: string): boolean =>
  endsOf(opening).some((end) => back.endsWith(end) && back.length > end.length);

/**
 * Whether the compile of the project writes the line under a heading.
 *
 * @param reading - What the project writes, and what runs it back.
 * @param nodes - The top-level blocks of the Markdown.
 * @param at - Which of them the heading is. It has a line under it.
 * @param body - The Markdown.
 */
export function isWrittenUnderline(
  {
    underlines: {
      styles: { paragraphs, characters },
      lines,
    },
    chain,
    model,
  }: UnderlineReading,
  nodes: readonly RootContent[],
  at: number,
  body: string,
): boolean {
  const backOf = (node: RootContent) => {
    const { start, end } = spanOf(node);
    return textStepsBack(body.slice(start, end), chain, model).trimEnd();
  };
  function* before() {
    for (const node of nodes.slice(0, at).toReversed()) {
      yield node.type === 'paragraph' || node.type === 'heading' ? backOf(node) : undefined;
    }
  }
  const back = backOf(nodes[at]!);
  // A replacement that writes the line leaves none once it runs back.
  return (
    !UNDERLINED.test(back) ||
    lines.some((line) => line.test(back.replaceAll(MARKS, ''))) ||
    characters.some((opening) => endsAs(opening, back) && back.includes(opening.text)) ||
    paragraphs.some(
      (opening) =>
        endsAs(opening, back) &&
        (back.startsWith(opening.text) ||
          (back.startsWith(opening.line) && startsBefore(opening, before()))),
    )
  );
}

/** Whether a style writes a line under its own text. */
export const underlines = (opening: Opening): boolean => endsOf(opening).length > 0;

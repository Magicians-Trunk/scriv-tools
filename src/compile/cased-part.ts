/** The case that a layout gives a title's prefix and suffix, with the text before it kept. */
import type { Mark } from '../rtf/bound-marks.ts';
import { BoundText } from '../rtf/bound-text.ts';
import { casedMarks } from '../rtf/cased-text.ts';
import { partsText } from './placeholder-syntax.ts';
import { inCase } from './section-layout.ts';
import type { SectionLayout } from './section-layout.ts';

/**
 * A title's prefix or suffix, with a mark on each character that the layout gives another case, and on
 * the text of a style around one in a case.
 *
 * @param written - The prefix or suffix, in its style.
 * @param layout - The section's layout.
 * @param name - Which of the two it is.
 * @param open - The text that its style writes before it.
 */
export function casedPart(
  written: BoundText,
  { titles }: SectionLayout,
  name: 'prefix' | 'suffix',
  open: string,
): BoundText {
  const [typed, letters] =
    name === 'prefix'
      ? [titles.typedPrefix, titles.prefixCase]
      : [titles.typedSuffix, titles.suffixCase];
  // A style that deletes the text leaves the spaces before it alone.
  if (letters === 'Normal' || written.text.trim() === '') {
    return written;
  }
  const cased = partsText(titles[name]);
  const lead = cased.length - cased.trimStart().length;
  // A style that ends with the part ends before the spaces that end its words.
  const spaces = written.text.startsWith(cased.trimStart(), lead + open.length)
    ? 0
    : cased.length - cased.trimEnd().length;
  const marks: Mark[] = [];
  let at = open.length;
  for (const part of typed) {
    const all = partsText([part]);
    const text = spaces > 0 && part === typed.at(-1) ? all.trimEnd() : all;
    const own = part.kind === 'text' ? inCase(text, letters) : text;
    marks.push(...casedMarks(own, text, at));
    at += own.length;
  }
  return new BoundText(written.text, [
    ...written.marks,
    ...marks,
    ...casedMarks(open, '', lead),
    ...casedMarks(written.text.slice(at, written.text.length - spaces), '', at),
  ]);
}

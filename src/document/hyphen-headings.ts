/**
 * Lines of hyphens that a person types to divide a text, which Markdown reads as the mark of a
 * heading where they stand right under text.
 */
import { markdownTree } from '../markdown/markdown-tree.ts';
import { BoundText } from '../rtf/bound-text.ts';
import type { TextInput } from './document-text.ts';
import { separateBlocks } from './separate-blocks.ts';
import type { WrittenLine } from './separate-blocks.ts';

/** A dividing line: three hyphens or more, and nothing else. */
const HYPHENS = /^-{3,}\s*$/;

/** The line that opens front matter and closes it. */
const FRONT_MATTER = '---';

/**
 * Whether a line of hyphens makes a heading of the text above it. One that closes front matter, or
 * that is raw markup, by the paragraphs of `rawSources`, does what the writer meant.
 */
function makesHyphenHeading(
  written: WrittenLine[],
  rawSources: ReadonlySet<number | undefined>,
  input: TextInput,
): boolean {
  const texts = written.map(({ content }) => content.text);
  const closes = texts[0] === FRONT_MATTER ? texts.indexOf(FRONT_MATTER, 1) : -1;
  return written.some((each, at) => {
    const { source } = each.line;
    const isRaw = source !== undefined && rawSources.has(source);
    if (at === closes || !HYPHENS.test(texts[at]!) || isRaw) {
      return false;
    }
    const upTo = BoundText.join(separateBlocks(written.slice(0, at + 1), input), '\n').text;
    return markdownTree(upTo).children.at(-1)?.type === 'heading';
  });
}

/** Tells who listens where a line of hyphens in a text makes a heading of the text above it. */
export function noteHyphenHeading(
  written: WrittenLine[],
  rawSources: ReadonlySet<number | undefined>,
  input: TextInput,
): void {
  if (input.takeHyphenHeading && makesHyphenHeading(written, rawSources, input)) {
    input.takeHyphenHeading();
  }
}

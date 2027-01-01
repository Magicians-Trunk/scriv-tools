/** The styles that a paragraph of a file starts and ends in, by the text on its lines. */
import type { FoundConstruct } from './classify-constructs.ts';

/** The style that a paragraph starts in by the text on its line, if any. */
export const startStyle = (words: FoundConstruct | undefined): string | undefined =>
  words && 'style' in words.construct.style && words.construct.textFrom !== undefined
    ? words.construct.style.style
    : undefined;

/** The style that a paragraph ends in, by the text on its lines, if any. */
export function endStyle(words: FoundConstruct | undefined): string | undefined {
  const last = words?.construct.more?.at(-1);
  return last ? last.style : startStyle(words);
}

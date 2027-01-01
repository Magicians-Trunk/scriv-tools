/**
 * Which change of a compiled file holds each text that several styles fit. An item, or the new
 * documents after it, come back whole, so the changes to them share their reasons.
 */
import type { CompiledChange } from './compiled-changes.ts';
import type { NoMapBack } from './no-map-back.ts';
import { wordLists } from './word-merge.ts';

type SeveralStyles = Extract<NoMapBack, { reason: 'several-styles' }>;

const isStyles = (each: NoMapBack): each is SeveralStyles => each.reason === 'several-styles';

/** The words of a text in one line, to find one text in another. */
const wordLine = (text: string) => ` ${wordLists([text]).flat().join(' ')} `;

/**
 * Leaves each change of a file only those texts among its reasons that it holds. One that holds none
 * waits for the text before it.
 *
 * @param changes - The file's changes, in reading order.
 * @param markdown - The file's Markdown now.
 * @param noMapBack - Why each change that cannot map back cannot.
 */
export function shareStyles(
  changes: readonly CompiledChange[],
  markdown: string,
  noMapBack: Map<CompiledChange, NoMapBack[]>,
): void {
  const waiting = changes.filter((change) => noMapBack.get(change)?.some(isStyles));
  for (const [why, own] of Map.groupBy(waiting, (change) => noMapBack.get(change)!)) {
    const left = why.filter(isStyles);
    const others = why.filter((each) => !isStyles(each));
    let held = left.slice(0, 1);
    for (const change of own) {
      const { start, end } = change.now ?? { start: 0, end: 0 };
      const words = wordLine(markdown.slice(start, end));
      const found = left.findIndex(({ words: said }) => !words.includes(wordLine(said)));
      // The last change takes each text that is left, so that no text goes with no question.
      const isAll = found === -1 || change === own.at(-1);
      const mine = left.splice(0, isAll ? left.length : found);
      held = mine.length > 0 ? mine : held.slice(-1);
      noMapBack.set(change, [...held, ...others]);
    }
  }
}

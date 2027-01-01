/** The places that a new heading can still go to, beside the headings before it that wait for theirs. */
import type { ScrivenerModel } from '../project/model.ts';
import { holdersAfter } from './document-places.ts';
import type { HeadingChoice, PlaceChoice, RuledOut, UnsureHeading } from './heading-rules.ts';

/**
 * What a new heading waits for. Each place comes with those of the headings that wait before it
 * that it can't go with: once such a heading has its place, the heading can no longer go there.
 *
 * @param model - The project as committed, with the new documents before the heading.
 * @param choice - The heading's places, or its titles.
 * @param waiting - The headings before it that wait.
 * @param names - The name of each new document, by its binder ID.
 */
export function choiceRuled(
  model: ScrivenerModel,
  choice: HeadingChoice,
  waiting: readonly UnsureHeading[],
  names: ReadonlyMap<string, string>,
): HeadingChoice {
  if (!('places' in choice)) {
    return choice;
  }
  const { follows } = choice;
  const before: (RuledOut & { holders: Set<string> })[] = [];
  for (const { heading, nth, ...unsure } of waiting) {
    for (const place of 'places' in unsure ? unsure.places : []) {
      const after = 'follows' in unsure && unsure.follows === follows ? undefined : follows;
      const holders = [...holdersAfter(model, place, after)].map((id) => names.get(id) ?? id);
      before.push({ heading: { heading, nth }, place, holders: new Set(holders) });
    }
  }
  const ruledOut = ({ into }: PlaceChoice) =>
    before.flatMap(({ holders, heading, place }) =>
      holders.has(into) ? [] : [{ heading, place }],
    );
  return {
    follows,
    places: choice.places.map((place) => ({ ...place, ruledOut: ruledOut(place) })),
  };
}

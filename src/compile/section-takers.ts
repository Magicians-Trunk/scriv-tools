/**
 * The places that take the text of a section that went whole. The section waits for the person to
 * pick its fix, and the place that took its text goes in, so the project holds that text twice
 * until then. The report names the place.
 */
import type { ScrivenerModel } from '../project/model.ts';
import { indexBinder } from '../project/project.ts';
import type { ChangeSet, UncompiledChange } from './change-set.ts';
import { movesBetween, movingOf } from './moved-words.ts';
import type { Phrase } from './moved-words.ts';
import type { NoMapBack } from './no-map-back.ts';
import type { TakenBy } from './section-fixes.ts';
import { sidesOf, strayIn } from './other-halves.ts';
import type { Part, PartTexts } from './other-halves.ts';

type SectionGone = Extract<NoMapBack, { reason: 'section-gone' }>;

/** The section that a change went with, where the person has a fix of it to pick. */
const waitingFor = ({ noMapBack = [] }: UncompiledChange): SectionGone | undefined =>
  noMapBack.find(
    (each): each is SectionGone => each.reason === 'section-gone' && each.fixes.length > 0,
  );

/**
 * The places among `parts` that take in some of the phrases that went, each once. `twice` holds the
 * words that the project has twice until the person picks a fix.
 */
function takersOf(
  went: readonly Phrase[],
  parts: readonly Part[],
  twice: ReadonlySet<string>,
  nameOf: (part: Part) => string,
): TakenBy[] {
  const takers = new Map<string, TakenBy>();
  for (const part of parts) {
    const pairs = movesBetween(went, part.came, twice);
    if (pairs.length > 0) {
      const name = nameOf(part);
      // An item whose rename waits takes the text only where the person picks a fix of it.
      const isSure = !part.waits && pairs.some((pair) => pair.isSure);
      takers.set(name, { name, isSure: isSure || takers.get(name)?.isSure === true });
    }
  }
  return [...takers.values()];
}

/**
 * Gives each section that went the places that took its text, for its reason.
 *
 * @param set - The change set, whose reasons get the places.
 * @param project - The project, for the title of each item.
 * @param texts - The files that the change set is made from.
 */
export function nameTakers(set: ChangeSet, { project }: ScrivenerModel, texts: PartTexts): void {
  const waiting = set.files.flatMap(({ file, changes }) =>
    changes.flatMap((change) => {
      const section = waitingFor(change);
      return section && change.part.kind !== 'title' ? [{ file, change, section }] : [];
    }),
  );
  if (waiting.length === 0) {
    return;
  }
  const { byId } = indexBinder(project.binder);
  const nameOf = ({ item, document, file }: Part) => {
    const held = document === undefined ? byId.get(item ?? '') : set.documents[document]!.item;
    return held?.title || (item ?? file);
  };
  const { written, parts: before } = texts.before ?? { written: texts.written, parts: [] };
  const parts = [...sidesOf(set, texts).parts, ...before];
  const gone = waiting.map(({ file, change, section }) => {
    const { was, now } = texts.files.get(file)!;
    return { section, moving: movingOf(change, was, now, texts.plain) };
  });
  const { twice } = strayIn(
    { ...texts, written },
    parts,
    gone.map(({ moving }) => moving),
  );
  for (const { section, moving } of gone) {
    const takenBy = takersOf(moving.went, parts, twice, nameOf);
    if (takenBy.length > 0) {
      section.takenBy = takenBy;
    }
  }
}

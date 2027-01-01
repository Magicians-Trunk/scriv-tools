/** The questions that an ingest asks of the links that a file has as plain words. */
import type { ChangeSet } from '../compile/change-set.ts';
import { answeredLine, followedLinks } from './followed-links.ts';
import type { FollowedLinks, NamesFile, PlacesLink } from './followed-links.ts';
import { keptLine, linkAlone } from './kept-links.ts';
import type { KeptLink, LinkPlan, TakesLinkOut } from './kept-links.ts';
import { numbersHeld, withPlainLinks } from './numbered-links.ts';

/** How an ingest asks a person about the links of a file. */
export interface LinkAsking {
  /**
   * Says whether a person takes a link out of the project. The ingest asks it once for each link
   * that a file has as plain words, where the compile converts no links and the file has another
   * link of its items. Without it, each such link stays, and the result names it.
   */
  takesLinkOut?: TakesLinkOut;
  /**
   * Says which place holds the words of a link now. The ingest asks it where the compile converts no
   * links, and a file has the words of a link at more than one place that can be the link's. With no
   * answer, the link goes out, and the result names it.
   */
  placesLink?: PlacesLink;
  /**
   * What a person can do to take a link out that stays, such as to run the command again and answer
   * its question. It ends the sentence "To take it out, change the project, or …" of the result.
   */
  howToTakeOut?: string;
}

/** The links of a pass of the ingest over the files that items already hold. */
interface LinkedPass {
  plan: LinkPlan;
  /** The change set with each link where its words went, where a file changed. */
  followed: FollowedLinks | undefined;
}

/** The links that the project still holds of those that a person can have taken out of a file. */
export async function keptLinks({ plan, followed }: LinkedPass): Promise<Map<number, KeptLink>> {
  const asked = [...plan.lacking].filter(([, { isAsked }]) => isAsked);
  if (asked.length === 0) {
    return new Map();
  }
  const held = await numbersHeld(plan.model, followed?.set);
  return new Map(
    asked.flatMap(([number, link]) => (held.has(number) ? [[number, linkAlone(link)]] : [])),
  );
}

/** Asks once of each link that a file lacks whether the person takes it out, and gives those. */
export async function linksTakenOut(
  pass: LinkedPass,
  asked: Set<number>,
  takesLinkOut: TakesLinkOut | undefined,
): Promise<Map<number, KeptLink>> {
  const out = new Map<number, KeptLink>();
  for (const [number, link] of await keptLinks(pass)) {
    if (!asked.has(number)) {
      asked.add(number);
      if (await takesLinkOut?.(link)) {
        out.set(number, link);
      }
    }
  }
  return out;
}

/**
 * The change set of a pass with each unsure link where the person puts it. It asks of one link at a
 * time, since the place that one takes is no place for the next.
 */
async function placedLinks(
  { plan, followed }: LinkedPass,
  named: NamesFile,
  placesLink: PlacesLink | undefined,
): Promise<FollowedLinks | undefined> {
  if (followed === undefined || placesLink === undefined) {
    return followed;
  }
  let placed = followed;
  const answers = new Map<number, Awaited<ReturnType<PlacesLink>>>();
  for (;;) {
    const next = [...placed.unsure].find(([number]) => !answers.has(number));
    if (next === undefined) {
      return placed;
    }
    const [number, { link, places }] = next;
    answers.set(number, await placesLink(link, places));
    placed = await followedLinks(plan, followed.from, named, answers);
  }
}

/**
 * What the links of the last pass come to: its change set, and what the result says. A link that
 * the person took out stays, with no line, where the changes of its file stay out.
 */
export async function settledLinks(
  pass: LinkedPass,
  named: NamesFile,
  { placesLink, howToTakeOut }: Pick<LinkAsking, 'placesLink' | 'howToTakeOut'>,
  takenOut: ReadonlyMap<number, KeptLink>,
): Promise<{ set?: ChangeSet; left: string[]; linksOut: string[] }> {
  const placed = await placedLinks(pass, named, placesLink);
  const kept = await keptLinks({ ...pass, followed: placed });
  const { items = [], documents = [] } = placed?.set ?? {};
  const changed = new Set([...items, ...documents].map(({ file }) => named(file)));
  const gone = [...takenOut.values()].filter(({ file }) => changed.has(file));
  return {
    ...(placed ? { set: withPlainLinks(placed.set) } : {}),
    left: [
      ...(placed?.left ?? []).map(({ line }) => line),
      ...[...kept.values()].map((link) => keptLine(link, howToTakeOut)),
    ],
    linksOut: [...gone.map(answeredLine), ...(placed?.out ?? []).map(({ line }) => line)],
  };
}

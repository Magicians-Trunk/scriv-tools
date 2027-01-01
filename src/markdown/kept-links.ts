/**
 * The links of files that a compile writes without links, in a second ingest. Such a compile writes
 * a link as its words, so a file can lack a link that the project holds. The ingest reads the files
 * by a compile that converts links, and that writes each link that a file lacks as its words. So
 * the link stays in the project, and every other change to the file comes in.
 */
import * as path from 'pathe';
import { comparedFiles } from '../compile/compared-files.ts';
import type { LinkNode } from '../edit/link-pieces.ts';
import type { FileReads } from '../project/file-reads.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { isNumbered } from '../rtf/link-target.ts';
import type { MarkupNode } from '../rtf/markup.ts';
import { linkedParagraphs } from './linked-paragraphs.ts';
import type { FoundLink, LinkedParagraphs } from './linked-paragraphs.ts';
import { readMarkdown } from './markdown-files.ts';
import { changedLinks, holding, numberedLinks, withoutNumber } from './numbered-links.ts';
import type { NumberedLinks } from './numbered-links.ts';
import {
  isAt,
  isBetweenSame,
  isOver,
  outside,
  placesLike,
  shareWord,
  wentTo,
} from './words-moved.ts';

/** A link that the project holds, and that a file has as plain words. */
export interface KeptLink {
  /** The file: by its path from the folder in an ingest, and by its path in an uncompile. */
  file: string;
  /** The link's words, as the compile writes them. */
  text: string;
  /** Where the link goes, as the compile writes it. */
  address: string;
  /**
   * Which it is of the links of the project with the same words and address in the file, in order,
   * and how many there are. None where it is the only one, or where nothing read the whole file.
   */
  which?: {
    /** Its place among those links, from 1. */
    at: number;
    /** How many of those links there are. */
    of: number;
  };
}

/** A link without what a file says of it. */
export const linkAlone = ({ file, text, address, which }: KeptLink): KeptLink => ({
  file,
  text,
  address,
  ...(which ? { which } : {}),
});

/** Says whether a person takes a link out of the project, as the file has it. */
export type TakesLinkOut = (link: KeptLink) => Promise<boolean>;

/** A link that a file lacks, and what the file says of it. */
export interface LackingLink extends KeptLink {
  /** Whether the file has links of its own, so that a person can have taken this one out of it. */
  isAsked: boolean;
  /** Whether the file has a new link to the same place. */
  hasNew: boolean;
}

/** The model to ingest files with, and the links that it writes as their words. */
export interface LinkPlan {
  /** The model, whose compile converts links. */
  model: ScrivenerModel;
  /** Each link that a file lacks, by the number that `asWords` gives the link. */
  lacking: ReadonlyMap<number, LackingLink>;
}

/** Where the files are that a plan reads. */
export interface LinkedFiles {
  reads: FileReads;
  /** The folder that the paths start from. */
  root: string;
  /** The custom field that holds each path. */
  field: string;
  /** The files that come in, by their paths from the folder. */
  names: readonly string[];
}

/** A file as the compile writes it with the links of the project. */
export interface WrittenFile extends LinkedParagraphs {
  /** The number of each link, in order. None for one that a layout or plain text writes. */
  numbers: (number | undefined)[];
}

/** What a compile writes as the address of each link that has a number. */
const ADDRESS = 'link-';

/** Compiles a model to files, each with its name. */
export type CompilesFiles = (model: ScrivenerModel) => Promise<{ name: string; text: string }[]>;

/** The paragraphs and links of each compiled file, by its name. */
async function paragraphsByFile(
  model: ScrivenerModel,
  compile: CompilesFiles,
): Promise<Map<string, LinkedParagraphs>> {
  const files = await compile(model);
  return new Map(files.map(({ name, text }) => [name, linkedParagraphs(text)]));
}

/**
 * Each file as the compile writes it, with the number of each link of the project. A second
 * compile, which writes each number as the link's address, tells which link is which.
 */
export async function writtenFiles(
  model: ScrivenerModel,
  { documents, unread }: NumberedLinks,
  compile: CompilesFiles,
): Promise<Map<string, WrittenFile>> {
  const numbers = new Map<string, number>();
  const plain = changedLinks(documents, (link) =>
    isNumbered(link.target) && unread.has(link.target.asWords) ? link : withoutNumber(link),
  );
  const addressed = changedLinks(documents, (link): MarkupNode => {
    if (!isNumbered(link.target) || unread.has(link.target.asWords)) {
      return link;
    }
    const address = `${ADDRESS}${link.target.asWords}`;
    numbers.set(address, link.target.asWords);
    return { ...link, target: { kind: 'address', address } };
  });
  const written = await paragraphsByFile(holding(model, plain), compile);
  const byNumber = await paragraphsByFile(holding(model, addressed), compile);
  return new Map(
    [...written].map(([name, paragraphs]) => [
      name,
      { ...paragraphs, numbers: byNumber.get(name)!.links.map(({ url }) => numbers.get(url)) },
    ]),
  );
}

/** The links of a file, without one for each link that the compile writes of itself. */
export function ownLinks({ links }: LinkedParagraphs, written: readonly FoundLink[]): FoundLink[] {
  const own = [...links];
  for (const { url, words, text } of written) {
    const alike = own.filter((link) => link.url === url && link.words === words);
    const same = alike.find((link) => link.text === text) ?? alike[0];
    if (same) {
      own.splice(own.indexOf(same), 1);
    }
  }
  return own;
}

/** Whether a link of a file is one of the project, to the same place on words that a person changed. */
const isChanged = (link: FoundLink, now: FoundLink) =>
  link.url === now.url && (shareWord(link.words, now.words) || isBetweenSame(link, now));

/**
 * The links of the project that a file lacks, by their numbers. The file has a link where the
 * link's words went to are in a link, to the same place or to another that a person gave it.
 *
 * @param made - The links of the file that a tool after the compile made.
 */
export function lackingIn(
  file: string,
  written: WrittenFile,
  now: LinkedParagraphs,
  made: readonly FoundLink[] = [],
): Map<number, LackingLink> {
  const numbered = written.links.flatMap((link, at) => {
    const number = written.numbers[at];
    return number === undefined ? [] : [{ link, number }];
  });
  const compiles = written.links.filter((_, at) => written.numbers[at] === undefined);
  const own = ownLinks(now, [...compiles, ...made]);
  const theirs = now.links.filter((link) => !own.includes(link));
  const found = new Set<FoundLink>();
  const gone = numbered.filter(({ link }) => {
    if (link.words === '') {
      const same = own.find(
        (each) => !found.has(each) && each.words === '' && each.url === link.url,
      );
      found.add(same ?? link);
      return same === undefined;
    }
    const was = outside(placesLike(link, written.texts), compiles);
    const here = was.find((place) => isAt(place, link))!;
    const { places } = wentTo(here, was, outside(placesLike(link, now.texts), theirs));
    const linked = places.map((place) => own.find((each) => isOver(place, each)));
    for (const each of linked.length === 1 ? linked : []) {
      found.add(each ?? link);
    }
    if (places.length > 0) {
      const same = linked.find((each) => each?.url === link.url && !found.has(each));
      found.add(same ?? link);
      return same === undefined && linked.includes(undefined);
    }
    const changed = own.find((each) => !found.has(each) && isChanged(link, each));
    found.add(changed ?? link);
    return changed === undefined;
  });
  const whichOf = ({ url, words }: FoundLink, number: number): Pick<KeptLink, 'which'> => {
    const alike = numbered.filter(({ link }) => link.url === url && link.words === words);
    const at = alike.findIndex((each) => each.number === number) + 1;
    return alike.length === 1 ? {} : { which: { at, of: alike.length } };
  };
  return new Map(
    gone.map(({ link, link: { url, words }, number }) => [
      number,
      {
        file,
        text: words,
        address: url,
        ...whichOf(link, number),
        isAsked: own.length > 0,
        hasNew: own.some((each) => each.url === url && !found.has(each)),
      },
    ]),
  );
}

/**
 * The model to ingest files with, where its compile converts no links: one that converts them, but
 * for each link that a file lacks. The compile can have written the file without that link. So
 * the model writes the link as its words, and the project keeps it.
 *
 * @param model - The model that compiles the project.
 * @param files - Where the files are.
 * @param takenOut - The numbers of the links that the person takes out, which the model writes as
 *   links. The file lacks each, so the ingest takes it out of the project.
 * @throws Error When the read of a file fails, as the files give it.
 */
export async function linkPlan(
  model: ScrivenerModel,
  { reads, root, field, names }: LinkedFiles,
  takenOut: Iterable<number>,
): Promise<LinkPlan> {
  const out = new Set(takenOut);
  const nothing = { model, lacking: new Map<number, LackingLink>() };
  if (model.settings.text.convertLinks || names.length === 0) {
    return nothing;
  }
  const text = { ...model.settings.text, convertLinks: true };
  const converting = { ...model, settings: { ...model.settings, text } };
  const numbered = await numberedLinks(model);
  if (numbered.documents.size === 0) {
    return { ...nothing, model: converting };
  }
  const compile = async (each: ScrivenerModel) => (await comparedFiles(each, field)).files;
  const lacking = new Map<number, LackingLink>();
  for (const [name, written] of await writtenFiles(converting, numbered, compile)) {
    if (!names.includes(name) || written.numbers.every((number) => number === undefined)) {
      continue;
    }
    const now = linkedParagraphs(await readMarkdown(reads, path.join(root, name)));
    for (const [number, link] of lackingIn(name, written, now)) {
      if (!out.has(number)) {
        lacking.set(number, link);
      }
    }
  }
  const isWords = ({ target }: LinkNode) =>
    isNumbered(target) && (numbered.unread.has(target.asWords) || lacking.has(target.asWords));
  const written = changedLinks(numbered.documents, (link) =>
    isWords(link) ? link : withoutNumber(link),
  );
  return { model: holding(converting, written), lacking };
}

/**
 * What the result says of a link that stays in the project, where the file has its words alone.
 *
 * @param howToTakeOut - What a person can do to take it out, besides a change of the project. The
 *   caller of the ingest or the uncompile gives it, since only that knows how it asks.
 */
export const keptLine = (
  { file, text, address }: KeptLink,
  howToTakeOut: string | undefined,
): string =>
  `${file}: the project keeps the link "${text}" to ${address}, which the file has as plain words. The compile converts no links, so the file does not show whether a person took it out. To take it out, change the project${howToTakeOut === undefined ? '' : `, or ${howToTakeOut}`}.`;

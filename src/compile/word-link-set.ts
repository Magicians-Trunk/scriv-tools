/**
 * The links that a compile writes as their words, in the uncompile of a project with Convert links
 * off. The compile at the last commit writes each link as words, with a number that tells it from
 * the others. So a link goes where its words went, by the rules of an ingest, and a link of a file's
 * own comes in.
 */
import type { DocumentText } from '../document/document.ts';
import { readParagraphs } from '../edit/edit-pieces.ts';
import { mergeDocument } from '../compare/document-merge.ts';
import { changedLines, followedLinks, NO_PLACE } from '../markdown/followed-links.ts';
import type { FollowedLinks, LinkLine, PlaceAnswers } from '../markdown/followed-links.ts';
import { keptLine, lackingIn, ownLinks, writtenFiles } from '../markdown/kept-links.ts';
import type { CompilesFiles, LackingLink, LinkPlan } from '../markdown/kept-links.ts';
import { linkedParagraphs } from '../markdown/linked-paragraphs.ts';
import { keptLinks } from '../markdown/link-questions.ts';
import {
  changedLinks,
  holding,
  linksIn,
  numberedLinks,
  plainLinks,
  withoutNumber,
} from '../markdown/numbered-links.ts';
import type { NumberedLinks } from '../markdown/numbered-links.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { indexBinder } from '../project/project.ts';
import { isNumbered, linkAddress } from '../rtf/link-target.ts';
import type { LinkTarget } from '../rtf/link-target.ts';
import { markupText } from '../rtf/markup.ts';
import { same } from '../rtf/rich-text.ts';
import { withoutLinks } from '../rtf/text-links.ts';
import type { ChangeSet, ItemBack, WordLinkLine } from './change-set.ts';

/** A file as the whole compile wrote it, and now. */
export interface FileSaid {
  /** Its path at the last commit. */
  name: string;
  /** Its path now. */
  now: string;
  /** Its text as the whole compile wrote it. */
  piped: string;
  /** Its text now. */
  markdown: string;
  /** Whether a tool after Write changed Write's text. */
  isRewritten: boolean;
}

/** The project at the last commit, whose compile writes each link as its words. */
export interface WordModel {
  /** The project as git committed it. */
  committed: ScrivenerModel;
  /** The same project, with a number on each link. */
  model: ScrivenerModel;
  numbered: NumberedLinks;
}

/** What a person said of the links, by their numbers. */
export interface WordLinkAnswers {
  /** The links that the person takes out. */
  linksTakenOut?: ReadonlySet<number>;
  /** The place that each link goes to. */
  linkPlaces?: PlaceAnswers;
  /** What a person can do to take a link out that stays, as `LinkAsking` has it. */
  howToTakeOut?: string;
}

/** The project at the last commit with a number on each link, where its compile converts no links. */
export async function wordModel(committed: ScrivenerModel): Promise<WordModel | undefined> {
  if (committed.settings.text.convertLinks) {
    return undefined;
  }
  const numbered = await numberedLinks(committed);
  return { committed, model: holding(committed, numbered.documents), numbered };
}

/** A model whose compile converts links. */
export const converting = (model: ScrivenerModel): ScrivenerModel => ({
  ...model,
  settings: { ...model.settings, text: { ...model.settings.text, convertLinks: true } },
});

/** The model to read the files by, and what each file says of the links. */
export interface WordLinkPlan extends LinkPlan {
  /** Whether a file has a link of its own, so that the model converts links. */
  converts: boolean;
}

/**
 * The model to read the files by, and what each file says of the links. Where a file has a link of
 * its own, the model converts links, so that the link comes in. The model writes each link that such
 * a file shows as a link too. Where a tool rewrote the file, the tool's text has no such link, so
 * the model holds only its words, and the file's own link takes its place. It writes each other link
 * of the project as its words, as the compile did.
 */
export async function wordLinkPlan(
  { committed, model, numbered }: WordModel,
  files: readonly FileSaid[],
  compile: CompilesFiles,
): Promise<WordLinkPlan> {
  const linked = files
    // A file as the compile wrote it has no link of its own, so nothing reads it.
    .filter(({ piped, markdown }) => piped !== markdown)
    .map(({ piped, markdown, ...file }) => ({
      ...file,
      base: linkedParagraphs(piped),
      held: linkedParagraphs(markdown),
    }))
    .filter(({ base, held }) => ownLinks(held, base.links).length > 0);
  const lacking = new Map<number, LackingLink>();
  if (linked.length === 0) {
    return { model, lacking, converts: false };
  }
  const written = await writtenFiles(converting(committed), numbered, compile);
  const shown = new Set<number>();
  const replaced = new Set<number>();
  for (const { name, now, isRewritten, base, held } of linked) {
    const file = written.get(name)!;
    const compiles = file.links.filter((_, at) => file.numbers[at] === undefined);
    const lacks = lackingIn(now, file, held, ownLinks(base, compiles));
    for (const [number, link] of lacks) {
      lacking.set(number, link);
    }
    for (const number of file.numbers) {
      if (number !== undefined && !lacks.has(number)) {
        (isRewritten ? replaced : shown).add(number);
      }
    }
  }
  const goes = (target: LinkTarget) => isNumbered(target) && replaced.has(target.asWords);
  const left = [...numbered.documents].map(
    ([item, document]) =>
      [item, changedLines(document, (line) => withoutLinks(line, goes))] as const,
  );
  const documents = changedLinks(new Map(left), (link) =>
    isNumbered(link.target) && shown.has(link.target.asWords) ? withoutNumber(link) : link,
  );
  return { model: holding(converting(committed), documents), lacking, converts: true };
}

/** The item that holds each link, by the link's number. */
const itemsByNumber = ({ documents }: NumberedLinks): Map<number, string> =>
  new Map(
    [...documents].flatMap(([item, document]) =>
      linksIn(document).flatMap(({ target }) =>
        isNumbered(target) ? [[target.asWords, item] as const] : [],
      ),
    ),
  );

/** The edits of a change set with an edit for each item that only gives a link away. */
async function withTakenOut(
  backs: readonly ItemBack[],
  { model, lacking }: LinkPlan,
  items: ReadonlyMap<number, string>,
  { linksTakenOut = new Set() }: WordLinkAnswers,
): Promise<ItemBack[]> {
  const all = [...backs];
  for (const number of linksTakenOut) {
    const item = items.get(number)!;
    const at = all.findIndex((back) => back.item === item);
    if (all[at]?.theirs === undefined) {
      const theirs = await model.documents.promises.text(item);
      const back = { ...(all[at] ?? { item, file: lacking.get(number)!.file }), theirs };
      all.splice(at === -1 ? all.length : at, 1, back);
    }
  }
  return all;
}

/** How many links of a document have the words and the address of another link. */
function countLike(document: DocumentText, number: number, among: DocumentText): number {
  const like = linksIn(among).find(
    ({ target }) => isNumbered(target) && target.asWords === number,
  )!;
  return linksIn(document).filter(
    ({ target, content }) =>
      linkAddress(target) === linkAddress(like.target) &&
      markupText(content) === markupText(like.content),
  ).length;
}

/** The documents of an item: at the last commit with numbers, now, and with the changes. */
interface ItemVersions {
  committed: DocumentText;
  now: DocumentText;
  after: DocumentText;
}

/**
 * Whether a line on a link is true of the project now. The project can have changed the link since
 * the last commit.
 */
function isTrue({ committed, now, after }: ItemVersions, number: number, isOut: boolean): boolean {
  if (same(plainLinks(committed), now)) {
    return true;
  }
  const count = countLike(now, number, committed);
  return isOut ? countLike(after, number, committed) < count : count > 0;
}

/** Whether a line on a link is true of the project now, which can lack its item. */
async function isTrueNow(
  { numbered, project, items }: Settling,
  merged: ReadonlyMap<string, DocumentText>,
  number: number,
  isOut: boolean,
): Promise<boolean> {
  const item = items.get(number)!;
  if (!indexBinder(project.project.binder).byId.has(item)) {
    return false;
  }
  const now = await project.documents.promises.text(item);
  const committed = numbered.documents.get(item)!;
  return isTrue({ committed, now, after: merged.get(item) ?? now }, number, isOut);
}

/** Finds what the lines on the links that went or stay say of the project now. */
async function linesOf(
  { followed, kept }: { followed: FollowedLinks; kept: readonly LinkLine[] },
  settling: Settling,
  merged: ReadonlyMap<string, DocumentText>,
): Promise<{ left: WordLinkLine[]; out: WordLinkLine[] }> {
  const named = async (lines: readonly LinkLine[], isOut: boolean) => {
    const found: WordLinkLine[] = [];
    for (const { number, line } of lines) {
      if (await isTrueNow(settling, merged, number, isOut)) {
        found.push({ item: settling.items.get(number)!, line });
      }
    }
    return found;
  };
  return {
    left: await named([...followed.left, ...kept], false),
    out: await named(followed.out, true),
  };
}

/**
 * Whether two versions of a document read the same: their words, looks, links and comments. A link
 * that a file has as the project has it comes back without the fonts of its words.
 */
const readsAs = ({ project }: ScrivenerModel, one: DocumentText, other: DocumentText): boolean =>
  same(readParagraphs(project, one), readParagraphs(project, other)) &&
  same(one.comments, other.comments);

/** What the links of a change set settle by. */
interface Settling extends Pick<WordModel, 'numbered'> {
  /** The project now. */
  project: ScrivenerModel;
  /** The item that holds each link, by the link's number. */
  items: ReadonlyMap<number, string>;
}

/**
 * The change set with each link that the compile writes as its words where the words went, and with
 * what a person has to know of each. Its texts have no numbers.
 *
 * @param set - The change set, whose texts have the numbers of the links.
 * @param words - The project at the last commit.
 * @param plan - The model that read the files, and what each file says of the links.
 * @param project - The project now.
 * @param answers - What the person said of the links.
 */
export async function withWordLinksSettled(
  set: ChangeSet,
  { committed, numbered }: WordModel,
  plan: LinkPlan,
  project: ScrivenerModel,
  answers: WordLinkAnswers,
): Promise<ChangeSet> {
  const items = itemsByNumber(numbered);
  const { linksTakenOut = [], linkPlaces = [] } = answers;
  const ties = set.ties.map(({ rename }) => rename);
  const backs = await withTakenOut([...set.items, ...ties], plan, items, answers);
  const seen = backs.map((back) =>
    back.theirs ? { ...back, text: { document: back.theirs, conflicts: [] } } : back,
  );
  const places: PlaceAnswers = new Map([
    ...linkPlaces,
    ...[...linksTakenOut].map((number) => [number, NO_PLACE] as const),
  ]);
  const followed = await followedLinks(plan, { ...set, items: seen }, (file) => file, places);
  const kept = await keptLinks({ plan, followed });
  const merged = new Map<string, DocumentText>();
  const texts = new Map<string, DocumentText>();
  const settled: ItemBack[] = [];
  for (const [at, { theirs, ...back }] of backs.entries()) {
    if (theirs === undefined) {
      settled.push(back);
      continue;
    }
    const base = await committed.documents.promises.text(back.item);
    const made = plainLinks(followed.set.items[at]!.text!.document);
    const now = readsAs(committed, base, made) ? base : made;
    const text = await mergeDocument(
      committed.project,
      base,
      await project.documents.promises.text(back.item),
      now,
    );
    merged.set(back.item, text.document);
    texts.set(back.item, now);
    settled.push({ ...back, text });
  }
  const settling = { numbered, project, items };
  for (const number of kept.keys()) {
    if (!(await isTrueNow(settling, merged, number, false))) {
      kept.delete(number);
    }
  }
  const lines = [...kept].map(([number, link]) => ({
    number,
    line: keptLine(link, answers.howToTakeOut),
  }));
  const isTied = ({ item }: ItemBack) => ties.some((tie) => tie.item === item);
  const said = {
    kept,
    unsure: followed.unsure,
    items,
    ...(await linesOf({ followed, kept: lines }, settling, merged)),
  };
  const isSaid = kept.size + followed.unsure.size + said.left.length + said.out.length > 0;
  return {
    ...set,
    items: settled.filter((back) => !isTied(back)),
    documents: followed.set.documents.map((made) => ({ ...made, text: plainLinks(made.text) })),
    ties: set.ties.map(({ rename, replace }) => ({
      rename: settled.find(({ item }) => item === rename.item)!,
      replace: { ...replace, document: { ...replace.document, text: texts.get(rename.item)! } },
    })),
    ...(isSaid ? { wordLinks: said } : {}),
  };
}

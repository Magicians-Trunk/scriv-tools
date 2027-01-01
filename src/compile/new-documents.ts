/**
 * The new documents that new headings in a compiled file make. A heading that came is a new
 * document where the compile, with a new item at a place in the binder, writes that item's title
 * as the heading (see `headingResult`). Anywhere else it is text of the item it is in. A new
 * document's text is what follows its heading, up to the next new document's heading or the end
 * of the text of the item it is in, which so loses that text. The new documents of a file map
 * back together, as one compile, or none does.
 */
import { partedReasons } from './moved-paragraphs.ts';
import * as path from 'pathe';
import type { BinderItem } from '../binder/binder-item.ts';
import { setCustomValue } from '../binder/item-metadata.ts';
import type { DocumentText } from '../document/document.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { binderIndex } from '../project/held-index.ts';
import { indexBinder } from '../project/project.ts';
import { fileBlocks } from './compiled-joins.ts';
import { newItemTargetFile } from './target-file.ts';
import { blockPlace, ownerOf } from './compiled-changes.ts';
import type { CompiledChange } from './compiled-changes.ts';
import { checkedGroups, checkModel, groupTexts, makersOf } from './document-groups.ts';
import type { Ready } from './document-groups.ts';
import { markdownHeadings } from './heading-anchors.ts';
import { documentName, headingRules } from './heading-rules.ts';
import type { HeadingKey, UnsureHeading } from './heading-rules.ts';
import { choiceRuled } from './ruled-choice.ts';
import type { LetterCase } from './section-layout.ts';
import { pendingOf } from './pending-headings.ts';
import type { Pending } from './pending-headings.ts';
import { besideOf, headingResult, withDocuments } from './document-places.ts';
import type { DocumentPlace, Fitting, HeadingResult, Placed } from './document-places.ts';
import { holdsHalf } from './moved-notes.ts';
import type { NoMapBack } from './no-map-back.ts';
import { documentKey } from './other-halves.ts';
import type { Committed, NamedFile, ReadFile } from './recompile.ts';

export type { DocumentPlace } from './document-places.ts';

/** A document that a new heading in a compiled file makes. */
export interface NewDocument {
  /**
   * The new item, as the project would hold it: its binder ID, its title from the heading, its
   * TargetFile, the label, status and compile flag of the item beside or above it, and a section
   * type only where it needs one pinned.
   */
  item: BinderItem;
  /** Where it goes in the binder. */
  place: DocumentPlace;
  /**
   * The IDs of the list collections it joins, each right after the item beside or above it: those
   * that hold that item, which the compile's filter and group read.
   */
  collections: string[];
  /** The subdocuments of the item beside it that move into it, in their order, where any do. */
  moves?: string[];
  /** The compiled file that the heading is in. */
  file: string;
  /** Its text, from the blocks after the heading. */
  text: DocumentText;
  /** The binder ID of the item that some of its text moves out of. None where all of it is new. */
  takesFrom?: string;
}

/** The new documents of one compiled file, and the changes that make them. */
export interface NewDocuments {
  /** Each new document, in reading order. */
  documents: NewDocument[];
  /**
   * Each change that a new document makes or explains, with that document's place in
   * `documents`. A change it explains is one the compile writes because of it, such as a line
   * of a table of contents.
   */
  made: Map<CompiledChange, number>;
  /** Each change that would make a document but cannot map back, with why. */
  noMapBack: Map<CompiledChange, NoMapBack[]>;
  /**
   * The blocks of each item's text that move into a new document, each as a change that takes the
   * block out of the item, in reading order.
   */
  moved: CompiledChange[];
  /** The new document that takes each block of `moved`, by its place in `documents`. */
  takers: Map<CompiledChange, number>;
  /**
   * The project as committed with the new documents, and without the blocks that move into them.
   * None where no new document maps back.
   */
  model?: ScrivenerModel;
  /** Each change whose heading the person can say more of, to bring it back, in reading order. */
  unsureHeadings: Map<CompiledChange, UnsureHeading>;
  /** Each change that the new documents explain together, but no one of them can be told to make. */
  unsure: Set<CompiledChange>;
}

/**
 * What each new heading comes to, by the model the places are probed in, the new documents before
 * it, the item it follows and its Markdown: kept between the two passes over one file, so that
 * each place is probed once in each model.
 */
export type Places = Map<ScrivenerModel, Map<string, HeadingResult | undefined>>;

/** A new document's heading, its place, and the changes and compiled text that it takes. */
export type Segment = Pending & Placed & { key: HeadingKey };

/**
 * The items whose title a new heading holds, as the compile writes it at the heading's place, where
 * the heading may be one of theirs, renumbered: none where it can't. `letters` is the case that the
 * layout there writes titles in.
 */
export type LeftOut = (
  heading: CompiledChange,
  title: string,
  letters: LetterCase,
) => readonly string[] | undefined;

/** The text under a heading that ends at a place, up to the next heading. */
const textUnder = (markdown: string, headings: readonly { start: number }[], end: number) =>
  markdown.slice(end, headings.find(({ start }) => start >= end)?.start);

/**
 * The new documents of a file's new headings, each decided in reading order, with the new
 * documents before it in the file. A heading that no place writes is text of the new document
 * before it after the same item, or of the item. The places are probed in `committed`'s model. One
 * that cannot map back ends the new document before it. A heading that `leftOut` gives items for is
 * no new document. Where it gives one item, the heading stands for that item, which the headings
 * after it in its run follow. Where it gives more, the heading stands for no item that can be told,
 * and the headings after it go on.
 */
export async function segmentsOf(
  committed: Committed,
  file: NamedFile,
  markdown: string,
  pending: Pending[],
  { noMapBack, unsureHeadings }: Pick<NewDocuments, 'noMapBack' | 'unsureHeadings'>,
  places: Places,
  leftOut: LeftOut = () => undefined,
): Promise<Segment[]> {
  const segments: Segment[] = [];
  const probed = places.get(committed.model) ?? new Map<string, HeadingResult | undefined>();
  places.set(committed.model, probed);
  // The item that the next new heading after each item's compiled text follows.
  const last = new Map<string, string>();
  // The headings before that wait for a place or a title.
  const waiting: UnsureHeading[] = [];
  let open: Segment | undefined;
  const { source } = committed.model.order ?? {};
  const { file: now } = file.headings;
  const headings = pending.length === 0 ? [] : markdownHeadings(markdown, true);
  for (const each of pending) {
    const { start, end } = each.heading.now!;
    if (open?.followed !== each.followed) {
      open = undefined;
    }
    const current = last.get(each.followed) ?? each.followed;
    const block = markdown.slice(start, end);
    const inWords = file.notes.holdsNew(block);
    if (inWords || holdsHalf(file.marked, markdown, each.texts, file.halves)) {
      for (const change of [each.heading, ...each.texts]) {
        noMapBack.set(change, [{ reason: inWords ? 'footnote-in-words' : 'footnote-half' }]);
      }
      open = undefined;
      continue;
    }
    const same = headings.filter(
      (other) => other.start < start && markdown.slice(other.start, other.end) === block,
    );
    const heading: HeadingKey = { file: now, heading: block, nth: same.length };
    const under = textUnder(markdown, headings, end);
    const names = new Map(segments.map(({ item, key: own }) => [item.id, documentName(own)]));
    const key = JSON.stringify([segments.map(({ item }) => item.id), current, heading]);
    if (!probed.has(key)) {
      const rules = headingRules(heading, file.headings, source);
      const nameOf = (id: string) => names.get(id) ?? id;
      const placing = [committed, segments, current, file.name, block, rules, nameOf] as const;
      probed.set(key, await headingResult(...placing));
    }
    const result = probed.get(key);
    if (result === undefined) {
      open?.texts.push(each.heading, ...each.texts);
      if (open !== undefined) {
        open.end = each.end;
      }
      continue;
    }
    const written = 'noMapBack' in result ? result.written : result;
    const items = written && leftOut(each.heading, written.title, written.letters);
    if (items !== undefined) {
      if (items.length === 1) {
        last.set(each.followed, items[0]!);
      }
      open = undefined;
      continue;
    }
    if ('noMapBack' in result) {
      for (const change of [each.heading, ...each.texts]) {
        noMapBack.set(change, result.noMapBack);
      }
      if (result.choice !== undefined) {
        const model = withDocuments(committed.model, segments, new Map());
        const choice = choiceRuled(model, result.choice, waiting, names);
        const unsure = { ...heading, in: each.followed, under, ...choice };
        unsureHeadings.set(each.heading, unsure);
        waiting.push(unsure);
      }
      open = undefined;
      continue;
    }
    const before = same.map((other) => textUnder(markdown, headings, other.end));
    nameNew(committed, now, result, block, [...before, under]);
    const { place, item, collections, moves } = result;
    open = { ...each, key: heading, place, item, collections, moves };
    last.set(each.followed, item.id);
    segments.push(open);
  }
  return segments;
}

/**
 * Gives the item of a new heading its title and its ID.
 *
 * @param under - The text under each earlier heading that reads the same, and then under this one.
 */
function nameNew(
  committed: Committed,
  now: string,
  { item, title }: Pick<Fitting, 'item' | 'title'>,
  block: string,
  under: string[],
): void {
  const [own, ...before] = under.map((text) => `${block}${text}`).toReversed();
  item.id = committed.newIds(path.relative(committed.output, now), own!, before);
  item.title = title;
}

/** The new documents, each with its text, and the TargetFile that the file's path now gives it. */
async function documentsOf(
  committed: Committed,
  now: string,
  blank: ScrivenerModel,
  segments: Segment[],
  texts: ReadonlyMap<string, DocumentText>,
): Promise<NewDocument[]> {
  const { model, field } = committed;
  const relative = path.relative(committed.output, now);
  const index = indexBinder(blank.project.binder);
  const documents: NewDocument[] = [];
  for (const { item, place, collections, moves = [] } of segments) {
    const shown = structuredClone(item);
    if (field !== undefined) {
      const beside = index.byId.get(besideOf(place))!;
      const value = beside.metadata?.custom[field];
      const file = await newItemTargetFile(value, relative, item, model.documents.promises);
      setCustomValue(shown, field, file);
    }
    const text = texts.get(item.id)!;
    const taking = moves.length === 0 ? {} : { moves };
    documents.push({ item: shown, place, collections, ...taking, file: now, text });
  }
  return documents;
}

/** The place of the new document that takes a block out of the item it follows. */
const takerOf = (segments: readonly Segment[], { part, was }: CompiledChange) =>
  segments.findIndex(
    ({ followed, start, end }) =>
      ownerOf(part) === followed && was!.start >= start && was!.end <= end,
  );

/** Puts each change of some new documents among those that cannot map back, with why. */
function refuse({ noMapBack }: NewDocuments, segments: readonly Segment[], why: NoMapBack[]): void {
  for (const { heading, texts } of segments) {
    for (const change of [heading, ...texts]) {
      noMapBack.set(change, why);
    }
  }
}

/** The new documents that still need a place. It refuses each one that the file's run keeps out. */
function placingOf(
  found: NewDocuments,
  all: readonly Segment[],
  { parted, held }: Pick<ReadFile, 'parted' | 'held'>,
  now: string,
): Segment[] {
  return all.filter((segment) => {
    const changes = [segment.heading, ...segment.texts];
    const keys = changes.flatMap((each) => (each.now ? [documentKey(now, each.now.start)] : []));
    const key = keys.find((each) => held.has(each));
    const reasons = [...partedReasons(changes, parted), ...(key ? held.get(key)! : [])];
    if (reasons.length > 0) {
      refuse(found, [segment], reasons);
    }
    return reasons.length === 0;
  });
}

/**
 * The new documents that the new headings of a compiled file make. A heading that came, where the
 * compile writes a new item's title as that heading at one place in the binder, makes a new
 * document there. What follows it, up to the next new document's heading or the end of the text
 * of the item it is in, is the new document's text, and that item no longer holds it. A heading
 * that no place writes stays text. Only the changes whose pairing can be told make new documents,
 * but the compile with them may make any of the file's changes. Each heading is decided with the
 * new documents before it in the file. The project with them all, and without the items whose
 * whole compiled text went, must compile to the file. Where it does not, the new documents after
 * each item map back on their own, in reading order, with those before them that do. A new
 * document that takes a paragraph from an item whose text can't map back stays out too.
 *
 * @param committed - The compile at the last commit.
 * @param base - The project as committed without the items whose whole compiled text went, as the
 *   change set leaves them, where each heading's places are probed and the new documents go for
 *   the check.
 * @param project - The project now, which must still hold the items the new documents go beside.
 * @param file - The compiled file, as the compile at the last commit wrote it, and how its
 *   headings are read in the second pass.
 * @param now - The file's path now.
 * @param markdown - The file's Markdown now.
 * @param changes - The file's changes from the second pass, in reading order, those that can't be
 *   told apart included.
 * @param places - What each new heading came to in the first pass.
 * @param gone - The changes that come with the items whose whole compiled text went, which no new
 *   document makes or explains.
 * @returns The new documents, the changes that make or explain them, the blocks that move out of
 *   an item, and why those that cannot map back cannot.
 */
export async function newDocuments(
  committed: Committed,
  base: ScrivenerModel,
  project: ScrivenerModel,
  file: ReadFile,
  now: string,
  markdown: string,
  changes: CompiledChange[],
  places: Places,
  gone: ReadonlySet<CompiledChange>,
): Promise<NewDocuments> {
  const found: NewDocuments = {
    documents: [],
    made: new Map(),
    noMapBack: new Map(),
    moved: [],
    takers: new Map(),
    unsureHeadings: new Map(),
    unsure: new Set(),
  };
  const { was, now: nodes } = fileBlocks(file.marked, markdown, committed.styles);
  const blocks = was.map(blockPlace);
  const ours = binderIndex(project.project.binder).byId;
  const sure = changes.filter(({ unsure }) => unsure === undefined);
  const pending = pendingOf(file.marked, markdown, nodes, blocks, sure);
  const probe = { ...committed, model: base };
  const all = await segmentsOf(probe, file, markdown, pending, found, places);
  const blank = withDocuments(committed.model, all, new Map());
  const ready: Ready[] = [];
  const placing = placingOf(found, all, file, now);
  for (const segments of Map.groupBy(placing, ({ followed }) => followed).values()) {
    const kept = (id: string) => ours.has(id) || segments.some(({ item }) => item.id === id);
    const beside = segments.map(({ place }) => besideOf(place));
    const result = [segments[0]!.followed, ...beside].every(kept)
      ? await groupTexts(committed, file, markdown, blank, segments, blocks)
      : { noMapBack: [{ reason: 'not-in-project' } as const] };
    if ('noMapBack' in result) {
      refuse(found, segments, result.noMapBack);
    } else {
      ready.push(result);
    }
  }
  if (ready.length === 0) {
    return found;
  }
  const checked = await checkedGroups(committed, file, markdown, base, changes, ready);
  for (const { group, noMapBack } of checked.refused) {
    refuse(found, group.segments, noMapBack);
  }
  if (checked.explains === undefined) {
    return found;
  }
  const { segments, texts, model } = checkModel(base, checked.kept);
  found.model = model;
  found.documents = await documentsOf(committed, now, blank, segments, texts);
  found.moved = checked.kept.flatMap((each) => each.moved);
  found.takers = new Map(found.moved.map((block) => [block, takerOf(segments, block)]));
  for (const [block, at] of found.takers) {
    found.documents[at]!.takesFrom = ownerOf(block.part)!;
  }
  for (const [at, { heading, texts: after }] of segments.entries()) {
    for (const change of [heading, ...after]) {
      found.made.set(change, at);
    }
  }
  // A change the new documents explain goes with the one that makes it alone, and is unsure where
  // no one of them does. One whose pairing can't be told stays unsure, though they explain it, and
  // one that comes with an item that went stays with that item.
  const rest = [...checked.explains].filter(
    (change) => !found.made.has(change) && change.unsure === undefined && !gone.has(change),
  );
  const maker =
    segments.length === 1 || rest.length === 0
      ? () => 0
      : await makersOf(committed, file, markdown, base, { segments, texts }, changes);
  for (const change of rest) {
    const at = maker(change);
    if (at === undefined) {
      found.unsure.add(change);
    } else {
      found.made.set(change, at);
    }
  }
  return found;
}

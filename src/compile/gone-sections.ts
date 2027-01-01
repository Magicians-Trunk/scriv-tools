/**
 * The sections whose whole compiled text went from a file, title and text, and the changes that
 * come with them. Each is a tie between the fixes that compile to the file: the item moved to the
 * Trash, with its subdocuments that still compile left in its place, and its Include in Compile
 * turned off.
 */
import type { BinderItem } from '../binder/binder-item.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { indexBinder } from '../project/project.ts';
import type { CompiledChange } from './compiled-changes.ts';
import { ofItem, ownerOf } from './compiled-changes.ts';
import { withoutItems } from './document-places.ts';
import { compileScopeSchema } from './compile-settings.ts';
import type { PickedSection, SectionAnswer, SectionFix, TrashMove } from './section-fixes.ts';
import type { MarkedFile } from './compile-files.ts';
import { explainedBy, fileIn, recompiledFiles } from './recompile.ts';
import type { Committed, ReadFile } from './recompile.ts';

/** A binder with items moved to the Trash, and the subdocuments that move out of them. */
export interface Trashed {
  /** The binder without the items, each item's subdocuments that stay in its place. */
  binder: BinderItem[];
  /** The subdocuments that move out, in order, each with the nearest item above it that goes. */
  moves: { move: TrashMove; from: string }[];
}

/**
 * The binder with the items of `ids` taken out to the Trash. The subdocuments of each that are not
 * among them stay, in its place and in order, so that they don't go to the Trash with it.
 */
export function trashed(binder: readonly BinderItem[], ids: ReadonlySet<string>): Trashed {
  const moves: Trashed['moves'] = [];
  // `out` is the outermost item that goes above the items, and `from` the nearest.
  type Above = { out: string; from: string } | undefined;
  const kept = (items: readonly BinderItem[], above: Above): BinderItem[] =>
    items.flatMap((item) => {
      if (ids.has(item.id)) {
        return kept(item.children, { out: above?.out ?? item.id, from: item.id });
      }
      if (above !== undefined) {
        moves.push({ move: { item: item.id, place: above.out }, from: above.from });
      }
      return [{ ...item, children: kept(item.children, undefined) }];
    });
  return { binder: kept(binder, undefined), moves };
}

/** The items whose whole compiled text went, the changes that come with them, and their fixes. */
export interface GoneSections {
  /** The items, in reading order, each with its fixes that compile to the file. */
  items: Map<string, SectionFix[]>;
  /** Each change that comes with them, with the items it comes with. */
  changes: Map<CompiledChange, string[]>;
  /**
   * The project as committed with a fix of each item: the picked one, or else the first. An item with
   * no fix is left out of the compile.
   */
  model: ScrivenerModel;
  /** The fix that the person picked for each item, where they did, and it is offered. */
  picked: PickedSection[];
  /** Whether the picked fixes compile to the file one by one, and to other text together. */
  isOther: boolean;
}

/** A compiled file, for what a fix in another file does to it. */
export interface OtherFile {
  /** Its path, as the compile at the last commit gives it. */
  name: string;
  /** Its path now. */
  file: string;
  /** Its text at the last commit, as the compile writes it. */
  was: string;
  /** Its text now. */
  now: string;
}

/** What each item becomes in a trial: the items that move to the Trash, and those left out. */
interface Outs {
  trash: ReadonlySet<string>;
  exclude: ReadonlySet<string>;
}

/** The model with some items in the Trash, and others left out of the compile. */
function withOuts(model: ScrivenerModel, { trash, exclude }: Outs): ScrivenerModel {
  const left = withoutItems(model, exclude);
  const { binder } = trashed(left.project.binder, trash);
  return { ...left, project: { ...left.project, binder } };
}

/** What a trial makes: the changes of the file that it explains, and the other files it changes. */
interface Trial {
  explains: Set<CompiledChange>;
  others: string[];
}

/** The files besides the one at hand that a model compiles to other text than they held and hold, by their paths now. */
function changedFiles(files: readonly MarkedFile[], others: readonly OtherFile[]): string[] {
  const texts = new Map(files.map(({ name, marked }) => [name, marked.text]));
  return others.flatMap(({ name, file, was, now }) => {
    const text = texts.get(name);
    return text !== was && text !== now ? [file] : [];
  });
}

/** The items in `ids` that are under an item, with none of `ids` between, in binder order. */
function innerOf(model: ScrivenerModel, id: string, ids: ReadonlySet<string>): string[] {
  const under = ({ children }: BinderItem): string[] =>
    children.flatMap((child) => (ids.has(child.id) ? [child.id] : under(child)));
  return under(indexBinder(model.project.binder).byId.get(id)!);
}

/** What the trial of the fixes reads. */
interface Trying {
  committed: Committed;
  file: ReadFile;
  markdown: string;
  own: readonly CompiledChange[];
  changes: readonly CompiledChange[];
  others: readonly OtherFile[];
}

/** Compiles the project with some items out, and gives what that makes of the files. */
async function triedOuts(
  { committed, file, markdown, own, changes, others }: Trying,
  outs: Outs,
): Promise<Trial> {
  const files = await recompiledFiles(committed, withOuts(committed.model, outs));
  const explains = explainedBy(committed, file, markdown, fileIn(files, file.name), own, changes);
  return { explains: explains ?? new Set(), others: changedFiles(files, others) };
}

/** What the trials of one fix make. */
interface TriedFix {
  fix: SectionFix['fix'];
  /** The trial that takes it for every item. */
  forAll: Trial;
  /** The trial of each item, with the other fix for the others. None where `forAll` says enough. */
  each?: Map<string, Trial>;
}

/** Each change that a trial explains. */
const explainedIn = (tried: readonly TriedFix[]) =>
  new Set(
    tried.flatMap(({ forAll, each }) =>
      [forAll, ...(each?.values() ?? [])].flatMap(({ explains }) => [...explains]),
    ),
  );

/** What takes one item out by a fix, and the others by the other fix. */
function outsOf(fix: SectionFix['fix'], id: string, items: readonly string[]): Outs {
  const [own, rest] = [new Set([id]), new Set(items.filter((item) => item !== id))];
  return fix === 'trash' ? { trash: own, exclude: rest } : { trash: rest, exclude: own };
}

/**
 * The trials of some fixes. One trial takes a fix for every item. Where that makes less of the file
 * than another trial does, or changes another file, each item has a trial of its own.
 */
async function triedFixes(
  trying: Trying,
  fixes: readonly SectionFix['fix'][],
  items: readonly string[],
): Promise<TriedFix[]> {
  const tried: TriedFix[] = [];
  for (const fix of fixes) {
    const outs = { trash: new Set<string>(), exclude: new Set<string>(), [fix]: new Set(items) };
    tried.push({ fix, forAll: await triedOuts(trying, outs) });
  }
  const isShort = ({ forAll: { explains, others }, each }: TriedFix) =>
    each === undefined &&
    (explains.size === 0 || explains.size < explainedIn(tried).size || others.length > 0);
  let short = items.length === 1 ? undefined : tried.find(isShort);
  while (short !== undefined) {
    short.each = new Map();
    for (const id of items) {
      short.each.set(id, await triedOuts(trying, outsOf(short.fix, id, items)));
    }
    short = tried.find(isShort);
  }
  return tried;
}

/** The items of a fix, and those of the other, as `picked` or else the first fix offered says. */
function outsFor(
  items: ReadonlyMap<string, SectionFix[]>,
  picked: ReadonlyMap<string, SectionFix['fix']>,
): Outs {
  const fixOf = (id: string) => picked.get(id) ?? items.get(id)![0]?.fix;
  const trash = [...items.keys()].filter((id) => fixOf(id) === 'trash');
  return {
    trash: new Set(trash),
    exclude: new Set([...items.keys()].filter((id) => !trash.includes(id))),
  };
}

/**
 * The items of `went` whose whole compiled text went in the second pass too, title and text, and
 * the changes that come with them: each change to an item's title or text with that item, and each
 * other change that a fix compiles to with them all, such as a later section's number. Each item has
 * its own fixes, offered only where the project with it compiles to the file: the item moved to the
 * Trash, with the subdocuments that stay moved to its place, and its Include in Compile turned off,
 * which takes it out only of a compile whose scope is the included items. Which one the change is
 * can't be told where both are. An item whose heading the second pass pairs with one that came is not
 * gone.
 *
 * @param committed - The compile at the last commit.
 * @param file - The compiled file, as the compile at the last commit wrote it.
 * @param now - The file's path now.
 * @param markdown - The file's Markdown now.
 * @param went - The items whose whole compiled text went in the first pass.
 * @param changes - The file's changes from the second pass.
 * @param said - The other compiled files, and the fixes that the person picked.
 */
export async function goneSections(
  committed: Committed,
  file: ReadFile,
  now: string,
  markdown: string,
  went: ReadonlySet<string>,
  changes: CompiledChange[],
  { others, sections }: { others: readonly OtherFile[]; sections: readonly SectionAnswer[] },
): Promise<GoneSections> {
  const { model } = committed;
  const ownOf = (id: string) => changes.filter((change) => ofItem(change, id));
  const order = new Set(changes.flatMap(({ part }) => ownerOf(part) ?? []));
  const ids = [...order].filter(
    (id) => went.has(id) && ownOf(id).every((change) => change.now === undefined),
  );
  const own = ids.flatMap(ownOf);
  const found = new Map(own.map((change) => [change, [ownerOf(change.part)!]]));
  if (ids.length === 0) {
    return { items: new Map(), changes: found, model, picked: [], isOther: false };
  }
  const trying = { committed, file, markdown, own, changes, others };
  const isIncluded = model.settings.scope === compileScopeSchema.enum.Included;
  const tried = await triedFixes(trying, isIncluded ? ['trash', 'exclude'] : ['trash'], ids);
  // A fix compiles to the file only where it makes every change that any fix explains.
  const all = explainedIn(tried);
  const isWhole = ({ explains }: Trial) => explains.size === all.size && all.size > 0;
  const offered = tried.flatMap(({ fix, forAll, each }) =>
    ids.flatMap((id) => {
      const trial = each?.get(id) ?? forAll;
      return isWhole(trial) ? [{ ...trial, fix, id, isNotForAll: !isWhole(forAll) }] : [];
    }),
  );
  for (const change of offered.length === 0 ? [] : all) {
    if (!found.has(change) && change.unsure === undefined) {
      found.set(change, ids);
    }
  }
  const gone = new Set(ids);
  const { moves } = trashed(model.project.binder, gone);
  const inner = new Map(ids.map((id) => [id, innerOf(model, id, gone)]));
  const fixesOf = (id: string) =>
    offered
      .filter((each) => each.id === id)
      .map(({ fix, others: changed, isNotForAll }): SectionFix => ({
        ...(fix === 'trash'
          ? { fix, moves: moves.filter(({ from }) => from === id).map(({ move }) => move) }
          : { fix }),
        ...(inner.get(id)!.length === 0 ? {} : { inner: inner.get(id)! }),
        ...(changed.length === 0 ? {} : { others: changed }),
        ...(isNotForAll ? { isNotForAll } : {}),
      }));
  const items = new Map(ids.map((id) => [id, fixesOf(id)]));
  const picked = ids.flatMap((id): PickedSection[] => {
    const answer = sections.find((each) => each.file === now && each.item === id);
    const fix = items.get(id)!.find((each) => each.fix === answer?.fix);
    return fix === undefined ? [] : [{ ...fix, file: now, item: id }];
  });
  const outs = outsFor(items, new Map(picked.map(({ item, fix }) => [item, fix])));
  const isOther = picked.length > 1 && (await triedOuts(trying, outs)).explains.size !== all.size;
  return { items, changes: found, model: withOuts(model, outs), picked, isOther };
}

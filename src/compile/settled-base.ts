/**
 * What an uncompile measures the files against, where the project already has some of their changes
 * and no commit has them yet. A change is settled where the project compiles to the file, so the next
 * uncompile has nothing to ask of it, and nothing to do.
 */
import type { BinderItem } from '../binder/binder-item.ts';
import type { FileMove } from '../git/file-likeness.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { marksOf } from '../rtf/mark-index.ts';
import { indexBinder } from '../project/project.ts';
import { compiledChanges, ownerOf } from './compiled-changes.ts';
import type { CompiledChange } from './compiled-changes.ts';
import { partAt } from './compiled-parts.ts';
import { fileNames } from './label-names.ts';
import { plainFile } from './plain-file.ts';
import { placeSaid, recompiledFiles } from './recompile.ts';
import type { Committed } from './recompile.ts';
import { movingOf } from './moved-words.ts';
import type { Part, TakenBefore } from './other-halves.ts';
import { PlainTexts } from './stray-words.ts';
import { textHunks, touch } from './word-merge.ts';
import type { MarkedFile } from './compile-files.ts';
import { SettledParts } from './settled-parts.ts';

/** The project with the settled changes, as the uncompile takes the last commit. */
export interface SettledBase {
  model: ScrivenerModel;
  /** The path that the compile at the last commit gave each file, by its path in this one. */
  names: ReadonlyMap<string, string>;
  /** The text of each file, by its path in this one. */
  texts: ReadonlyMap<string, string>;
  /** The settled changes of the items. */
  before: TakenBefore;
}

/** What tells how much of the files the project has. */
interface Sides {
  /** The files as the compile at the last commit wrote them. */
  written: readonly MarkedFile[];
  /** The files that git shows as moved. */
  moved: readonly FileMove[];
  /** Gives a file's text now, without the words of the tools after Write. */
  read: (file: string) => Promise<string | undefined>;
}

/**
 * The changes from the compile at the last commit to a text, each with what it says. A change that
 * `beside` makes too is read as that text has it, so one move is the same change in both.
 */
function changesTo(
  { styles }: Committed,
  file: MarkedFile,
  text: string,
  beside?: string,
): { changes: Map<string, CompiledChange>; named: string } {
  const { marked } = file;
  const named = fileNames(file, text).named(text);
  const changes = compiledChanges(marked, named, { first: true }, styles, beside);
  const keyOf = (change: CompiledChange) =>
    JSON.stringify([change.part, placeSaid(named, change, styles)]);
  return { changes: new Map(changes.map((change) => [keyOf(change), change])), named };
}

/** What a compile of the project makes that the files don't have. */
interface Ahead {
  /** The items whose own edits those are. */
  items: Set<string>;
  /** Whether some of them are of no item, such as edits of the rows of the metadata. */
  hasRows: boolean;
  names: Map<string, string>;
  /** Whether the compile makes any change that the files have. */
  hasSettled: boolean;
  /** Each such change to the text of an item. */
  parts: Part[];
  /** What the files have of each item. */
  shared: SettledParts;
}

/** Takes in a file that one compile alone writes: as settled where the files say so, else its items. */
function addFile(ahead: Ahead, { marked }: MarkedFile, isSettled: boolean): void {
  ahead.hasSettled ||= isSettled;
  const whole = { start: 0, end: marked.text.length };
  const sections = marksOf(marked).of('section').touching(whole);
  for (const { item } of isSettled ? [] : sections) {
    ahead.items.add(item);
  }
}

/** Whether the files have all that a compile makes, and some of it is changed since the last commit. */
const isSettled = ({ items, hasRows, hasSettled }: Ahead) =>
  hasSettled && items.size === 0 && !hasRows;

/** Whether a file has new text in the place of an item that a compile writes nothing of. */
function isReplaced(
  { marked }: MarkedFile,
  there: ReadonlyMap<string, CompiledChange>,
  change: CompiledChange,
): boolean {
  const item = ownerOf(change.part);
  return (
    change.now === undefined &&
    item !== undefined &&
    !marked.marks.some((mark) => mark.kind === 'section' && mark.item === item) &&
    [...there.values()].some((each) => each.now !== undefined && ownerOf(each.part) === item)
  );
}

/**
 * What a compile makes of the files that they don't have, by the items that it is of.
 */
async function aheadOf(
  committed: Committed,
  files: readonly MarkedFile[],
  { written, moved, read }: Sides,
): Promise<Ahead> {
  const movedTo = new Map(moved.map(({ from, to }) => [from, to]));
  const nowOf = ({ name }: MarkedFile) => movedTo.get(name) ?? name;
  const ahead: Ahead = {
    items: new Set(),
    hasRows: false,
    names: new Map(),
    hasSettled: false,
    parts: [],
    shared: new SettledParts(),
  };
  const plain = new PlainTexts();
  for (const file of files) {
    const was = written.find((each) => each.name === file.name || nowOf(each) === file.name);
    const text = plainFile(file.marked.text);
    const now = await read(was === undefined ? file.name : nowOf(was));
    const isSame = now !== undefined && plainFile(now) === text;
    if (was === undefined) {
      addFile(ahead, file, isSame);
      continue;
    }
    ahead.names.set(file.name, was.name);
    ahead.hasSettled ||= was.name !== file.name;
    if (text === plainFile(was.marked.text)) {
      continue;
    }
    const there: ReadonlyMap<string, CompiledChange> =
      now === undefined ? new Map() : changesTo(committed, was, plainFile(now), text).changes;
    const { changes, named } = changesTo(committed, was, text);
    for (const [key, change] of changes) {
      if (isSame || (there.has(key) && !isReplaced(file, there, change))) {
        ahead.hasSettled = true;
        const item = ownerOf(change.part);
        if (item !== undefined) {
          const moving = movingOf(change, was.marked.text, named, plain);
          ahead.parts.push({ file: file.name, item, keys: [], ...moving });
          ahead.shared.addSettled(item, change, was.marked);
        }
        continue;
      }
      // The compile's own marks tell which item a block that came is of, such as a new item.
      const { was: held, now: came, part } = change;
      const isRow = part.kind === 'metadata';
      const its = held === undefined && !isRow ? partAt(file.marked, came!) : part;
      const item = !isRow && 'item' in its ? its.item : undefined;
      if (item === undefined) {
        ahead.hasRows = true;
      } else {
        ahead.items.add(item);
        ahead.shared.addOwn(item, its.kind);
      }
    }
  }
  const kept = new Set(ahead.names.values());
  for (const file of written.filter(({ name }) => !kept.has(name))) {
    addFile(ahead, file, (await read(nowOf(file))) === undefined);
  }
  return ahead;
}

/** The binder of the project now, without the items that the project alone made. */
function withItemsBack(
  held: ReadonlyMap<string, BinderItem>,
  items: readonly BinderItem[],
  own: ReadonlySet<string>,
): BinderItem[] {
  return items.flatMap((item) => {
    const children = withItemsBack(held, item.children, own);
    if (!own.has(item.id)) {
      return [{ ...item, children }];
    }
    const was = held.get(item.id);
    return was === undefined ? children : [{ ...was, children }];
  });
}

/**
 * Puts the items in `own` among those of a list, each at its place in the last commit. Those under an
 * item that the project no longer has go in its place.
 */
function putBack(
  was: readonly BinderItem[],
  list: BinderItem[],
  own: ReadonlySet<string>,
  held: Map<string, BinderItem>,
  before = new Set<string>(),
): void {
  for (const item of was) {
    if (own.has(item.id)) {
      const back = { ...item, children: [] };
      list.splice(list.findLastIndex(({ id }) => before.has(id)) + 1, 0, back);
      held.set(item.id, back);
    }
    before.add(item.id);
    const now = held.get(item.id);
    putBack(
      item.children,
      now?.children ?? list,
      own,
      held,
      now === undefined ? before : undefined,
    );
  }
}

/** The binder of the project now, with each item that the project alone moved or lost in its place. */
function withPlacesBack(
  committed: readonly BinderItem[],
  items: readonly BinderItem[],
  own: ReadonlySet<string>,
): BinderItem[] {
  const binder = withItemsBack(new Map(), items, own);
  const out = binder.filter(({ type }) => type !== 'TrashFolder');
  putBack(committed, binder, own, indexBinder(out).byId);
  return binder;
}

/**
 * Where each item of a binder is: its parent, and the item before it there, of those that another
 * binder has too.
 */
function placesIn(binder: readonly BinderItem[], other: ReadonlyMap<string, BinderItem>) {
  const places = new Map<string, string>();
  const add = (items: readonly BinderItem[], parent: string) => {
    const both = items.filter(({ id }) => other.has(id));
    for (const { id, children } of items) {
      const at = both.findIndex((each) => each.id === id);
      places.set(id, JSON.stringify([parent, both[at - 1]?.id]));
      add(children, id);
    }
  };
  add(binder, '');
  return places;
}

/** The items at another place in one binder than in the other, or in one of the two alone. */
function movedItems(was: BinderItem[], now: BinderItem[]): Set<string> {
  const [before, after] = [indexBinder(was).byId, indexBinder(now).byId];
  const [from, to] = [placesIn(was, after), placesIn(now, before)];
  return new Set([...from.keys(), ...to.keys()].filter((id) => from.get(id) !== to.get(id)));
}

/** What goes back to the last commit. */
interface GoesBack {
  /** The items whose own edits go back. */
  items: ReadonlySet<string>;
  hasRows: boolean;
  /** What stays of those items, since the files have it too. None where they go back whole. */
  shared?: SettledParts | undefined;
}

/** The project with another binder, with the settings of the last commit, and its own edits as committed. */
function withOwnBack(
  committed: ScrivenerModel,
  project: ScrivenerModel,
  tried: BinderItem[],
  { items: own, hasRows, shared }: GoesBack,
): ScrivenerModel {
  const [held, now] = [committed, project].map(({ documents }) => documents.promises);
  const back = shared?.documents(project.project, held!, now!) ?? held!;
  const from = (id: string) => (own.has(id) ? back : now!);
  const binder = shared?.withTitles(tried, indexBinder(project.project.binder).byId) ?? tried;
  return {
    ...committed,
    settings: {
      ...committed.settings,
      metadata: (hasRows ? committed : project).settings.metadata,
    },
    project: { ...project.project, binder },
    documents: {
      promises: {
        text: (id, part) => from(id).text(id, part),
        synopsis: (id) => from(id).synopsis(id),
      },
    },
  };
}

/** What tells a project of `withOwnBack` from another one: two that say the same compile the same. */
const saidOf = ({ project }: ScrivenerModel, { items, hasRows, shared }: GoesBack) =>
  JSON.stringify([project.binder, [...items], hasRows, shared?.isShared(items) ?? false]);

/** The text of each compiled file, by its path. */
const textsOf = (files: readonly MarkedFile[]) =>
  new Map(files.map(({ name, marked }) => [name, marked.text]));

/**
 * The project with only those of its changes that the files have too, in place of the last commit.
 *
 * @param committed - The compile at the last commit.
 * @param project - The project now.
 * @param sides - The files, as they were and as they are.
 * @returns None where the project has no change of the files, or where its own changes can't be told
 *   from those of the files. The uncompile then measures the files against the last commit.
 */
export async function settledBase(
  committed: Committed,
  project: ScrivenerModel,
  sides: Sides,
): Promise<SettledBase | undefined> {
  const written = textsOf(sides.written);
  const { binder } = project.project;
  const whole = withOwnBack(committed.model, project, binder, { items: new Set(), hasRows: false });
  const files = await recompiledFiles(committed, whole);
  const all = await aheadOf(committed, files, sides);
  if (isSettled(all)) {
    return {
      model: whole,
      names: all.names,
      texts: textsOf(files),
      before: { written, parts: all.parts },
    };
  }
  if (!all.hasSettled) {
    return undefined;
  }
  const held = committed.model.project.binder;
  const places = movedItems(held, binder);
  const moved = new Set([...all.items].filter((id) => places.has(id)));
  // An item keeps its new place where the files have it there, and else goes back to its own. The
  // text alone can take an item for the one that moved past it, so the binder says which moved.
  const binders: [ReadonlySet<string>, BinderItem[]][] = [
    [all.items, withItemsBack(indexBinder(held).byId, binder, all.items)],
    [all.items, withPlacesBack(held, binder, all.items)],
    [moved, withPlacesBack(held, binder, moved)],
  ];
  // What the files have of an item with an edit of its own stays first, and else the item goes back whole.
  const ways = all.shared.isShared(all.items) ? [all.shared, undefined] : [undefined];
  const tries = ways.flatMap((shared) => binders.map((each) => [shared, ...each] as const));
  const seen = new Set([saidOf(whole, { items: new Set(), hasRows: false })]);
  for (const [shared, items, tried] of tries) {
    const model = withOwnBack(committed.model, project, tried, { ...all, items, shared });
    const what = saidOf(model, { items, hasRows: all.hasRows, shared });
    if (seen.has(what)) {
      continue;
    }
    seen.add(what);
    const back = await recompiledFiles(committed, model);
    const left = await aheadOf(committed, back, sides);
    if (isSettled(left)) {
      const before = { written, parts: left.parts };
      return { model, names: left.names, texts: textsOf(back), before };
    }
  }
  return undefined;
}

/**
 * A file as the tools after Write would leave it, with the project's settled changes in it. Where the
 * tools and the project changed the same words, the project's stand.
 *
 * @param written - The file as Write wrote it at the last commit.
 * @param piped - The file as the tools left it then.
 * @param settled - The file as Write writes it with the settled changes.
 */
export function pipedNow(written: string, piped: string, settled: string): string {
  const ours = textHunks(written, settled);
  const tools = textHunks(written, piped)
    .filter((hunk) => !ours.some((each) => touch(each, hunk)))
    .map((hunk) => ({ ...hunk, from: piped }));
  return [...tools, ...ours.map((hunk) => ({ ...hunk, from: settled }))]
    .toSorted((one, other) => other.start - one.start)
    .reduce(
      (text, { start, end, nowStart, nowEnd, from }) =>
        `${text.slice(0, start)}${from.slice(nowStart, nowEnd)}${text.slice(end)}`,
      written,
    );
}

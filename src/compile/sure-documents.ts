/**
 * The first pass over a compiled file's new headings: the new documents that are sure. Their
 * compile reads each title at its place for the second pass, which `newDocuments` takes.
 */
import type { BlockPlace, CompiledChange } from './compiled-changes.ts';
import { blockPlace } from './compiled-changes.ts';
import type { Placed } from './document-places.ts';
import { fileBlocks } from './compiled-joins.ts';
import { binderIndex } from '../project/held-index.ts';
import type { Mark } from '../rtf/bound-marks.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import { segmentsOf } from './new-documents.ts';
import { pendingOf } from './pending-headings.ts';
import type { UnsureHeading } from './heading-rules.ts';
import { inCase } from './section-layout.ts';
import type { LetterCase } from './section-layout.ts';
import type { Places } from './new-documents.ts';
import type { Committed, NamedFile } from './recompile.ts';

/** The new documents that are sure, from the first pass, and the headings left out of them. */
export interface SureDocuments {
  /** Each new document that is sure, at its place, in reading order. */
  placed: Placed[];
  /**
   * The items whose title each heading left out holds, as its title reads at its place, by where
   * the heading starts in the changed Markdown.
   */
  held: Map<number, Set<string>>;
  /** Each change whose heading the person can say more of, to bring it back, in reading order. */
  unsureHeadings: Map<CompiledChange, UnsureHeading>;
  /** The items whose whole compiled text went in the first pass, title and text, but for those held. */
  went: Set<string>;
}

/**
 * The items that a heading holds with others whose title it is, but one: those that went, where
 * one of each stays as the heading. Which one stays can't be told, and each compiles alike.
 */
export const heldOut = (held: ReadonlyMap<number, ReadonlySet<string>>) =>
  [...held.values()].flatMap((items) => [...items].slice(1));

/** Where a change starts in the compiled text, and just past where it ends. */
const spanOf = ({ was, at }: CompiledChange) => was ?? { start: at!, end: at! };

/**
 * The titles of the headings that went in the run of each change, each with the IDs of the
 * items whose title it is. A run is the changes side by side, with no block of the compiled
 * text that stayed between them.
 */
function goneTitles(
  committed: Committed,
  blocks: BlockPlace[],
  changes: CompiledChange[],
): Map<CompiledChange, Map<string | undefined, string[]>> {
  const { byId } = binderIndex(committed.model.project.binder);
  const runs: CompiledChange[][] = [];
  for (const [at, change] of changes.entries()) {
    const end = at === 0 ? undefined : spanOf(changes[at - 1]!).end;
    const start = spanOf(change).start;
    const apart =
      end === undefined || blocks.some((block) => block.start >= end && block.end <= start);
    if (apart) {
      runs.push([]);
    }
    runs.at(-1)!.push(change);
  }
  const found = new Map<CompiledChange, Map<string | undefined, string[]>>();
  for (const run of runs) {
    const went = run.flatMap(({ part, now }) =>
      part.kind === 'title' && now === undefined ? [part.item] : [],
    );
    const titles = Map.groupBy(went, (id) => byId.get(id)!.title);
    run.forEach((change) => found.set(change, titles));
  }
  return found;
}

/** Where a mark of an item's title or text is, with the item: none for another mark, or an empty one. */
function itemSpan(mark: Mark): (BlockPlace & { item: string })[] {
  const { start, end } = mark;
  if (start === end) {
    return [];
  }
  if (mark.kind === 'heading' && mark.part === 'title') {
    return [{ item: mark.heading, start, end }];
  }
  return mark.kind === 'source' ? [{ item: mark.item, start, end }] : [];
}

/**
 * The items whose title and text the compile wrote, where every block that holds them went in
 * `changes`: each part of those blocks that holds them went.
 */
function wentItems(
  marked: BoundText,
  blocks: BlockPlace[],
  changes: CompiledChange[],
): Set<string> {
  const went = changes.flatMap(({ was, now }) => (now === undefined ? [was!] : []));
  const gone = ({ start, end }: BlockPlace) =>
    blocks
      .filter((block) => block.start < end && start < block.end)
      .every((block) =>
        went.some(
          (each) =>
            each.start < Math.min(block.end, end) && Math.max(block.start, start) < each.end,
        ),
      );
  const byItem = Map.groupBy(marked.marks.flatMap(itemSpan), ({ item }) => item);
  return new Set([...byItem].filter(([, spans]) => spans.every(gone)).map(([item]) => item));
}

/**
 * The first pass: the new documents that are sure, from the changes that pair a heading only
 * with one that holds its title as the last compile wrote it. A heading whose title, read at its
 * place, is the title of a heading that went in its run is left out, as it may be that item's
 * heading, renumbered. Where it holds the title of one item that went, it stands for that item,
 * which the headings after it follow. Where it holds the title of more, it stands for none that
 * can be told, so the headings after it in its run find no place, as the project still holds the
 * items it stands in for. A heading after a block that stayed, such as the title of an item that
 * did not change, goes on. The compile of the project with the documents
 * that are sure, and without the items whose whole compiled text went, then reads each title at
 * its place for the second pass. An item whose title a heading left out holds stays in it.
 *
 * @param committed - The compile at the last commit.
 * @param file - The compiled file, as the compile at the last commit wrote it.
 * @param markdown - The file's Markdown now.
 * @param changes - The file's changes from the first pass, in reading order.
 * @param places - What each new heading comes to, kept for the second pass.
 * @returns The new documents at their places, the headings left out with the items whose title
 *   each holds, and the items whose whole compiled text went.
 */
export async function sureDocuments(
  committed: Committed,
  file: NamedFile,
  markdown: string,
  changes: CompiledChange[],
  places: Places,
): Promise<SureDocuments> {
  const { was, now: nodes } = fileBlocks(file.marked, markdown, committed.styles);
  const blocks = was.map(blockPlace);
  const gone = goneTitles(committed, blocks, changes);
  const held = new Map<number, Set<string>>();
  const sure = changes.filter(({ unsure }) => unsure === undefined);
  const pending = pendingOf(file.marked, markdown, nodes, blocks, sure);
  const leftOut = (heading: CompiledChange, title: string, letters: LetterCase) => {
    const cased = inCase(title, letters);
    const items = [...gone.get(heading)!].flatMap(([other = '', ids]) =>
      inCase(other, letters) === cased ? ids : [],
    );
    if (items.length === 0) {
      return undefined;
    }
    held.set(heading.now!.start, new Set(items));
    return items;
  };
  const unsureHeadings = new Map<CompiledChange, UnsureHeading>();
  const refused = { noMapBack: new Map(), unsureHeadings };
  const segments = await segmentsOf(committed, file, markdown, pending, refused, places, leftOut);
  const placed = segments.map(({ place, item, collections, moves }): Placed => ({
    place,
    item,
    collections,
    moves,
  }));
  const kept = new Set([...held.values()].flatMap((items) => [...items]));
  const went = [...wentItems(file.marked, blocks, changes)].filter((item) => !kept.has(item));
  return { placed, held, went: new Set(went), unsureHeadings };
}

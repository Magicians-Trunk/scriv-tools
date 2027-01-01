/** The headings that came in a compiled file, each with the changes and the text that it can take. */
import type { RootContent } from 'mdast';
import { ofKind } from '../rtf/bound-marks.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import type { BlockPlace, CompiledChange } from './compiled-changes.ts';
import { isNote } from './footnotes-back.ts';

/**
 * A new heading, the item whose compiled text it follows, the changes after it, and the compiled
 * text that it takes from that item: from `start`, where the heading goes, to `end`.
 */
export interface Pending extends BlockPlace {
  /** The item whose compiled text the heading comes after. */
  followed: string;
  heading: CompiledChange;
  texts: CompiledChange[];
}

/** The item whose compiled text is the last to start before `at`, if any is. */
function followedAt(marked: BoundText, at: number): string | undefined {
  let followed: { item: string; start: number } | undefined;
  for (const mark of marked.marks) {
    const item =
      mark.kind === 'heading'
        ? mark.heading
        : mark.kind === 'section' || mark.kind === 'source'
          ? mark.item
          : undefined;
    if (item !== undefined && mark.start < at && mark.start >= (followed?.start ?? 0)) {
      followed = { item, start: mark.start };
    }
  }
  return followed?.item;
}

/**
 * Where the text of an item that a heading at `at` is inside ends: the end of the last of the
 * blocks of the item's own text that follow `at` side by side. `at` where none does.
 */
function textEnd(marked: BoundText, blocks: BlockPlace[], item: string, at: number): number {
  const sources = marked.marks.filter(ofKind('source')).filter((mark) => mark.item === item);
  const titles = marked.marks.filter(ofKind('heading'));
  const own = ({ start, end }: BlockPlace) =>
    sources.some((mark) => mark.start < end && start < mark.end) &&
    !titles.some((mark) => mark.start < end && start < mark.end);
  let end = at;
  for (const block of blocks.filter(({ start }) => start >= at)) {
    if (!own(block)) {
      break;
    }
    end = block.end;
  }
  return end;
}

/**
 * Whether a change is past where a new heading's text ends: a block that was there at or past
 * it, or a block that came after it.
 */
const isPast = ({ was, at }: CompiledChange, end: number) =>
  was === undefined ? at! > end : was.start >= end;

/**
 * The headings that came in a file's changes, after an item's compiled text, each with the
 * changes after it that it takes in: those up to the next such heading, or to the end of the text
 * of the item it is in, and the definition of each footnote that came in them.
 */
export function pendingOf(
  marked: BoundText,
  markdown: string,
  nodes: RootContent[],
  blocks: BlockPlace[],
  changes: CompiledChange[],
): Pending[] {
  const pending: Pending[] = [];
  let open: Pending | undefined;
  for (const change of changes.filter((each) => !isNote(each))) {
    if (open !== undefined && isPast(change, open.end)) {
      open = undefined;
    }
    const node =
      change.was === undefined
        ? nodes.find(({ position }) => position!.start.offset === change.now!.start)
        : undefined;
    const followed = node?.type === 'heading' ? followedAt(marked, change.at!) : undefined;
    if (followed === undefined) {
      open?.texts.push(change);
      continue;
    }
    if (open !== undefined) {
      open.end = Math.min(open.end, change.at!);
    }
    const start = change.at!;
    const end = textEnd(marked, blocks, followed, start);
    open = { followed, heading: change, texts: [], start, end };
    pending.push(open);
  }
  for (const note of changes.filter(isNote).filter(({ was }) => was === undefined)) {
    const holds = ({ now }: CompiledChange) =>
      now !== undefined && markdown.slice(now.start, now.end).includes(note.part.marker);
    pending.find(({ heading, texts }) => [heading, ...texts].some(holds))?.texts.push(note);
  }
  return pending;
}

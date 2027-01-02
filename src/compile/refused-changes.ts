/** Why each change to a compiled file stays out, before the text of its item is read. */
import { frontOf } from '../markdown/held-changes.ts';
import type { ScrivenerModel } from '../project/model.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import { changedMarks, wordsOfMark } from './changed-marks.ts';
import type { BlockPlace, CompiledChange } from './compiled-changes.ts';
import { alignedFile } from './file-sections.ts';
import type { AlignedFile } from './file-sections.ts';
import type { GoneSections } from './gone-sections.ts';
import { binderIndex } from '../project/held-index.ts';
import type { newDocuments } from './new-documents.ts';
import type { NoMapBack } from './no-map-back.ts';
import { unsureArrivals, unsureLosses } from './unsure-places.ts';

/** The changes that put one of some markers in the file's front matter. */
export function changesInFront(
  marks: readonly string[],
  markdown: string,
  changes: readonly CompiledChange[],
): CompiledChange[] {
  const { length } = frontOf(markdown);
  return changes.filter(
    ({ now }) =>
      now !== undefined &&
      now.start < length &&
      marks.some((mark) => markdown.slice(now.start, now.end).includes(mark)),
  );
}

/** Why the picked fixes of the sections that went from a file can't go in together. */
const TOGETHER =
  'The fixes that you picked for its sections compile to other text than the file holds, together. Pick another fix for one of them.';

/**
 * Why each change stays out that comes with sections that went, where one of them has no picked
 * fix that can go in.
 */
export function sectionsOut(
  { items, changes, picked, isOther }: GoneSections,
  { project }: ScrivenerModel,
  held: NoMapBack[] | undefined,
): Map<CompiledChange, NoMapBack[]> {
  const { byId } = binderIndex(project.binder);
  const isPicked = new Set(picked.map(({ item }) => item));
  const whyOf = (item: string): NoMapBack[] => {
    if (!byId.has(item)) {
      return [{ reason: 'not-in-project' }];
    }
    if (!isPicked.has(item)) {
      return [{ reason: 'section-gone', item, fixes: items.get(item)! }];
    }
    return isOther ? [{ reason: 'refused', why: TOGETHER }] : [];
  };
  return new Map(
    [...changes].flatMap(([change, ids]) => {
      const why = held ?? ids.flatMap(whyOf);
      return why.length === 0 ? [] : [[change, why] as const];
    }),
  );
}

/** Why each change can't map back that a section that went, or a new heading, refuses. */
export function refusedBy(
  out: ReadonlyMap<CompiledChange, NoMapBack[]>,
  fresh: Awaited<ReturnType<typeof newDocuments>>,
  changes: readonly CompiledChange[],
  inFront: readonly CompiledChange[],
  marked: BoundText,
  markdown: string,
): Map<CompiledChange, NoMapBack[]> {
  const noMapBack = new Map(fresh.noMapBack);
  for (const change of inFront) {
    noMapBack.set(change, [{ reason: 'footnote-in-front' }]);
  }
  for (const [change, why] of out) {
    noMapBack.set(change, why);
  }
  for (const change of changes.filter(({ unsure }) => unsure)) {
    noMapBack.set(change, [{ reason: 'several-headings' }]);
  }
  for (const change of fresh.unsure) {
    noMapBack.set(change, [{ reason: 'several-documents' }]);
  }
  refuseUnsure(noMapBack, changes, alignedFile(marked, markdown));
  refuseMarks(noMapBack, changes, marked, markdown);
  refuseShared(noMapBack, changes);
  return noMapBack;
}

/** Whether two places share a character. */
const isIn = (one: BlockPlace, other: BlockPlace) => one.start < other.end && other.start < one.end;

/** Refuses each change that takes out or adds lines that can be of more than one item. */
function refuseUnsure(
  noMapBack: Map<CompiledChange, NoMapBack[]>,
  changes: readonly CompiledChange[],
  aligned: AlignedFile,
): void {
  const [losses, arrivals] = [unsureLosses(aligned), unsureArrivals(aligned)];
  for (const change of changes) {
    const { part, was, now } = change;
    const loss = now === undefined ? losses.find((each) => isIn(each.was, was!)) : undefined;
    const arrival = now === undefined ? undefined : arrivals.find((each) => isIn(each.now, now));
    const found = loss ?? arrival;
    if (part.kind === 'text' && found !== undefined) {
      noMapBack.set(change, [{ reason: 'several-items', items: found.items }]);
    }
  }
  // Text that went goes only with what can be in its place.
  for (const change of changes) {
    const { part, was, now } = change;
    const arrival = was && arrivals.find((each) => isIn(each.was, was));
    if (part.kind === 'text' && now === undefined && arrival && !noMapBack.has(change)) {
      noMapBack.set(change, [{ reason: 'several-items', items: arrival.items }]);
    }
  }
}

/** Refuses each change to an item where the words can be a line of the format with other words. */
function refuseMarks(
  noMapBack: Map<CompiledChange, NoMapBack[]>,
  changes: readonly CompiledChange[],
  marked: BoundText,
  markdown: string,
): void {
  const found = changedMarks(marked, markdown, alignedFile(marked, markdown));
  for (const change of changes) {
    const { part, was, now } = change;
    const isText = part.kind !== 'layout' && part.kind !== 'metadata' && part.kind !== 'title';
    const mark = isText
      ? found.find((each) =>
          now === undefined
            ? isIn(each.was, was!) && !each.elsewhere.some((line) => isIn(line, was!))
            : each.lines.some((line) => isIn(line, now)),
        )
      : undefined;
    if (mark !== undefined) {
      noMapBack.set(change, [{ reason: 'maybe-layout', ...wordsOfMark(mark) }]);
    }
  }
}

/**
 * Refuses each change to an item's text where another one waits for a fix of the section beside it. The
 * two sections share a list, and the one change puts text in the wrong place without the other.
 */
function refuseShared(
  noMapBack: Map<CompiledChange, NoMapBack[]>,
  changes: readonly CompiledChange[],
): void {
  const waits = new Map<string, NoMapBack[]>();
  for (const [{ part }, reasons] of noMapBack) {
    const isOthers = (each: NoMapBack) =>
      each.reason === 'section-gone' && part.kind === 'text' && each.item !== part.item;
    if (part.kind === 'text' && reasons.some(isOthers)) {
      waits.set(part.item, reasons);
    }
  }
  for (const change of changes) {
    const reasons = change.part.kind === 'text' ? waits.get(change.part.item) : undefined;
    if (reasons !== undefined && !noMapBack.has(change)) {
      noMapBack.set(change, reasons);
    }
  }
}

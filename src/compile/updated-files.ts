/**
 * The compiled files whose changes came into the project, for a program that keeps a record of what the
 * project last wrote or took in.
 */
import type { DriftReport } from './drift-report.ts';

/** A file with a change that came into items that the project has, or that waits to. */
export interface UpdatedFile {
  /** The file, by the path that the report gives. */
  file: string;
  /** The binder IDs of the items that its changes belong to. */
  items: string[];
  /**
   * Whether all of it came in. If not, a write of the page would take words of the file away, or bring
   * back what the file no longer has.
   */
  isWhole: boolean;
}

/** Whether the project changed the part of a change too, so that some of the project's words stay there. */
export function isContested(
  { item, part, key }: DriftReport['changes'][number],
  report: Pick<DriftReport, 'conflicts'>,
): boolean {
  const of = part === 'footnote' ? 'text' : part;
  return report.conflicts.some(
    (each) => each.item === item && each.key === key && each.parts.some((one) => one === of),
  );
}

/** The files that a change set changes or moves in the project, by its report. */
export function updatedFiles(report: DriftReport): UpdatedFile[] {
  const found = new Map<string, UpdatedFile>();
  function take(file: string, items: readonly string[], isIn: boolean): void {
    const before = found.get(file) ?? { file, items: [], isWhole: report.linksLeft === undefined };
    found.set(file, {
      file,
      items: [...new Set([...before.items, ...items])],
      isWhole: before.isWhole && isIn,
    });
  }
  for (const change of report.changes) {
    const { file, item, maps, otherwise } = change;
    const isIn = maps !== 'none' && otherwise === undefined && !isContested(change, report);
    take(file, item === undefined ? [] : [item], isIn);
  }
  for (const { file, items, reasons } of report.moved) {
    const isIn = reasons === undefined && items.every((each) => each.reasons === undefined);
    take(
      file,
      items.map(({ item }) => item),
      isIn,
    );
  }
  return [...found.values()];
}

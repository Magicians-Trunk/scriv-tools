/** The lines of the drift report that a person reads: what differs, and where each change maps. */
import type { BinderItem } from '../binder/binder-item.ts';
import type { DocumentReads } from '../document/document.ts';
import { adaptiveTitleAsync, indexBinder } from '../project/project.ts';
import type { UncompiledChange } from './change-set.ts';
import { ownerOf } from './compiled-changes.ts';
import type { CompiledPart } from './compiled-changes.ts';
import type { DriftFile, DriftReport } from './drift-report.ts';

/** Gives the name of an item, by its title and its binder ID. */
function namer(binder: BinderItem[], documents: DocumentReads) {
  const { byId } = indexBinder(binder);
  return async (id: string) => {
    const item = byId.get(id);
    return item === undefined
      ? `[${id}]`
      : `"${await adaptiveTitleAsync(item, documents)}" [${id}]`;
  };
}

/**
 * The report as lines of text: each change with its file, its part and item, and where it maps,
 * then each conflict, moved file, new file and gone file, each item that a fix moves to the Trash, and
 * each link to check or that goes out, and each file whose wrapped lines join. An item goes by the title that the binder
 * shows for it and its binder ID, as the project before the edit holds them, so that a dry run and
 * a run give the same lines. An item that the binder does not hold goes by its binder ID alone. A
 * new document goes by its title.
 *
 * @param report - The drift report.
 * @param binder - The binder before the edit, to name each item by its title.
 * @param documents - The project's documents, as promises, which it reads only for the title of an
 *   item with no binder title.
 * @returns The lines.
 */
export async function driftLines(
  report: DriftReport,
  binder: BinderItem[],
  documents: DocumentReads,
): Promise<string[]> {
  const named = namer(binder, documents);
  const lines: string[] = [];
  for (const { file, part, item, key, maps, title, reasons, otherwise = [] } of report.changes) {
    const of =
      item === undefined ? (key === undefined ? '' : ` "${key}"`) : ` of ${await named(item)}`;
    const where = {
      item: ' maps back to its item.',
      metadata: ' maps back to the Metadata tab.',
      document: ` makes the new document "${title!}".`,
      trash: ' goes with a section that moves to the Trash.',
      exclude: ' goes with a section whose Include in Compile turns off.',
      none: '.',
    }[maps];
    lines.push(
      `${file}: a change to the ${PARTS[part]}${of}${where}${why(reasons)}${otherwise.map((each) => ` ${each}`).join('')}`,
    );
  }
  for (const { item, key, parts } of report.conflicts) {
    if (item === undefined) {
      lines.push(
        `The Metadata tab: the project changed "${key!}" too, so the project's words stay there.`,
      );
      continue;
    }
    lines.push(
      `${await named(item)}: the project changed its ${parts.join(', ')} too, so the project's words stay there.`,
    );
  }
  for (const { file, from, items, reasons } of report.moved) {
    lines.push(`${from!}: moved to ${file}.${why(reasons)}`);
    for (const { item, targetFile, reasons: own } of items) {
      const becomes = own === undefined ? `becomes ${targetFile!}.` : `stays.${why(own)}`;
      lines.push(`${await named(item)}: its TargetFile ${becomes}`);
    }
  }
  for (const { file, targetFile } of report.newFiles) {
    lines.push(
      `${file}: a new file. Its items come in last in the Draft folder, with the TargetFile ${targetFile}.`,
    );
  }
  for (const { file, items, reasons } of report.gone) {
    lines.push(await goneLine(file, items, reasons, named));
  }
  for (const { item, title } of report.trashed) {
    lines.push(
      `${await named(item)}: moves to the Trash, and the new document "${title}" takes its place.`,
    );
  }
  const { linksLeft = [], linksOut = [], commentsMoved = [], commentsOut = [] } = report;
  const { writtenOtherwise = [] } = report;
  return [
    ...lines,
    ...linksLeft,
    ...linksOut,
    ...commentsMoved,
    ...commentsOut,
    ...writtenOtherwise,
  ];
}

/**
 * The names of some changes, each once: the part of the item that each is to, and the item by its
 * title and binder ID.
 */
export async function changeNames(
  changes: readonly Pick<UncompiledChange, 'part'>[],
  binder: BinderItem[],
  documents: DocumentReads,
): Promise<string[]> {
  const { byId } = indexBinder(binder);
  const names: string[] = [];
  for (const { part } of changes) {
    const item = byId.get(ownerOf(part) ?? '');
    const of =
      item === undefined ? '' : ` of "${await adaptiveTitleAsync(item, documents)}" [${item.id}]`;
    names.push(`the ${PARTS[part.kind]}${of}`);
  }
  return [...new Set(names)];
}

/** The names of some items, each by its title and binder ID as the report names it. */
export async function itemNames(
  ids: readonly string[],
  binder: BinderItem[],
  documents: DocumentReads,
): Promise<string[]> {
  const named = namer(binder, documents);
  const names: string[] = [];
  for (const id of new Set(ids)) {
    names.push(await named(id));
  }
  return names;
}

/** The line of a gone file: the items that move to the Trash, or why they stay. */
async function goneLine(
  file: string,
  items: DriftFile['items'],
  reasons: string[] | undefined,
  named: (id: string) => Promise<string>,
): Promise<string> {
  if (reasons !== undefined) {
    return `${file}: the file went, and its items stay.${why(reasons)}`;
  }
  if (items.length === 0) {
    return `${file}: the file went, and the project compiles no item to it.`;
  }
  const names = await Promise.all(items.map(({ item }) => named(item)));
  return `${file}: the file went. Its items move to the Trash: ${names.join(', ')}.`;
}

/** Why a change cannot map back, as the end of its line, or nothing where it maps back. */
const why = (reasons: string[] | undefined) =>
  reasons === undefined ? '' : ` It cannot map back: ${reasons.join(' ')}`;

/** How the report names each part of the project that a change belongs to. */
const PARTS: Record<CompiledPart['kind'], string> = {
  title: 'title',
  text: 'text',
  footnote: 'footnote',
  synopsis: 'synopsis',
  notes: 'notes',
  layout: "layout's text",
  metadata: 'metadata',
};

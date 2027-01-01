/**
 * Comparisons and merge conflicts as lines for a person to read: what `scriv-tools version compare` prints,
 * and the conflicts a merge says.
 */
import type { BinderChange } from '../binder/binder-compare.ts';
import type { DocumentLine } from './document-compare.ts';
import type { DocumentPart } from '../document/document.ts';
import type { ProjectComparison } from './project-compare.ts';
import type { MergeConflict } from './project-merge.ts';
import type { BinderConflict } from './binder-merge.ts';
import { plainText } from './text-compare.ts';
import type { ValueChange } from './value-compare.ts';
import { NOT_UTF8 } from '../xml/xml.ts';

const trailOf = (titles: string[]) => titles.join('/');

/** A value as a line shows it: nothing at all says so. */
const quoted = (value: unknown) => JSON.stringify(value) ?? 'nothing';

const valueLine = ({ path: keys, was, now }: ValueChange) =>
  `${keys.join('.')}: ${quoted(was)} to ${quoted(now)}`;

function itemLine(change: BinderChange): string {
  const where = trailOf(change.path);
  switch (change.kind) {
    case 'moved': {
      const trashed = change.trashed ? ', to the Trash' : '';
      return `moved ${where}: from ${quoted(trailOf(change.from))} to ${quoted(trailOf(change.to))}${trashed}`;
    }
    case 'renamed':
      return `renamed ${where}: was ${quoted(change.was)}`;
    case 'reordered':
      return `reordered ${where}: from place ${change.was} to ${change.now}`;
    case 'changed': {
      const fields = change.fields.map(
        ({ field, was, now }) => `${field}: ${quoted(was)} to ${quoted(now)}`,
      );
      return `changed ${where}: ${fields.join('; ')}`;
    }
    default:
      return `${change.kind} ${where}`;
  }
}

/**
 * A paragraph of a comparison as lines. None for one that stayed, and `~` for one that only looks
 * otherwise.
 */
function paragraphLines(line: DocumentLine): string[] {
  switch (line.kind) {
    case 'same':
      return [];
    case 'added':
      return [`+ ${plainText(line.now.text)}`];
    case 'removed':
      return [`- ${plainText(line.was.text)}`];
    default: {
      const [was, now] = [plainText(line.was.text), plainText(line.now.text)];
      return was === now ? [`~ ${now}`] : [`- ${was}`, `+ ${now}`];
    }
  }
}

/** What became of a style or a format, with each value of it that changed under it. */
const namedLines = (change: { kind: string; name: string; changes: ValueChange[] }) => [
  `${change.kind} ${change.name}`,
  ...change.changes.map((each) => `  ${valueLine(each)}`),
];

const PARTS: Record<DocumentPart, string> = { content: 'Text', notes: 'Notes' };

/** A heading with its lines under it, or nothing when there are none. */
const headed = (heading: string, lines: string[]) =>
  lines.length > 0 ? [heading, ...lines.map((line) => `  ${line}`)] : [];

/**
 * A comparison for a person to read: a heading for each part that changed, its changes under it.
 *
 * @param compared - The comparison, from `compareProjects`.
 * @returns The lines, with no new line ending them: the binder, then each document, each synopsis,
 *   the styles, the compile settings, the compile formats and the project settings. A part with
 *   no changes has no heading.
 */
export function comparisonLines(compared: ProjectComparison): string[] {
  return [
    ...headed('Binder', compared.items.map(itemLine)),
    ...compared.documents.flatMap(({ part, path: titles, lines, comments }) =>
      headed(`${PARTS[part]} of ${trailOf(titles)}`, [
        ...lines.flatMap(paragraphLines),
        ...comments.map(({ id, was, now }) => `comment ${id}: ${quoted(was)} to ${quoted(now)}`),
      ]),
    ),
    ...compared.synopses.flatMap(({ path: titles, was, now }) =>
      headed(`Synopsis of ${trailOf(titles)}`, [`- ${was}`, `+ ${now}`]),
    ),
    ...headed('Styles', compared.styles.flatMap(namedLines)),
    ...headed('Compile settings', compared.compile.map(valueLine)),
    ...headed('Compile formats', compared.formats.flatMap(namedLines)),
    ...headed('Project settings', compared.settings.map(valueLine)),
  ];
}

const BINDER_REASONS: Record<BinderConflict['reason'], string> = {
  removed: 'one side removed what the other changed',
  moved: 'both sides moved it',
  loop: 'each side moved it inside what the other moved',
  order: 'both sides reordered what is under it',
};

/**
 * A merge conflict as a line for a person to read.
 *
 * @param conflict - The conflict, from a merge.
 * @returns What conflicted and why, in one line.
 */
export function conflictLine(conflict: MergeConflict): string {
  switch (conflict.kind) {
    case 'value': {
      const { path: keys, ours, theirs } = conflict;
      return `${keys.join('.')}: ours has ${quoted(ours)}, theirs ${quoted(theirs)}`;
    }
    case 'style name': {
      const { name, ids } = conflict;
      return `Styles: ${ids.length} styles have the name ${quoted(name)}: ${ids.join(' and ')}. Give each one a name of its own`;
    }
    case 'binder': {
      const { title, item, reason } = conflict;
      const where = title === undefined ? 'The top of the binder' : `${title} (${item})`;
      return `${where}: ${BINDER_REASONS[reason]}`;
    }
    case 'synopsis bytes':
      return `Synopsis of ${conflict.item}: the file ${conflict.file} of ${conflict.side} holds ${NOT_UTF8}, so ours stays`;
    case 'document':
      return `${PARTS[conflict.part]} of ${conflict.item}: both sides changed the same ${conflict.conflict.reason}`;
    default:
      return `${PARTS[conflict.part]} of ${conflict.item}: ${conflict.reason}`;
  }
}

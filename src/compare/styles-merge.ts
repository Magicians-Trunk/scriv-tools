/**
 * A three-way merge of a project's styles, the list in `Files/styles.xml`. Each style merges by its
 * ID. A style that one side removed stays gone only where no merged page uses it.
 */
import type { Styles } from '../edit/edit-pieces.ts';
import { plainDocument } from '../document/document.ts';
import type { DocumentText } from '../document/document.ts';
import { inFontOf } from './one-font.ts';
import type { Sides } from './page-merge.ts';
import { styleFace } from './project-compare.ts';
import { SAMPLE_TEXT } from '../project/project-styles.ts';
import type { ProjectStyle } from '../project/project-styles.ts';
import { same } from '../rtf/rich-text.ts';
import { mergeKeyed } from './value-compare.ts';
import type { ValueConflict } from './value-compare.ts';

/** Lists of styles merged, before anyone reads which styles the merged pages use. */
export interface MergedStyles {
  /** The merged styles. One that both sides changed, each its own way, is as ours has it. */
  styles: ProjectStyle[];
  /** The styles that a side has and the merged list lacks, by their IDs. */
  removed: ReadonlyMap<string, ProjectStyle>;
  /** The styles that both sides changed, each its own way. */
  conflicts: ValueConflict[];
}

/** A merge gave the project two styles or more with one name, and no side had them so. */
export interface StyleNameConflict {
  /** Always `style name`, which tells it from other kinds of conflict. */
  kind: 'style name';
  /** The name. */
  name: string;
  /** The IDs of the styles that have it, in the order of the merged list. */
  ids: string[];
}

/** Every style of some lists, each once, as the first list that has it has it. */
function everyStyle(...lists: readonly (readonly ProjectStyle[])[]): Map<string, ProjectStyle> {
  const byId = new Map<string, ProjectStyle>();
  for (const style of lists.flat()) {
    if (!byId.has(style.id)) {
      byId.set(style.id, style);
    }
  }
  return byId;
}

/** A style's sample, with the word that a save gives to one with no words. */
const worded = (sample: DocumentText) =>
  sample.paragraphs.length > 0 ? sample : plainDocument(SAMPLE_TEXT);

/** Versions of a style, each with itself as the merge compares it: in the font that they share. */
function inOneFont(versions: readonly ProjectStyle[]): [ProjectStyle, ProjectStyle][] {
  const inFont = inFontOf(versions.map(({ format }) => worded(format)));
  return versions.map((style) => [style, { ...style, format: inFont(worded(style.format)) }]);
}

/** Each style of the lists as the merge compares it, since a save gives a font to every style. */
const comparedStyles = (lists: readonly ProjectStyle[]) =>
  new Map([...Map.groupBy(lists, ({ id }) => id).values()].flatMap(inOneFont));

/**
 * Merges three lists of styles. A font that only some versions of a style have is no change. `files`
 * are the project's, which a style's sample can name.
 */
export function mergeStyles(
  { base, ours, theirs }: Sides<readonly ProjectStyle[]>,
  files: Styles['files'],
): MergedStyles {
  const conflicts: ValueConflict[] = [];
  const named: Styles = { styles: [...everyStyle(theirs, ours, base).values()], files };
  const seen = comparedStyles([...base, ...ours, ...theirs]);
  const styles = mergeKeyed(base, ours, theirs, ['styles'], conflicts, (one, other) =>
    same(styleFace(named, seen.get(one)!), styleFace(named, seen.get(other)!)),
  );
  const kept = new Set(styles.map(({ id }) => id));
  const every = everyStyle(ours, theirs, base);
  const removed = new Map([...every].filter(([id]) => !kept.has(id)));
  return { styles, removed, conflicts };
}

/**
 * The merged styles with each removed one that a merged page uses, after the style that it follows in
 * the first list that has it.
 *
 * @param merged - The styles merged.
 * @param lists - The lists that they merge, with those that a style's place comes from first.
 * @param used - The IDs of the styles that the merged pages use.
 */
export function withStylesUsed(
  { styles, removed }: Pick<MergedStyles, 'styles' | 'removed'>,
  lists: readonly (readonly ProjectStyle[])[],
  used: ReadonlySet<string>,
): ProjectStyle[] {
  const list = [...styles];
  for (const [id, style] of removed) {
    if (!used.has(id)) {
      continue;
    }
    const holder = lists.find((side) => side.some((each) => each.id === id))!;
    const before = holder[holder.findIndex((each) => each.id === id) - 1];
    list.splice(list.findIndex((each) => each.id === before?.id) + 1, 0, style);
  }
  return list;
}

/** The IDs of the styles of a list that have a name. */
const idsNamed = (list: readonly ProjectStyle[], wanted: string) =>
  list.filter(({ name }) => name === wanted).map(({ id }) => id);

/**
 * The styles of a merged list that share a name, where no one list of `lists` has them all under it. A
 * person, and each command, finds a style by its name.
 */
export function sharedNames(
  styles: readonly ProjectStyle[],
  lists: readonly (readonly ProjectStyle[])[],
): StyleNameConflict[] {
  return [...new Set(styles.map(({ name }) => name))].flatMap((name) => {
    const ids = idsNamed(styles, name);
    const isOld = lists.some((list) => {
      const held = idsNamed(list, name);
      return ids.every((id) => held.includes(id));
    });
    return ids.length > 1 && !isOld ? [{ kind: 'style name' as const, name, ids }] : [];
  });
}

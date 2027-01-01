/**
 * The titles of a copied section at the level that it takes: the layout that writes each, and which
 * take other hashes than in the source.
 */
import type { BinderItem } from '../binder/binder-item.ts';
import { inScope } from '../compile/compile-contents.ts';
import { AS_IS_LAYOUT, compileScopeSchema } from '../compile/compile-settings.ts';
import type { SectionLayoutModel } from '../compile/scrformat-layouts.ts';
import { isBlank } from '../edit/edit-pieces.ts';
import type { FormatSide } from './section-looks.ts';

/** What a section type takes: a layout of its project's format, a layout's ID it lacks, or none. */
export type Layout = SectionLayoutModel | string | undefined;

/** The layout a project's format gives a section type. */
export function layoutOf(side: FormatSide, typeId: string): Layout {
  const id = side.layouts.get(typeId);
  if (id === undefined || id === AS_IS_LAYOUT) {
    return id;
  }
  return side.format?.model.sectionLayouts.find((layout) => layout.id === id) ?? id;
}

/**
 * The layout an item takes into a project where it sits at another level: one that titles it with
 * a hash for each level gets the level it had, fixed, so the compile writes the title as it was.
 */
export function atLevel(layout: Layout, was: number, now: number): Layout {
  if (typeof layout !== 'object' || was === now) {
    return layout;
  }
  const { include, titles } = layout;
  if (!include?.titles || titles?.mmdHashCount !== undefined || titles?.runInHead) {
    return layout;
  }
  return { ...layout, titles: { ...titles, mmdHashCount: was } };
}

/** A copied item, with its section type and its level in the source and in the target. */
interface MovedTitle {
  item: BinderItem;
  /** The section type's ID, or none for an item that takes none. */
  type: string | undefined;
  was: number;
  now: number;
}

/**
 * The titles that the compile writes with other hashes in a target that has the source's own
 * layouts: those whose layout writes a hash for each level.
 */
export function titlesRehashed(side: FormatSide, titles: readonly MovedTitle[]): string[] {
  const { content } = side.project.compileSettings?.projectSettings ?? {};
  const scope = compileScopeSchema.catch('Included').parse(content?.scope);
  return titles.flatMap(({ item, type, was, now }) => {
    const layout = type === undefined ? undefined : layoutOf(side, type);
    const title = item.title ?? '';
    const isOther = !isBlank(title) && inScope(item, scope) && atLevel(layout, was, now) !== layout;
    return isOther ? [title] : [];
  });
}

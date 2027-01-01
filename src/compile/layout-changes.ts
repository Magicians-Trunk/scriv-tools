/**
 * What Scrivener's format designer does to a section layout: a layout found by name in one of the
 * project's own formats, shown, changed, copied or taken out, with what remains to save.
 */
import { idsOf } from '../project/project-ids.ts';
import { z } from 'zod';
import { changedBy } from '../edit/changed-by.ts';
import type { Project } from '../project/project.ts';
import type { ProjectChanges } from '../project/save-types.ts';
import { findFormatFile } from './compile-format.ts';
import type { FoundFormat } from './compile-format.ts';
import { layoutDesignSchema, readFormatDesign } from './format-design.ts';
import type { FormatDesign } from './format-design.ts';
import { setDesign } from './format-edit.ts';
import {
  layoutNamed,
  layoutStartSchema,
  layoutToChange,
  styleNamed,
  withLayout,
  withoutLayout,
} from './format-names.ts';
import { partStylesDesignSchema } from './layout-part-style.ts';
import type { PartStylesDesign } from './layout-part-style.ts';
import { LAYOUT_PARTS, layoutStyles } from './layout-styles.ts';

/**
 * The schema of what a change to a section layout gives: how the layout comes about, and any part
 * of its design but its ID and name. What it leaves out stays.
 */
export const layoutChangeSchema = layoutStartSchema.extend({
  ...layoutDesignSchema.omit({ id: true, name: true, hashCount: true }).partial().shape,
  /** Take the layout out, unless a section type still uses it. */
  remove: z.boolean().optional(),
  /** "Number of hashes". `null` goes back to one per level. */
  hashCount: layoutDesignSchema.shape.hashCount.unwrap().nullable().optional(),
  /** The paragraph style of a part, by the style's name. `''` takes the style off the part. */
  styles: partStylesDesignSchema.optional(),
});

/** What a change to a section layout gives. See `layoutChangeSchema`. */
export type LayoutChange = z.infer<typeof layoutChangeSchema>;

/**
 * Puts a copy of a layout's whole model in its format under a new ID. So the copy keeps all of its
 * settings, its formatting too, as Scrivener's copy and paste of a layout row does.
 */
function copyLayoutModel({ model }: FoundFormat, name: string, id: string) {
  const source = model.sectionLayouts.find((held) => held.name === name)!;
  model.sectionLayouts.push({ ...structuredClone(source), id });
}

/** The styles of a layout's parts by ID, with those that a change gives by name. */
const styledParts = (design: FormatDesign, was: PartStylesDesign, given: PartStylesDesign) =>
  changedBy(
    was,
    Object.fromEntries(
      Object.entries(given).map(([part, name]) => [
        part,
        name === undefined || name === '' ? name : styleNamed(design, name).id,
      ]),
    ),
  );

/**
 * A section layout of one of the project's own formats, by name: its design, and the style of each of
 * its parts by name. A part in no style has none.
 */
export async function showLayout(project: Project, layout: string, format?: string) {
  const found = await findFormatFile(project, format);
  const held = readFormatDesign(found);
  const {
    partStyles: _byId,
    characterStyles: _charactersById,
    ...design
  } = layoutNamed(held, layout);
  const { formatting } = found.model.sectionLayouts.find(({ id }) => id === design.id)!;
  const styles = layoutStyles(
    { ...formatting, override: true },
    (id) => held.styles.find((style) => style.id === id)?.name ?? id,
  );
  return {
    ...design,
    /** The style of each part that the layout formats: one paragraph style, one character style, or several. */
    styles: Object.fromEntries(
      LAYOUT_PARTS.filter((part) => formatting?.[part]).map((part) => {
        const { paragraph, character, several } = styles[part] ?? {};
        return [part, { paragraph, character, several }];
      }),
    ),
  };
}

/** Changes a section layout of one of the project's own formats, by name. */
export async function changeLayout(
  project: Project,
  layout: string,
  { remove, add, copy, name, hashCount, styles, ...given }: LayoutChange,
  format?: string,
): Promise<ProjectChanges> {
  const found = await findFormatFile(project, format);
  const design = readFormatDesign(found);
  if (remove) {
    setDesign(project, found, withoutLayout(design, layout));
    return { formats: [found] };
  }
  const start = layoutToChange(design, layout, { add, copy, name }, idsOf(project));
  const partStyles = styles && styledParts(design, start.partStyles, styles);
  const changed = changedBy(start, { ...given, ...(partStyles ? { partStyles } : {}) });
  if (copy !== undefined && !add) {
    copyLayoutModel(found, layout, changed.id);
  }
  const hashed =
    hashCount === undefined ? changed : { ...changed, hashCount: hashCount ?? undefined };
  setDesign(project, found, withLayout(design, hashed));
  return { formats: [found] };
}

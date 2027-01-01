/**
 * The compile formats of a project that share an ID, and Fix Duplicate IDs, which gives each of
 * them a new one. The project's compile settings name a format by its ID. So a format with a new ID
 * loses the section layouts the project gave it, and the choices for the old ID go.
 */
import { idsOf } from '../project/project-ids.ts';
import type { IdSource } from '../project/project-ids.ts';
import type { Project } from '../project/project.ts';
import { listFormats } from './compile-format.ts';
import type { FoundFormat } from './compile-format.ts';
import { readAssignment } from './compile-settings.ts';

/** The formats that share an ID with another of them, in the order given. */
export function sharingIds(formats: readonly FoundFormat[]): FoundFormat[] {
  const counts = new Map<string, number>();
  for (const { id } of formats) {
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return formats.filter(({ id }) => counts.get(id)! > 1);
}

/** The format under a new ID. */
function withNewId(format: FoundFormat, ids: IdSource): FoundFormat {
  const id = ids(`format ${format.name}`);
  format.model.id = id;
  return { ...format, id };
}

/** What Fix Duplicate IDs makes: the formats to save, and what the person should know. */
export interface FixedFormatIds {
  /** Each format that shared its ID, under a new one. */
  formats: FoundFormat[];
  /**
   * A line for each ID whose formats lost the section layouts the project gave them, and for each
   * ID that the last-used format had.
   */
  warnings: string[];
}

/**
 * The project's choices for one shared ID, once its formats have new IDs: each file type that last
 * used the old ID uses the first format's new ID, and the other choices for the old ID go. It gives
 * a line for what the person should know.
 */
function moveChoices(project: Project, old: FoundFormat[], fixed: FoundFormat[]): string[] {
  const settings = project.compileSettings;
  if (!settings) {
    return [];
  }
  const { id } = old[0]!;
  const first = fixed[0]!;
  const warnings: string[] = [];
  if (readAssignment(project, { id }).layouts.size > 0) {
    const names = old.map(({ name }) => `"${name}"`).join(', ');
    warnings.push(
      `The section types no longer have the layouts the project gave ${names}, as each has a new ID. Give them again with scriv-tools format assign.`,
    );
  }
  const used = Object.keys(settings.lastUsedFormats).filter(
    (type) => settings.lastUsedFormats[type] === id,
  );
  for (const type of used) {
    settings.lastUsedFormats[type] = first.id;
  }
  if (used.length > 0) {
    warnings.push(`The project's last-used format is now "${first.name}", under its new ID.`);
  }
  settings.formats = settings.formats.filter((choices) => choices.id !== id);
  return warnings;
}

/**
 * Gives each format of the project that shares its ID with another a new ID, every one of them,
 * as Scrivener's Fix Duplicate IDs does. The project's choices for the old ID go, so each format
 * with a new ID has no section layouts given, and a warning says so for each ID that had them. A
 * last-used format of the old ID becomes the first of its formats in the list, under its new ID,
 * and a warning says so too.
 */
export async function fixFormatIds(project: Project): Promise<FixedFormatIds> {
  const sharing = sharingIds(await listFormats(project));
  const formats = sharing.map((format) => withNewId(format, idsOf(project)));
  const warnings: string[] = [];
  for (const id of new Set(sharing.map((format) => format.id))) {
    const of = (_: FoundFormat, at: number) => sharing[at]!.id === id;
    warnings.push(...moveChoices(project, sharing.filter(of), formats.filter(of)));
  }
  return { formats, warnings };
}

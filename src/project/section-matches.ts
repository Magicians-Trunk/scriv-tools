/** What the target of a section copy takes for the copied items: custom fields, styles and types. */
import * as path from 'pathe';
import type { BinderItem } from '../binder/binder-item.ts';
import { ItemRefusedError, titled } from '../binder/item-refused.ts';
import { EditError } from '../edit/edit-pieces.ts';
import { newUnread } from '../xml/xml-codec.ts';
import { parseXml } from '../xml/xml.ts';
import { copiedFileOf } from './copy-items.ts';
import type { CopiedItems } from './copy-items.ts';
import { newId, utf8Text } from './files.ts';
import { inAnyCase } from './in-any-case.ts';
import { flatten, indexBinder } from './project.ts';
import type { Project } from './project.ts';
import { sectionTypeMatcher, styleMatcher } from './section-looks.ts';
import type { FormatSide, MeaningLost, Refuse, TypesAdded } from './section-looks.ts';
import { titlesRehashed } from './section-titles.ts';
import type { sectionTypes, typeCopy } from './section-types.ts';
import { snapshotsFile } from './snapshots.ts';

/** The section types of the copied items, and where the section goes. */
interface TypedSection {
  /** Each copied item's section type and level in the source, by its ID. */
  typed: ReturnType<typeof sectionTypes>;
  /** The section's binder ID in the source. */
  id: string;
  /** The level that the section takes in the target. */
  level: number;
  /**
   * Whether the target holds the source's own section types and layouts, as a new project does. Each
   * item then keeps its section type, whatever its level.
   */
  sameTypes: boolean;
}

/** What the copy takes in the target, and what the match added there. */
interface SectionMatches {
  /** The custom fields added to the target, by title. */
  fieldsAdded: string[];
  /** Whether the target's format changed. */
  formatChanged: boolean;
  /** The styles added whose MultiMarkdown meaning the target's format gives another style. */
  meaningsLost: MeaningLost[];
  /** Names the target's style for each of the source's, and holds those added. */
  styles: ReturnType<typeof styleMatcher>;
  /** The titles that the compile writes with other hashes in the target. */
  titlesRehashed: string[];
  /** The section types and layouts added to the target. */
  typesAdded: TypesAdded;
  /** Each copied item's level and section types in the target, by its ID in the source. */
  chosen: Parameters<typeof typeCopy>[1];
}

/**
 * Adds the custom fields the copied items hold values in that the target lacks, by title, with
 * their definitions, so their values come across.
 *
 * @throws {@link ItemRefusedError} When the target has a field of the same title of another type.
 */
function addFields(source: Project, target: Project, items: BinderItem[]): string[] {
  const users = (id: string) => items.find((item) => item.metadata?.custom?.[id] !== undefined);
  const added: string[] = [];
  for (const field of source.customFields) {
    const user = users(field.id);
    if (!user) {
      continue;
    }
    const ours = target.customFields.find((held) => inAnyCase(held.title, field.title));
    if (ours && ours.type !== field.type) {
      throw new ItemRefusedError(
        user,
        `uses the custom field "${field.title}", a ${field.type} field, and the target has a ${ours.type} field of that title, so scriv-tools copied nothing.`,
      );
    }
    if (ours) {
      continue;
    }
    const taken = target.customFields.some(({ id }) => id === field.id);
    target.customFields.push({ ...structuredClone(field), id: taken ? newId() : field.id });
    added.push(field.title);
  }
  return added;
}

/** The style IDs a copied file names, each with its item's ID. */
function copiedStyleIds([file, bytes]: [string, Uint8Array]): [string, string][] {
  const name = path.basename(file);
  const { id } = copiedFileOf(file)!;
  const { text } = utf8Text(bytes);
  const named = (ids: string[]) => ids.map((style): [string, string] => [id, style]);
  if (file.startsWith('Files/') && name.endsWith('.styles')) {
    return named(text.split(','));
  }
  if (!file.startsWith('Snapshots/') || name !== 'index.xml') {
    return [];
  }
  const { snapshots } = snapshotsFile.read(parseXml(text, 'Snapshots')!, newUnread());
  return named(snapshots.flatMap(({ styleIds }) => styleIds?.split(',') ?? []));
}

/** The style IDs the copied items' text, notes and snapshots name, each with the item's ID. */
function stylesUsed(copied: CopiedItems): [string, string][] {
  return copied.files.flatMap(copiedStyleIds);
}

/** Matches the custom fields, styles and section types of the copied items with the target's. */
function matchItems(
  sourceSide: FormatSide,
  targetSide: FormatSide,
  copied: CopiedItems,
  { typed, id, level, sameTypes }: TypedSection,
): SectionMatches {
  const items = indexBinder(copied.items).byId;
  const fieldsAdded = addFields(sourceSide.project, targetSide.project, flatten(copied.items));
  let formatChanged = false;
  const changed = () => (formatChanged = true);
  const meaningsLost: MeaningLost[] = [];
  // What the target can't take stops the copy, and names the item it matches.
  let matching: BinderItem;
  const refuse: Refuse = (what, why) => {
    throw new ItemRefusedError(
      matching,
      `uses ${what}, and ${why}, so scriv-tools copied nothing.`,
    );
  };
  const forItem = <Value>(item: string, match: () => Value) => {
    matching = items.get(item)!;
    return match();
  };
  const styles = styleMatcher(sourceSide, targetSide, changed, meaningsLost, refuse);
  for (const [item, style] of stylesUsed(copied)) {
    forItem(item, () => styles.styleOf(style));
  }
  const types = sectionTypeMatcher(sourceSide, targetSide, changed, refuse);
  // An item that names a section type its project lacks takes none.
  const listed = new Map<string | undefined, string>(
    sourceSide.project.sectionTypes.definitions.map(({ id: type }) => [type, type]),
  );
  const sectionLevel = typed.get(id)!.level;
  const chosen = new Map(
    [...typed].map(([item, { level: was, type, childDefault }]) => {
      const now = level + was - sectionLevel;
      const match = (held: string | undefined, at: number) =>
        sameTypes ? listed.get(held) : forItem(item, () => types.typeOf(held, was + at, now + at));
      return [item, { now, type: match(type, 0), childDefault: match(childDefault, 1) }];
    }),
  );
  const moved = [...typed].map(([item, { level: was, type }]) => ({
    item: items.get(item)!,
    type,
    was,
    now: chosen.get(item)!.now,
  }));
  return {
    fieldsAdded,
    formatChanged,
    meaningsLost,
    styles,
    titlesRehashed: sameTypes ? titlesRehashed(sourceSide, moved) : [],
    typesAdded: types.added,
    chosen,
  };
}

/**
 * Matches the custom fields, styles and section types of the copied items with the target's, and
 * adds to the target's model those that it lacks. It writes no file.
 *
 * @param sourceSide - The project that the section is in, with its format.
 * @param targetSide - The project that it goes into, with its format, changed in place.
 * @param copied - The copied items.
 * @param section - Their section types, and where the section goes.
 * @returns What the copy takes in the target, and what it added there.
 * @throws {@link EditError} When the target can't take a field, a style or a section type. It
 *   names the item by the title that the source's binder shows. It is no `ItemRefusedError`, since
 *   the item is not one of the target's.
 */
export async function sectionMatches(
  sourceSide: FormatSide,
  targetSide: FormatSide,
  copied: CopiedItems,
  section: TypedSection,
): Promise<SectionMatches> {
  try {
    return await titled(sourceSide.project, () =>
      matchItems(sourceSide, targetSide, copied, section),
    );
  } catch (error) {
    throw error instanceof ItemRefusedError ? new EditError(error.message) : error;
  }
}

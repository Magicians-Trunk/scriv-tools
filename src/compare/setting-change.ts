/**
 * What a settings comparison gives: each thing that changed, by its kind, with its values before
 * and after, grouped under the Diff's headings. It also gives the pairing and the field-by-field
 * comparison that every kind of setting uses.
 */
import type { CompileChoices } from '../compile/compile-choices.ts';
import type { FormatDesign, LayoutDesign, StyleDesign } from '../compile/format-design.ts';
import type { StyleFormat } from '../project/project-styles.ts';
import type { StyleDetails } from '../project/style-details.ts';
import type {
  CustomField,
  Label,
  LabelSettings,
  LevelTypes,
  SectionTypeDefinition,
  Status,
  StatusSettings,
} from '../project/scrivx.ts';
import { same } from '../rtf/rich-text.ts';
import { valueChanges } from './value-compare.ts';
import type { ValueChange } from './value-compare.ts';

/** One value of a setting that changed, under the design's own key. */
export interface SettingField {
  /** The design's key, such as `titlePrefix`. */
  field: string;
  /** The part of it that changed, for a field of parts: a separator's `between`, a section type's name. */
  part?: string;
  /** Its value before, with IDs as the names the app shows. */
  was: unknown;
  /** Its value after, with IDs as the names the app shows. */
  now: unknown;
}

/** What became of a setting: it came, went, took a new name, or changed. */
export type SettingChangeKind = 'added' | 'removed' | 'renamed' | 'changed';

/** One thing that changed, by its kind, with its values before and after to draw it from. */
export interface ThingChange<Kind extends string, Value> {
  /** What kind of thing it is. */
  kind: Kind;
  /** Its name as the app shows it: the new one, or the old one for a thing removed. */
  name: string;
  /** Its old name, for a thing renamed. */
  wasName?: string;
  /** What became of it. */
  change: SettingChangeKind;
  /** Each value that changed. None for a thing added or removed. */
  fields: SettingField[];
  /** The thing before. Missing for one added. */
  was?: Value;
  /** The thing after. Missing for one removed. */
  now?: Value;
}

/** A style's look as the Diff compares it: its format, then its tab stops and adornments. */
export type StyleSettings = StyleFormat & StyleDetails;
/** A style of the project's stylesheet. */
export type StyleSettingChange = ThingChange<'style', StyleSettings>;
/** The compile's own choices, whichever format runs. */
export type CompileSettingChange = ThingChange<'compile', CompileChoices>;
/** A compile format of the project's own. */
export type FormatSettingChange = ThingChange<'format', FormatDesign>;
/** A section layout of a format, with the section types that use it in the newer version. */
export type LayoutSettingChange = ThingChange<'layout', LayoutDesign> & {
  /** The section types that use the layout in the newer version, each by its name. */
  usedBy: string[];
};
/** A format's own setting for a style. */
export type FormatStyleSettingChange = ThingChange<'format-style', StyleDesign>;
/** A section type. */
export type SectionTypeSettingChange = ThingChange<'section-type', SectionTypeDefinition>;
/** Which section type each kind of item takes at each level. */
export type SectionLevelsSettingChange = ThingChange<'section-levels', LevelTypes>;
/** The label list's own settings: its title and default. */
export type LabelListSettingChange = ThingChange<'label-list', LabelSettings>;
/** A label of the label list. */
export type LabelSettingChange = ThingChange<'label', Label>;
/** The status list's own settings: its title and default. */
export type StatusListSettingChange = ThingChange<'status-list', StatusSettings>;
/** A status of the status list. */
export type StatusSettingChange = ThingChange<'status', Status>;
/** A custom metadata field. */
export type CustomFieldSettingChange = ThingChange<'custom-field', CustomField>;
/** Any other setting, by its key, with its raw changes. */
export type OtherSettingChange = ThingChange<'other', never> & {
  /** Each raw value under the key that changed, with its path and its values before and after. */
  changes: ValueChange[];
};

/** One compile format's changes: the format's own first, then its layouts, then its styles. */
export interface FormatSettingsGroup {
  /** The format's name: the new one, or the old one for a format removed. */
  name: string;
  /** The format's changes, in the window's order. */
  changes: (FormatSettingChange | LayoutSettingChange | FormatStyleSettingChange)[];
}

/** The Project Settings tabs, in the window's order. */
export const PROJECT_SETTINGS_TABS = ['custom-fields', 'lists', 'section-types'] as const;

/** One Project Settings tab's changes. */
export interface ProjectSettingsGroup {
  /** The tab. */
  tab: (typeof PROJECT_SETTINGS_TABS)[number];
  /** Its changes, in the tab's order. */
  changes: (
    | CustomFieldSettingChange
    | LabelListSettingChange
    | LabelSettingChange
    | StatusListSettingChange
    | StatusSettingChange
    | SectionTypeSettingChange
    | SectionLevelsSettingChange
  )[];
}

/** Two versions' settings compared, under the Diff's headings, in their order. Empty is the same. */
export interface SettingsComparison {
  /** The stylesheet's styles: in the new version's order, then those removed. */
  styles: StyleSettingChange[];
  /** The compile's choices: one change at most. */
  compile: CompileSettingChange[];
  /** The project's own compile formats, each with its layouts and styles under it. */
  formats: FormatSettingsGroup[];
  /** The Project Settings tabs that changed. */
  project: ProjectSettingsGroup[];
  /** Settings with no design, each by its key. */
  other: OtherSettingChange[];
}

/** The format's separators, compared part by part. */
const SEPARATOR_KEYS = new Set(['folderSeparators', 'textSeparators']);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Each value of two records that differs, but those left out. Separators go part by part. */
export function fieldChanges<T extends object>(was: T, now: T, skip: readonly string[] = []) {
  const fields: SettingField[] = [];
  const keys = new Set([...Object.keys(was), ...Object.keys(now)]);
  for (const field of keys) {
    if (skip.includes(field)) {
      continue;
    }
    const before: unknown = Reflect.get(was, field);
    const after: unknown = Reflect.get(now, field);
    if (same(before, after)) {
      continue;
    }
    if (SEPARATOR_KEYS.has(field) && isRecord(before) && isRecord(after)) {
      for (const part of Object.keys(after)) {
        if (!same(before[part], after[part])) {
          fields.push({ field, part, was: before[part], now: after[part] });
        }
      }
    } else {
      fields.push({ field, was: before, now: after });
    }
  }
  return fields;
}

/** Two lists' entries paired by ID: in the new list's order, then those only the old one has. */
export function paired<T extends { id: string }>(was: readonly T[], now: readonly T[]) {
  const before = new Map(was.map((entry) => [entry.id, entry]));
  const pairs = now.map((entry) => ({ was: before.get(entry.id), now: entry }));
  const held = new Set(now.map(({ id }) => id));
  return [
    ...pairs,
    ...was.filter(({ id }) => !held.has(id)).map((entry) => ({ was: entry, now: undefined })),
  ];
}

/** What became of one thing, or nothing when it is the same. */
export function thingChange<Kind extends string, Value>(
  kind: Kind,
  names: { was?: string | undefined; now?: string | undefined },
  values: { was?: Value | undefined; now?: Value | undefined },
  fields: () => SettingField[],
): ThingChange<Kind, Value> | undefined {
  const { was, now } = values;
  const sides = { ...(was === undefined ? {} : { was }), ...(now === undefined ? {} : { now }) };
  if (now === undefined) {
    return { kind, name: names.was!, change: 'removed', fields: [], ...sides };
  }
  if (was === undefined) {
    return { kind, name: names.now!, change: 'added', fields: [], ...sides };
  }
  const changed = fields();
  const name = names.now!;
  if (names.was !== name) {
    return { kind, name, wasName: names.was!, change: 'renamed', fields: changed, ...sides };
  }
  return changed.length > 0
    ? { kind, name, change: 'changed', fields: changed, ...sides }
    : undefined;
}

export const present = <T>(value: T | undefined): value is T => value !== undefined;

/** A raw part of the project that changed without its design changing, by its key. */
export function otherChanges(key: string, was: unknown, now: unknown): OtherSettingChange[] {
  const changes = valueChanges(was, now);
  return changes.length === 0
    ? []
    : [{ kind: 'other', name: key, change: 'changed', fields: [], changes }];
}

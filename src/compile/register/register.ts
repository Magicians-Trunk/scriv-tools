/**
 * Every setting and placeholder of Scrivener's compiler, each with what a compile to Markdown does
 * with it. Each pane has a file of its own in `panes/`. The compile reads its stops and warnings
 * for what it does not write from here. A setting that the schemas of the files read, and that has
 * no entry here, fails the test of the register.
 */
import { contents } from './panes/contents.ts';
import { fileTypes } from './panes/file-types.ts';
import { footnotesComments } from './panes/footnotes-comments.ts';
import { generalOptions } from './panes/general-options.ts';
import { markdownOptions } from './panes/markdown-options.ts';
import { metadata } from './panes/metadata.ts';
import { otherOutputs } from './panes/other-outputs.ts';
import { placeholdersItems } from './panes/placeholders-items.ts';
import { placeholdersNumbers } from './panes/placeholders-numbers.ts';
import { placeholdersPages } from './panes/placeholders-pages.ts';
import { placeholdersProject } from './panes/placeholders-project.ts';
import { plainText } from './panes/plain-text.ts';
import { processing } from './panes/processing.ts';
import { replacements } from './panes/replacements.ts';
import { sectionLayouts } from './panes/section-layouts.ts';
import { sectionTypes } from './panes/section-types.ts';
import { separators } from './panes/separators.ts';
import { statistics } from './panes/statistics.ts';
import { styles } from './panes/styles.ts';
import { tableOfContents } from './panes/table-of-contents.ts';
import { tables } from './panes/tables.ts';
import { textLayout } from './panes/text-layout.ts';
import { textToMarkdown } from './panes/text-to-markdown.ts';
import { titleLinks } from './panes/title-links.ts';
import { transformations } from './panes/transformations.ts';
import { IN_THE_TEXT } from './setting-entry.ts';
import type { LeftOutId } from './left-out-id.ts';
import type { SettingId } from './setting-id.ts';
import type { SettingEntry, Warns } from './setting-entry.ts';

/** The entries of every pane. */
const PANES = {
  contents,
  'file-types': fileTypes,
  'footnotes-comments': footnotesComments,
  'general-options': generalOptions,
  'markdown-options': markdownOptions,
  metadata,
  'other-outputs': otherOutputs,
  'placeholders-items': placeholdersItems,
  'placeholders-numbers': placeholdersNumbers,
  'placeholders-pages': placeholdersPages,
  'placeholders-project': placeholdersProject,
  'plain-text': plainText,
  processing,
  replacements,
  'section-layouts': sectionLayouts,
  'section-types': sectionTypes,
  separators,
  statistics,
  styles,
  'table-of-contents': tableOfContents,
  tables,
  'text-layout': textLayout,
  'text-to-markdown': textToMarkdown,
  'title-links': titleLinks,
  transformations,
};

/** The entries of every pane, by pane. */
type Panes = typeof PANES;

/**
 * Each setting and placeholder, as the panes give them. `SettingId` names the same ones, so that the
 * library's reference shows each.
 */
export type RegisteredId = {
  [Pane in keyof Panes]: `${Pane}/${keyof Panes[Pane] & string}`;
}[keyof Panes];

/**
 * The settings whose state says the compile goes on without them, as the panes give them. `LeftOutId`
 * names the same ones, so that the library's reference shows each.
 */
export type WarnedId = {
  [Pane in keyof Panes]: {
    [Key in keyof Panes[Pane] & string]: Panes[Pane][Key] extends { state: Warns }
      ? `${Pane}/${Key}`
      : never;
  }[keyof Panes[Pane] & string];
}[keyof Panes];

/** Every setting and placeholder of Scrivener's compiler, in the order of the panes' names. */
export const SETTINGS: ReadonlyMap<string, SettingEntry> = new Map(
  Object.entries(PANES).flatMap(([pane, entries]) =>
    Object.entries<SettingEntry>(entries).map(([key, entry]) => [`${pane}/${key}`, entry]),
  ),
);

/** What the compile does in the place of each setting that it goes on without, by its ID. */
const LEFT_OUT = new Map(
  [...SETTINGS].flatMap(([id, { state }]): [string, Warns][] =>
    state.is === 'warns' ? [[id, state]] : [],
  ),
);

/** Whether an ID names a setting that the compile goes on without. */
export const isLeftOut = (id: string): id is LeftOutId => LEFT_OUT.has(id);

/**
 * What the compile does in the place of a setting that it goes on without.
 *
 * @param id - The setting.
 * @returns What the register says of it.
 */
export const leftOutState = (id: LeftOutId): Warns => LEFT_OUT.get(id)!;

/**
 * A setting or placeholder of Scrivener's compiler.
 *
 * @param id - Its pane and its name in the pane.
 * @returns What the register says of it.
 */
export const settingOf = (id: SettingId): SettingEntry => SETTINGS.get(id)!;

/**
 * Why an editor of compile formats and settings needs no field for a setting: it has no effect on the
 * text, a person types it in a document, or what its entry says.
 *
 * @param entry - What the register says of the setting.
 * @returns The reason, as a sentence. Nothing for a setting that needs a field.
 */
export function noFieldReason({
  noField,
  hasField,
  state,
  group,
}: SettingEntry): string | undefined {
  if (noField !== undefined) {
    return noField;
  }
  if (hasField) {
    return undefined;
  }
  if (state.is === 'no effect') {
    return state.reason;
  }
  return group === undefined ? undefined : IN_THE_TEXT;
}

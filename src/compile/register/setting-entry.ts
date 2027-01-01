/**
 * What the register says of one setting or placeholder of Scrivener's compiler: its name and pane
 * in Scrivener, where a project's files hold it, and what a compile to Markdown does with it. Each
 * pane has a file of its own beside this one, and `register.ts` joins them.
 */

/** In the place of a sample's name: no compile of Scrivener's in the repository shows the setting. */
export const NOT_PROVEN = 'not proven';

/** The compile writes the setting. */
export interface Written {
  /** Always `written`. */
  is: 'written';
  /** The sample that Scrivener compiled and that shows it, by its fixture's name, or `NOT_PROVEN`. */
  sample: string;
  /** Where the compile stops, or writes its own choice, as a sentence. */
  limit?: string;
}

/** The compile stops on the setting when it is on. */
export interface Stops {
  /** Always `stops`. */
  is: 'stops';
  /** Why, as a sentence. */
  reason: string;
  /** The ID of the setting that the stop names in its place, which turns this one on with it. */
  partOf?: string;
}

/** The compile goes on without the setting, and warns of it. */
export interface Warns {
  /** Always `warns`. */
  is: 'warns';
  /** What the compile does in its place, as a sentence. */
  leaves: string;
  /** `NOT_PROVEN` where no sample shows that Scrivener writes the same. */
  sample?: typeof NOT_PROVEN;
  /** The ID of the setting that turns it on, whose warning counts for it too. */
  partOf?: string;
}

/** The setting changes nothing in the text of a Markdown compile. */
export interface NoEffect {
  /** Always `no effect`. */
  is: 'no effect';
  /** Why, as a sentence. */
  reason: string;
}

/** What a compile to Markdown does with a setting. */
export type SettingState = Written | Stops | Warns | NoEffect;

/** One setting or placeholder of Scrivener's compiler. */
export type SettingEntry = SettingFacts & WindowLabels;

/**
 * Where Scrivener's compile window shows a setting: the labels of its controls, as the window shows
 * them, or why it shows none.
 */
export type WindowLabels =
  | {
      /** The label of each control that sets it, such as a checkbox's title or `Footnote format:`. */
      labels: readonly string[];
      /** An entry with labels gives no reason for none. */
      noLabel?: never;
    }
  | {
      /** Why the compile window shows no label for it, as a sentence. */
      noLabel: string;
      /** An entry with no label gives none. */
      labels?: never;
    };

/** The groups of the placeholders, with the names and in the order of Scrivener's List of All Placeholders. */
export const PLACEHOLDER_GROUPS = [
  'Template Placeholders',
  'Scriptwriting Placeholders',
  'Compile Placeholders',
  'Page Numbers',
  'Headers and Footers',
  'Comments, Footnotes and Layout',
  'Document Variables',
  'Current Date and Time',
  'User and Project Information',
  'Statistics',
  'Auto-Numbering',
  'Images and Text',
  'Miscellaneous',
] as const;

/** A group of the placeholders. */
export type PlaceholderGroup = (typeof PLACEHOLDER_GROUPS)[number];

/** What the register knows of a setting, but for its labels. */
export interface SettingFacts {
  /** Its name, in Scrivener's own words, with what tells it apart. */
  name: string;
  /** Where Scrivener shows it: a tab of the compile panel, or a pane of the format designer. */
  pane: string;
  /**
   * Where the files hold it, in what their schemas read: the path of an element, such as
   * `CompileFormat/Styles/Style/Prefix`, or of an attribute, such as `CompileFormat/Styles/Style@Type`.
   * A path that ends in `/**` takes in all that the element holds.
   */
  at?: readonly string[];
  /**
   * Where the files hold it, in what their schemas keep and do not read. Scrivener's program gives
   * the names. Where no sample shows whether a name is an element or an attribute, both are here.
   */
  unread?: readonly string[];
  /**
   * The names of a placeholder, in small letters. A `#` in one stands for a number, and a `*` for any
   * text.
   */
  placeholders?: readonly string[];
  /** The group of a placeholder. Every placeholder has one, and no other setting does. */
  group?: PlaceholderGroup;
  /**
   * What a placeholder writes in Scrivener, as a sentence for a person. Its state says what a compile
   * to Markdown does with it.
   */
  writes?: string;
  /** What the compile does with it. */
  state: SettingState;
  /** Why an editor needs no field for it, as a sentence. An editor has a field for every other one. */
  noField?: string;
  /**
   * Set where an editor has a field for a setting that changes nothing in the text of a compile, or
   * for one that placeholders go by.
   */
  hasField?: true;
}

/**
 * Why a setting has no field: Scrivener's program names it, and no file that Scrivener wrote shows
 * how it keeps the value.
 */
export const NEEDS_SAMPLE = 'No file from Scrivener shows how it keeps this setting.';

/** The entries of one pane, each by a name of its own in the pane. */
export type PaneEntries = Readonly<Record<string, SettingEntry>>;

/** The state of a setting that the compile writes, as the sample shows. */
export const written = (sample: string, limit?: string): Written => ({
  is: 'written',
  sample,
  ...(limit === undefined ? {} : { limit }),
});

/** The state of a setting that stops the compile. */
export const stops = (reason: string, partOf?: string): Stops => ({
  is: 'stops',
  reason,
  ...(partOf === undefined ? {} : { partOf }),
});

/** The state of a setting that the compile goes on without, with a warning. */
export const warns = (leaves: string, partOf?: string): Warns => ({
  is: 'warns',
  leaves,
  ...(partOf === undefined ? {} : { partOf }),
});

/** The state of a setting that changes nothing in the text. */
export const noEffect = (reason: string): NoEffect => ({ is: 'no effect', reason });

/** Why an editor has no field for what the text of a document holds. */
export const IN_THE_TEXT = 'The text of a document holds it.';

/** Why the window shows no label for a rule of the compile. */
export const A_RULE = 'A rule of the compile, which no control of the window sets.';

/** Why the window shows no label for a choice of a menu that has none. */
export const IN_A_MENU = 'The window shows it as a choice of a menu that has no label.';

/** Why the window shows no label for a column of the replacements table. */
export const IN_THE_TABLE =
  'The window shows it as a column of the replacements table, which has no label.';

/** Why the window shows no label for what the sample of a layout sets. */
export const ON_THE_SAMPLE =
  'The window sets it on the sample of the layout, with the menus of the Format menu.';

/** Why the window shows no label for what the sample text of a style sets. */
export const ON_THE_STYLE =
  'The window sets it on the sample text of the style, with the menus of the Format menu.';

/** Why the window shows no label for a list. */
export const AS_A_LIST = 'The window shows it as a list, with no label.';

/** Why an entry has no label that the compile window of the installed Scrivener shows. */
export const NOT_SHOWN = 'The compile window of Scrivener 3.5.2 shows no label for it.';

/** Why the compile window shows no label for a setting of the project. */
export const IN_PROJECT_SETTINGS = "Scrivener's Project Settings sets it, not the compile window.";

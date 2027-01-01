/**
 * What the list of ingest options says of one option: where it lives, its values and its default,
 * what it changes in an ingest, and whether the ingest of scriv-tools takes it. Scrivener's import
 * options and the ingest's own each have a file beside this one, and `ingest-options.ts` joins them.
 */

/**
 * Where an option lives: Scrivener's Preferences, an import dialog, the binder of the project, the
 * project's settings of a sync with an external folder, the command line of `item ingest`, the
 * Source step's settings, or a rule of the ingest that no person sets.
 */
export type IngestOptionPlace =
  | 'preferences'
  | 'import-dialog'
  | 'binder'
  | 'folder-sync'
  | 'command-line'
  | 'source-step'
  | 'ingest-rule';

/**
 * A key of the ingest's code that holds an option: an argument of `item ingest`, a setting of the
 * Source step, a field of a kind of classify rule, or a setting of `IngestSettings`. The rules of the
 * Source step and its pairing of moved files count by their parts.
 */
export type IngestCodeKey =
  | 'command/project'
  | 'command/selector'
  | 'command/path'
  | 'command/format'
  | 'command/file-type'
  | 'command/mapping'
  | 'command/field'
  | 'command/list-mark'
  | 'command/number-mark'
  | 'command/list-indent'
  | 'command/table-dashes'
  | 'command/left-colons'
  | 'command/dash-spaces'
  | 'command/looks-around-code'
  | 'command/reading'
  | 'command/side'
  | 'command/dry-run'
  | 'command/no-input'
  | 'command/json'
  | 'command/quiet'
  | 'command/remove-leftovers'
  | 'command/refuse-outside-files'
  | 'source/folder'
  | 'source/ignore'
  | 'source/newFileAs'
  | 'source/fittingStyle'
  | 'source/originalStyle'
  | 'source/newTitleCase'
  | 'source/newHeadingPlace'
  | 'source/field'
  | 'source/mapping'
  | 'source/destination'
  | 'source/movedFiles/compareWith'
  | 'source/movedFiles/likeness'
  | 'source/movedFiles/limit'
  | 'rule/prefix/text'
  | 'rule/prefix/style'
  | 'rule/shape/shape'
  | 'rule/shape/sectionType'
  | 'rule/path/pattern'
  | 'rule/path/sectionType'
  | 'rule/front-matter/field'
  | 'rule/front-matter/value'
  | 'rule/front-matter/sectionType'
  | 'settings/newFile'
  | 'settings/changedFile'
  | 'settings/deletedFile'
  | 'settings/changedTitle'
  | 'settings/snapshot'
  | 'settings/lostChange';

/** The values that an option takes. */
export type IngestValues =
  | {
      /** On or off. */
      kind: 'switch';
    }
  | {
      /** One of a list of choices. */
      kind: 'choice';
      /** Each choice, in the words of its window or its code. */
      choices: readonly string[];
    }
  | {
      /** A whole number. */
      kind: 'number';
      /** The least number it takes. */
      min: number;
      /** The greatest number it takes, where it has one. */
      max?: number;
    }
  | {
      /** A text, or a list of texts. */
      kind: 'text';
      /** What the text holds, as a sentence. */
      what: string;
    };

/** The ingest takes the option. */
export interface IngestTaken {
  /** Always `taken`. */
  is: 'taken';
  /** The keys of the ingest's code that hold it. */
  at: readonly IngestCodeKey[];
}

/** The option changes an ingest of Markdown files, and the ingest of scriv-tools does not take it. */
export interface IngestNotTaken {
  /** Always `not taken`. */
  is: 'not taken';
  /** What the ingest does in its place, as a sentence. */
  reason: string;
}

/** No source says whether the option changes an import of a Markdown file. */
export interface IngestNotProven {
  /** Always `not proven`. */
  is: 'not proven';
  /** What no source says, as a sentence. */
  reason: string;
}

/** The option changes no import of a Markdown file. */
export interface IngestNoEffect {
  /** Always `no effect`. */
  is: 'no effect';
  /** Why, as a sentence. */
  reason: string;
}

/** What the ingest of scriv-tools does with an option. */
export type IngestOptionState = IngestTaken | IngestNotTaken | IngestNotProven | IngestNoEffect;

/** One option that changes an ingest, or an import of Scrivener's. */
export interface IngestOption {
  /** Its name, in Scrivener's own words, or those of the ingest's code. */
  name: string;
  /** Where it lives. */
  place: IngestOptionPlace;
  /** The heading that it sits under, as Scrivener's window or the ingest's settings group it. */
  group: string;
  /** The label of each control of Scrivener 3.5.2 that sets it, as the window shows it. */
  labels?: readonly string[];
  /** The values it takes. */
  values: IngestValues;
  /** Its default, as a value or a sentence, or `NOT_PROVEN` where no source gives one. */
  default: string;
  /** What it changes in an ingest, as a sentence. */
  changes: string;
  /** Where the list found it: a passage of the manual, a window of Scrivener, or the ingest's code. */
  sources: readonly string[];
  /** What the ingest of scriv-tools does with it. */
  state: IngestOptionState;
  /** Why an editor of the ingest needs no field for an option that the ingest takes, as a sentence. */
  noField?: string;
}

/** The options of one file of the list, each by a name of its own. */
export type IngestOptionEntries = Readonly<Record<string, IngestOption>>;

/** The state of an option that the ingest takes. */
export const taken = (...at: IngestCodeKey[]): IngestTaken => ({ is: 'taken', at });

/** The state of an option that the ingest does not take. */
export const notTaken = (reason: string): IngestNotTaken => ({ is: 'not taken', reason });

/** The state of an option that no source shows to change an import of a Markdown file, or not. */
export const notProven = (reason: string): IngestNotProven => ({ is: 'not proven', reason });

/** The state of an option that changes no import of a Markdown file. */
export const noEffect = (reason: string): IngestNoEffect => ({ is: 'no effect', reason });

/** An option that is on or off. */
export const SWITCH: IngestValues = { kind: 'switch' };

/** The default of a switch that is on. */
export const ON = 'On';

/** The default of a switch that is off. */
export const OFF = 'Off';

/**
 * The ingest's own options: the arguments of `item ingest`, the settings of the Source step with its
 * rules and its pairing of moved files, and the rules of `IngestSettings`, each of which has one
 * value.
 */
import { headingPlaceRuleSchema, titleCaseRuleSchema } from '../../compile/heading-rules.ts';
import { newFileAsSchema } from '../../steps/source-settings.ts';
import { INGEST_SETTINGS } from '../ingest-settings.ts';
import { movedFiles } from './ingest-moved.ts';
import { OFF, ON, SWITCH, taken } from './ingest-option.ts';
import type { IngestSettings } from '../ingest-settings.ts';
import type { IngestCodeKey, IngestOption, IngestOptionEntries } from './ingest-option.ts';

/** Where the list found the arguments of the command. */
const COMMAND = 'scriv-tools item ingest --help';

/** Where the list found the settings of the Source step. */
const SOURCE = 'scriv-tools: the Source step, sourceSettings';

/** Where the list found the classify rules. */
const RULES = 'scriv-tools: the Source step, classifyRuleSchema';

/** Where the list found the rules of the ingest that have one value. */
const SETTINGS = 'scriv-tools: IngestSettings';

/** The default of an option that has none: nothing is set. */
const NONE = 'None.';

/** Why a setting with one value needs no field. */
const ONE_VALUE = 'It has one value, so a person has nothing to choose.';

/** Why an option of what the command prints needs no field. */
const OUTPUT = 'It changes what the command prints, not what the ingest writes.';

/** The values of a classify rule: no rule, or as many as a person adds. */
const RULE = { kind: 'text', what: 'A list of rules, each with an ID of its own.' } as const;

/**
 * A kind of classify rule of the Source step.
 *
 * @param name - Its name.
 * @param changes - What a rule of the kind does, as a sentence.
 * @param fields - The keys of the fields of a rule of the kind, but `match`.
 * @returns The option.
 */
function classifyRule(name: string, changes: string, ...fields: IngestCodeKey[]): IngestOption {
  return {
    name,
    place: 'source-step',
    group: 'Rules',
    values: RULE,
    default: NONE,
    changes,
    sources: [RULES],
    state: taken(...fields),
  };
}

/** An option of the command line that answers a question about places, by the ID of each. */
const placeAnswer = (
  option: 'reading' | 'side',
  {
    what,
    ...said
  }: Pick<IngestOption, 'name' | 'group' | 'default' | 'changes' | 'noField'> & {
    what: string;
  },
): IngestOption => ({
  ...said,
  place: 'command-line',
  values: { kind: 'text', what },
  sources: [COMMAND],
  state: taken(`command/${option}`),
});

/**
 * A rule of `IngestSettings`, which has one value.
 *
 * @param name - Its name.
 * @param group - The box of the Ingest stage that applies it.
 * @param key - Its key in `IngestSettings`.
 * @param changes - What it does, as a sentence.
 * @returns The option.
 */
function ingestRule(
  name: string,
  group: string,
  key: keyof IngestSettings,
  changes: string,
): IngestOption {
  return {
    name,
    place: 'ingest-rule',
    group,
    values: { kind: 'choice', choices: [INGEST_SETTINGS[key]] },
    default: INGEST_SETTINGS[key],
    changes,
    sources: [SETTINGS],
    state: taken(`settings/${key}`),
    noField: ONE_VALUE,
  };
}

/**
 * An option of `item ingest` that changes what the command prints or saves, off by default.
 *
 * @param name - Its name.
 * @param argument - The command's argument, without its dashes.
 * @param changes - What it does, as a sentence.
 * @param noField - Why an editor of the ingest needs no field for it, as a sentence.
 * @returns The option.
 */
function outputSwitch(
  name: string,
  argument: 'dry-run' | 'no-input' | 'json' | 'quiet' | 'remove-leftovers' | 'refuse-outside-files',
  changes: string,
  noField: string,
): IngestOption {
  return {
    name,
    place: 'command-line',
    group: 'Output',
    values: SWITCH,
    default: OFF,
    changes,
    sources: [COMMAND],
    state: taken(`command/${argument}`),
    noField,
  };
}

/**
 * A switch of the Source step for the styles of text that comes back, on by default.
 *
 * @param name - Its name.
 * @param key - Its key in the Source step's settings.
 * @param changes - What it does, as a sentence.
 * @returns The option.
 */
const styleBack = (
  name: string,
  key: 'fittingStyle' | 'originalStyle',
  changes: string,
): IngestOption => ({
  name,
  place: 'source-step',
  group: 'Styles back',
  values: SWITCH,
  default: ON,
  changes,
  sources: [SOURCE],
  state: taken(`source/${key}`),
});

/**
 * A choice of the Source step for what the compile loses of a new heading. The person says without it.
 *
 * @param name - Its name.
 * @param key - Its key in the Source step's settings.
 * @param choices - Its values.
 * @param changes - What it does, as a sentence.
 * @returns The option.
 */
const headingBack = (
  name: string,
  key: 'newTitleCase' | 'newHeadingPlace',
  choices: readonly string[],
  changes: string,
): IngestOption => ({
  name,
  place: 'source-step',
  group: 'Headings back',
  values: { kind: 'choice', choices },
  default: 'The command asks. With no terminal, the heading stays out.',
  changes,
  sources: [SOURCE],
  state: taken(`source/${key}`),
});

export const ingestOwn = {
  project: {
    name: 'Project',
    place: 'command-line',
    group: 'Input',
    values: { kind: 'text', what: 'The path of a .scriv project.' },
    default: NONE,
    changes: 'The project that the ingest writes into.',
    sources: [COMMAND],
    state: taken('command/project'),
    noField: 'The Your project stage is the project.',
  },
  folder: {
    name: 'Markdown folder',
    place: 'source-step',
    group: 'Input',
    values: {
      kind: 'text',
      what: 'The path of a Markdown or MDX file, or of a folder of them.',
    },
    default: NONE,
    changes: 'The files that the ingest takes in.',
    sources: [COMMAND, SOURCE],
    state: taken('command/path', 'source/folder'),
  },
  ignore: {
    name: 'Ignored files',
    place: 'source-step',
    group: 'Input',
    values: {
      kind: 'text',
      what: 'A list of globs over the path of a file from the folder, such as drafts/**.',
    },
    default: NONE,
    changes:
      'The classification leaves out each file that a glob matches, unless the project compiles it.',
    sources: [SOURCE],
    state: taken('source/ignore'),
  },
  format: {
    name: 'Compile format',
    place: 'command-line',
    group: 'Classify',
    values: { kind: 'text', what: 'A format of the project, by its name, file name or path.' },
    default: 'The format of the last compile.',
    changes: 'The format whose compile the classification runs in reverse.',
    sources: [COMMAND],
    state: taken('command/format'),
    noField: 'The compile graph belongs to one compile format, so no box sets the format.',
  },
  'file-type': {
    name: 'File type',
    place: 'command-line',
    group: 'Classify',
    values: {
      kind: 'text',
      what: 'A file type of the format that the compile writes Markdown for.',
    },
    default:
      'mmd where the format has it, else its one type, else the current type of the project.',
    changes: 'The file type whose compile the classification runs in reverse.',
    sources: [COMMAND],
    state: taken('command/file-type'),
    noField: 'The compile graph belongs to the project, so no box sets the file type.',
  },
  mapping: {
    name: 'Style mapping',
    place: 'source-step',
    group: 'Classify',
    values: {
      kind: 'text',
      what: 'A JSON file that names the styles of a quote, a code block, a code span, strong text and emphasis.',
    },
    default: "Scrivener's names for these styles.",
    changes: 'The project style that each of these Markdown constructs takes.',
    sources: [COMMAND, SOURCE],
    state: taken('command/mapping', 'source/mapping'),
  },
  field: {
    name: 'Path field',
    place: 'source-step',
    group: 'Classify',
    values: { kind: 'text', what: 'The ID of a custom field of the Text type.' },
    default:
      'TargetFile with the rules of the Source step. Without them, the binder ID in the name of each file.',
    changes: 'The field that keeps the path of each file on its item, which finds the item again.',
    sources: [COMMAND, SOURCE],
    state: taken('command/field', 'source/field'),
  },
  'markdown-style': {
    name: 'Lists and tables in the Markdown',
    place: 'command-line',
    group: 'Classify',
    values: {
      kind: 'text',
      what: 'The mark of bulleted and numbered items, the indent of a list, the dash row of a table, and the marks of a look around code.',
    },
    default: '* and 1., 4 spaces, 5 dashes with a colon on the left, and marks around no code.',
    changes: 'How the compile writes them, which the ingest compares the files with.',
    sources: [COMMAND],
    state: taken(
      'command/list-mark',
      'command/number-mark',
      'command/list-indent',
      'command/table-dashes',
      'command/left-colons',
      'command/dash-spaces',
      'command/looks-around-code',
    ),
    noField: 'The compile sets it, so the box of the compile that writes the Markdown has it.',
  },
  'rule-prefix': classifyRule(
    'By paragraph start',
    'Each paragraph whose Markdown starts with the text takes the style.',
    'rule/prefix/text',
    'rule/prefix/style',
  ),
  'rule-shape': classifyRule(
    'By shape',
    'Each file whose headings, runs of text and code fences come in the order takes the section type.',
    'rule/shape/shape',
    'rule/shape/sectionType',
  ),
  'rule-path': classifyRule(
    'By path',
    'Each file whose path from the folder matches the glob takes the section type.',
    'rule/path/pattern',
    'rule/path/sectionType',
  ),
  'rule-front-matter': classifyRule(
    'By front matter',
    'Each file whose front matter holds the field, with the value where the rule gives one, takes the section type.',
    'rule/front-matter/field',
    'rule/front-matter/value',
    'rule/front-matter/sectionType',
  ),
  'new-file-as': {
    name: 'How a file comes in',
    place: 'source-step',
    group: 'Classify',
    values: { kind: 'choice', choices: newFileAsSchema.options },
    default: newFileAsSchema.enum.items,
    changes:
      'What a new file makes. With items, each section is an item under the item of the file. With one-item, the whole file is one item.',
    sources: [SOURCE],
    state: taken('source/newFileAs'),
  },
  'fitting-style': styleBack(
    'Text in the one style that fits',
    'fittingStyle',
    'Text that one style fits and no style makes, such as a list item, comes back in that style. Off, it comes back in no style.',
  ),
  'original-style': styleBack(
    'Map to style of original',
    'originalStyle',
    'Text that edits or replaces a paragraph in a style that fits it keeps that style when it comes back.',
  ),
  'new-title-case': headingBack(
    'Case of a new title',
    'newTitleCase',
    titleCaseRuleSchema.options,
    'The case of the title of a new heading, where the layout writes titles in capitals or small letters. NEW PART comes back as NEW PART with as-written, New Part with title-case and New part with sentence-case.',
  ),
  'new-heading-place': headingBack(
    'Place of a new heading',
    'newHeadingPlace',
    headingPlaceRuleSchema.options,
    'Where a new heading goes, where the compile writes it the same from more than one place. It goes in the item that it follows with inside, right after that item with beside, and after the outermost item above it with top.',
  ),
  ...movedFiles,
  'new-file': ingestRule(
    'A new file',
    'Is it in the project already?',
    'newFile',
    'Each section of a file whose path no item keeps becomes an item.',
  ),
  'changed-file': ingestRule(
    'A changed file',
    'Is it in the project already?',
    'changedFile',
    'A file that the project compiles, and that changed, changes the items it came from.',
  ),
  'deleted-file': ingestRule(
    'A file the folder lacks',
    'Is it in the project already?',
    'deletedFile',
    'The items of a file that the folder does not hold stay as they are, and the result names them.',
  ),
  'changed-title': ingestRule(
    'A changed title',
    'Put it in the project',
    'changedTitle',
    'An item whose title differs from the heading of its file takes the heading, and the result names the title before and after.',
  ),
  snapshot: ingestRule(
    'Snapshot',
    'Put it in the project',
    'snapshot',
    'The ingest takes a snapshot of each text that it writes over.',
  ),
  'lost-change': ingestRule(
    'A change that can not go back',
    'Changes that can not go back',
    'lostChange',
    'A change to a file that maps back to no item stays out, and the result names it.',
  ),
  reading: placeAnswer('reading', {
    name: 'Readings',
    group: 'Split into sections',
    what: 'The ID of each place that reads in two ways, with item, text, list or style.',
    default: 'The command asks where the readings of a place conflict.',
    changes:
      'A place that can start an item or be text of the one before it, or be a list or text in a style, reads as the option says.',
    noField: 'An answer holds for one version of one file, so it is no setting of the ingest.',
  }),
  side: placeAnswer('side', {
    name: 'Sides',
    group: 'Classify',
    what: 'The ID of each place that both sides changed, or all, with project, file or both.',
    default: 'The command asks where the project and a file both changed the same text.',
    changes:
      "Such a place takes the project's text, the file's, or the project's with the file's after it.",
    noField: 'An answer holds for one version of both texts, so it is no setting of the ingest.',
  }),
  'dry-run': outputSwitch(
    'Dry run',
    'dry-run',
    'The ingest writes nothing, and prints the classification and the files it would write.',
    'It runs the ingest without a save, and the project stays as it is.',
  ),
  'no-input': outputSwitch(
    'No questions',
    'no-input',
    'The command asks nothing. A file that can be a file that moved, with other text or with the same bytes as another, stays out, and the command names it. So does a file with a place whose two readings conflict.',
    'It says whether one run of the command can ask, and a person answers the question itself.',
  ),
  json: outputSwitch('JSON', 'json', 'The command prints its result as JSON.', OUTPUT),
  quiet: outputSwitch('Quiet', 'quiet', 'The command prints no paths of files.', OUTPUT),
  'remove-leftovers': outputSwitch(
    'Remove leftovers',
    'remove-leftovers',
    'The command removes each file that a write cut short left beside the project, and then saves.',
    'It clears what an earlier save cut short, and changes nothing that the ingest takes in.',
  ),
  'refuse-outside-files': outputSwitch(
    'Refuse files from outside the project',
    'refuse-outside-files',
    'The command stops on a new picture outside the project that a file names, and on a file of the project that is a link out of it.',
    'It says what one run of the command may read, such as in a CI job.',
  ),
} as const satisfies IngestOptionEntries;

/**
 * The texts that settings hold and a compile writes in its files, and the new text that a change to a
 * compiled file gives one: a layout's own text, the With column of a replacement, a separator, the
 * Document suffix, and a value of the metadata. A change to a row of the project's own metadata comes
 * back as that row, so it is none of them.
 */
import { alignWords } from '../compare/align.ts';
import { placeholdersIn } from '../markdown/filled-text.ts';
import { isOutside } from '../project/files.ts';
import type { ScrivenerModel } from '../project/model.ts';
import type { ReplacementList } from '../steps/runs-back.ts';
import { readCompileChoices } from './compile-choices.ts';
import type { CompileChoices } from './compile-choices.ts';
import type { BlockPlace } from './compiled-changes.ts';
import { readFormatFile } from './compile-format.ts';
import { readFormatDesign } from './format-design.ts';
import type { FormatDesign, LayoutDesign } from './format-design.ts';
import { LISTS } from './reason-text.ts';
import type { Replacement } from './replacements.ts';
import type { SeparatorsDesign } from './separators-design.ts';

/** What the app calls each separator that can be a text of its own. */
const [BEFORE, BETWEEN, AFTER] = [
  'Separator before sections',
  'Separator between sections',
  'Override separator after',
] as const;

/** A text of a section layout, by its key in the layout's design. */
export type LayoutTextKey = Extract<
  keyof LayoutDesign,
  | 'titlePrefix'
  | 'titleSuffix'
  | 'prefix'
  | 'suffix'
  | 'separatorBeforeText'
  | 'separatorBetweenText'
  | 'separatorAfterText'
>;

/** The text of a separator of the format, by its key in the separators' design. */
export type SeparatorTextKey = Extract<
  keyof SeparatorsDesign,
  'beforeText' | 'betweenText' | 'afterText'
>;

/** The separators that a format has for folders or for documents, by their key in its design. */
export type SeparatorsKey = Extract<keyof FormatDesign, 'folderSeparators' | 'textSeparators'>;

/** A field of the Metadata tab that placeholders read, by its key in the compile choices. */
export type MetadataFieldKey = Extract<
  keyof CompileChoices,
  'projectTitle' | 'abbreviatedTitle' | 'author' | 'forename' | 'surname'
>;

/** The texts that a layout writes, each with what the app calls it. */
const LAYOUT_TEXTS = [
  ['titlePrefix', 'Title Prefix'],
  ['titleSuffix', 'Title Suffix'],
  ['prefix', 'Prefix'],
  ['suffix', 'Suffix'],
  ['separatorBeforeText', BEFORE],
  ['separatorBetweenText', BETWEEN],
  ['separatorAfterText', AFTER],
] as const satisfies [LayoutTextKey, string][];

/** The texts of the format's separators. */
const SEPARATOR_TEXTS = [
  ['beforeText', BEFORE],
  ['betweenText', BETWEEN],
  ['afterText', AFTER],
] as const satisfies [SeparatorTextKey, string][];

/** The kinds of item that the format has separators for. */
const SEPARATED = [
  ['folderSeparators', 'folders'],
  ['textSeparators', 'documents'],
] as const satisfies [SeparatorsKey, string][];

/** The fields of the Metadata tab that placeholders read. */
const FIELDS = [
  ['projectTitle', 'Title'],
  ['abbreviatedTitle', 'Abbreviated title'],
  ['author', 'Authors'],
  ['forename', 'Forename'],
  ['surname', 'Surname'],
] as const satisfies [MetadataFieldKey, string][];

/** Where a setting of the format or of the metadata that holds a text is. */
export type HeldTextPlace =
  | {
      /** A section layout of the format. */
      in: 'layout';
      /** The name of the layout. */
      layout: string;
      /** Which text of the layout it is. */
      key: LayoutTextKey;
    }
  | {
      /** The separators that the format gives the items with no separators of their own. */
      in: 'separators';
      /** Whether they are those of folders or of documents. */
      of: SeparatorsKey;
      /** Which separator it is. */
      key: SeparatorTextKey;
    }
  | {
      /** The Document suffix of the format. */
      in: 'suffix';
    }
  | {
      /** The format's own metadata. */
      in: 'metadata';
      /** The key of the row whose value it is. */
      key: string;
    }
  | {
      /** A field of the project's Metadata tab. */
      in: 'field';
      /** Which field it is. */
      key: MetadataFieldKey;
    };

/** Where a setting that holds a text is, also where a replacement holds it. */
type SettingTextPlace =
  | HeldTextPlace
  | {
      /** The With column of a replacement. */
      in: 'row';
      /** The list that holds the replacement. */
      list: ReplacementList;
      /** The replacement, as the list has it. */
      row: Replacement;
    };

/** A text that a setting holds. */
export interface SettingText {
  at: SettingTextPlace;
  text: string;
  /** What the app calls the setting, and where it is. */
  name: string;
}

/** The text of each replacement row that a compile writes as it stands. */
const rowTexts = (rows: readonly Replacement[], list: ReplacementList): SettingText[] =>
  rows.flatMap((row, at) =>
    row.ignore || (row.regex && /[$\\]/.test(row.with))
      ? []
      : [
          {
            at: { in: 'row', list, row },
            text: row.with,
            name: `the With column of replacement ${at + 1} of ${LISTS[list]}`,
          },
        ],
  );

/** The texts that a format holds, of the layouts that the project's section types take. */
function formatTexts(design: FormatDesign, layouts: ReadonlySet<string>): SettingText[] {
  return [
    ...design.layouts
      .filter(({ id }) => layouts.has(id))
      .flatMap((layout) =>
        LAYOUT_TEXTS.map(([key, called]): SettingText => ({
          at: { in: 'layout', layout: layout.name, key },
          text: layout[key],
          name: `the ${called} of the layout "${layout.name}"`,
        })),
      ),
    ...SEPARATED.flatMap(([of, kind]) =>
      SEPARATOR_TEXTS.map(([key, called]): SettingText => ({
        at: { in: 'separators', of, key },
        text: design[of][key],
        name: `the ${called} of the ${kind} in the format`,
      })),
    ),
    {
      at: { in: 'suffix' },
      text: design.documentSuffix,
      name: 'the Document suffix in the format',
    },
    ...design.metadata.map(({ key, value }): SettingText => ({
      at: { in: 'metadata', key },
      text: value,
      name: `the value of "${key}" in the format's Metadata pane`,
    })),
    ...rowTexts(design.replacements, 'format'),
  ];
}

/**
 * The texts that a project's compile settings hold, and those of its format, where the format is a
 * file of the project. A shared format is another project's too, so only the person changes it.
 */
export async function settingTexts({
  project,
  format,
  assignment,
}: ScrivenerModel): Promise<SettingText[]> {
  const choices = readCompileChoices(project);
  const own = isOutside(project.dir, format.file)
    ? []
    : formatTexts(
        readFormatDesign(await readFormatFile(format.file, project.files.promises)),
        new Set([...assignment.layouts].map(([, id]) => id)),
      );
  return [
    ...own,
    ...FIELDS.map(([key, called]): SettingText => ({
      at: { in: 'field', key },
      text: choices[key],
      name: `the ${called} on the Metadata tab`,
    })),
    ...rowTexts(choices.replacements, 'project'),
  ].filter(({ text }) => text.trim() !== '');
}

/** The words of a text between its placeholders, each without the spaces around it. */
function wordsIn(text: string): BlockPlace[] {
  const ends = [...placeholdersIn(text), { start: text.length, end: text.length }];
  return ends.flatMap(({ start }, at) => {
    const from = ends[at - 1]?.end ?? 0;
    const piece = text.slice(from, start);
    const lead = piece.length - piece.trimStart().length;
    return piece.trim() === ''
      ? []
      : [{ start: from + lead, end: from + lead + piece.trim().length }];
  });
}

/** Each place of `words` in a text that shares some of a place of it, or stands right beside it. */
function placesBeside(text: string, words: string, { start, end }: BlockPlace): BlockPlace[] {
  const places: BlockPlace[] = [];
  let at = text.indexOf(words, Math.max(start - words.length, 0));
  while (at !== -1 && at <= end) {
    places.push({ start: at, end: at + words.length });
    at = text.indexOf(words, at + 1);
  }
  return places;
}

/** A change to a compiled file: the place that it had, and the text there now. */
export interface TextChange {
  compiled: string;
  was: BlockPlace;
  now: string;
}

/** A part of a compiled file that changed, with the words there now. */
interface Hunk extends BlockPlace {
  words: string;
}

/** Whether a change takes out all of some words, and past them only the spaces beside them. */
function takesOut(compiled: string, hunk: Hunk, { start, end }: BlockPlace): boolean {
  const beside = compiled.slice(hunk.start, start) + compiled.slice(end, hunk.end);
  return hunk.words === '' && hunk.start <= start && end <= hunk.end && beside.trim() === '';
}

/**
 * The new texts that a change can give a setting. The change must be in the words between the
 * setting's placeholders, so a new text never holds what a placeholder or a replacement wrote.
 * Changes beside those words are no part of it, but for the spaces that go with all of the words.
 *
 * @param held - The text that the setting holds.
 * @param change - The change to a file that the setting's text is in.
 */
export function newTexts(held: string, { compiled, was, now }: TextChange): string[] {
  const hunks = alignWords(compiled.slice(was.start, was.end), now).map((hunk): Hunk => ({
    start: was.start + hunk.start,
    end: was.start + hunk.end,
    words: now.slice(hunk.nowStart, hunk.nowEnd),
  }));
  const found = wordsIn(held).flatMap((piece) =>
    placesBeside(compiled, held.slice(piece.start, piece.end), was).flatMap((place) => {
      if (hunks.some((hunk) => takesOut(compiled, hunk, place))) {
        return [held.slice(0, piece.start) + held.slice(piece.end)];
      }
      const own = hunks.filter(({ start, end }) => place.start <= start && end <= place.end);
      const parts = hunks.some(
        (hunk) => !own.includes(hunk) && hunk.start < place.end && place.start < hunk.end,
      );
      if (own.length === 0 || parts) {
        return [];
      }
      const by = piece.start - place.start;
      return [
        own.reduceRight(
          (text, { start, end, words }) =>
            `${text.slice(0, start + by)}${words}${text.slice(end + by)}`,
          held,
        ),
      ];
    }),
  );
  return [...new Set(found.map((text) => (text.trim() === '' ? '' : text)))];
}

/** A text in a sentence, with a sign for each line end. */
const shown = (text: string) => `"${text.replaceAll('\n', '↵')}"`;

/** What a new text of a setting does, as a sentence. */
export const newTextWords = ({ name, text }: SettingText, now: string): string =>
  now === ''
    ? `Clear ${name}, which is ${shown(text)}.`
    : `Change ${name} from ${shown(text)} to ${shown(now)}.`;

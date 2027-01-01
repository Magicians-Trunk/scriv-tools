/**
 * The placeholders whose value an item gives: its title, number, position, label and status, its
 * dates, its count of subdocuments and its custom fields.
 */
import type { BinderItem } from '../binder/binder-item.ts';
import { writtenCount } from './counts.ts';
import { dateLanguage } from './date-language.ts';
import type { CompileInput } from '../project/model.ts';
import { ancestorsOf, labelName, NO_LABEL, NO_STATUS, statusName } from '../project/project.ts';
import {
  checkboxValue,
  CHOOSE_DATE_FORMAT,
  customDate,
  isChecked,
  listValueName,
} from '../project/custom-field-values.ts';
import { KEYWORD_SEPARATOR, keywordTitles } from '../project/keyword-titles.ts';
import { readSnapshots } from '../project/snapshots.ts';
import { markupText } from '../rtf/markup.ts';
import { LINE_BREAK } from '../rtf/rich-text.ts';
import { formatDate } from '../xml/date-patterns.ts';
import type { IncludedText } from '../rtf/bound-marks.ts';
import type { Moment } from '../xml/date-fields.ts';
import { stampMoment, styledDate, TODAY_STYLES } from '../xml/dates.ts';
import { isDocumented } from './documented-placeholders.ts';
import type { CompileGroup } from './compile-group.ts';
import { compiledSynopsis, compiledTitle } from './compiled-synopsis.ts';
import type { CompileContext } from './compile-context.ts';
import { unsupported } from './placeholder-value.ts';
import type { Value } from './placeholder-value.ts';
import type { SettingId } from './register/setting-id.ts';
import { stopOnSetting } from './register/setting-stop.ts';
import { NO_WAY_PAST } from '../project/unsupported.ts';

/** Where an item's parent's parent is in its ancestors, which end with its parent. */
const GRANDPARENT = -2;

/** The hierarchical numbering placeholders. */
export const NUMBERING = /^(hn|ahn|AHN|aon|hn_0|hn_level\d+)$/;

/** The title of an item's ancestor, by its level, with its spaces or without them. */
const LEVEL_TITLE = /^level(\d+)_title(_no_spaces)?$/;

/** A date or time of an item in the binder: its size, which of the two dates, and which part. */
const BINDER_DATE = /^(short|medium|long|full)?(Created|Modified)(Date|Time)$/i;

/** The placeholders that take their value from an item, or from the folder that it is in. */
const OF_ITEM = new Set([
  'title',
  'title_no_spaces',
  'parenttitle',
  'parenttitle_no_spaces',
  'label',
  'status',
  'synopsis',
  'keywords',
  'custom',
  'docTarget',
  'revision',
]);

/** Tells a compile's `onShared` of a placeholder that can take its value from more than its item. */
export function tellShared(
  compile: CompileContext | undefined,
  name: string,
  placeholder: string,
): void {
  if (!OF_ITEM.has(name)) {
    compile?.onShared?.(placeholder);
  }
}

/** Scrivener's link-target number. */
export const LINK_ID = 'linkID';

/**
 * Which pass evaluates. The first comes before the replacements, and the last after them. The
 * one between them goes over a last paragraph.
 */
export type Pass = 'early' | 'between' | 'final';

/** The correction for a placeholder that only a whole compile evaluates. */
export const WHOLE_COMPILE = 'Compile the whole project, with `scriv-tools project compile`';

/**
 * A documented placeholder the library does not evaluate is unsupported. Others have none.
 *
 * @param name - The placeholder's name, as the text writes it.
 * @returns The stop, or nothing.
 */
export const notImplemented = (name: string): Value =>
  isDocumented(name) ? unsupported(`placeholder <$${name}>`, NO_WAY_PAST) : undefined;

/** What `<$hn>` writes in a link to a document that has no number. */
const NO_NUMBER = '??';

/**
 * The setting that a numbering placeholder stops on where the compile has no number for its item:
 * `<$aon>` at a level it does not number, and `<$hn_levelN>` past the first level. None for any other.
 */
function unnumberedSetting(name: string): SettingId | undefined {
  if (name === 'aon') {
    return 'placeholders-numbers/aon';
  }
  return name.startsWith('hn_level') ? 'placeholders-numbers/hn-level' : undefined;
}

/**
 * The items above an item and the item itself, from the top of the compile group, which is level 0.
 * A collection is a flat list, so each of its items is at level 1.
 */
function groupBranch(
  ancestors: BinderItem[],
  item: BinderItem,
  group: CompileGroup | undefined,
): BinderItem[] {
  if (group?.kind === 'collection') {
    return [...ancestors.slice(-1), item];
  }
  const branch = [...ancestors, item];
  // The front and back matter are in no container, so they count from the top of the binder.
  const top = group?.kind === 'container' ? branch.findIndex(({ id }) => id === group.id) : 0;
  return branch.slice(Math.max(top, 0));
}

/** The position of an item in the compile, for `<$linkID>`. */
function linkId({ positions }: CompileContext, item: BinderItem): Value {
  const position = positions.get(item.id);
  return position === undefined
    ? unsupported(
        `<$${LINK_ID}> of a document that the compile leaves out`,
        'Link the placeholder to a document that compiles',
        'placeholders-items/linkid',
      )
    : String(position);
}

/** The hierarchical number of an item, or its `<$linkID>`, which only a whole compile knows. */
function numberValue(
  compile: CompileContext | undefined,
  name: string,
  item: BinderItem,
  include: IncludedText | undefined,
): Value {
  if (!compile) {
    return unsupported(`<$${name}> outside a whole compile`, WHOLE_COMPILE);
  }
  if (name === LINK_ID) {
    return linkId(compile, item);
  }
  const setting = unnumberedSetting(name);
  const unnumbered = setting
    ? unsupported(
        `<$${name}> of a document that has no number`,
        `Put <$${name}> in the document itself, such as in its title, so that it has a number`,
        setting,
      )
    : NO_NUMBER;
  const own = include && compile.numbers.get(include);
  return own ?? compile.numbers.get(item.id) ?? unnumbered;
}

/**
 * The value of a placeholder that the item it describes gives, or that a whole compile numbers. It
 * reads a document only for a synopsis, and for the title of an item that the binder gives none. A text
 * that an `include` brings in has a hierarchical number of its own.
 *
 * @throws Error When the read of a document fails, which names its file.
 */
export async function itemValue(
  input: CompileInput,
  compile: CompileContext | undefined,
  name: string,
  argument: string,
  pass: Pass,
  item: BinderItem,
  include?: IncludedText,
): Promise<Value> {
  const binderDate = BINDER_DATE.exec(name);
  if (binderDate) {
    return binderDateValue(binderDate, argument, item, dateLanguage(input));
  }
  if (NUMBERING.test(name) || name === LINK_ID) {
    return numberValue(compile, name, item, include);
  }
  const ancestors = ancestorsOf(input.index, item);
  const parent = ancestors.at(-1);
  const level = LEVEL_TITLE.exec(name);
  const aboveTop = unsupported(`<$${name}> above the top of the binder`, NO_WAY_PAST);
  const title = async (entry: BinderItem | undefined, spaces = true) => {
    if (!entry) {
      return aboveTop;
    }
    const written = await compiledTitle(input, entry);
    return spaces ? written : written.replaceAll(' ', '');
  };
  const position = (entry: BinderItem | undefined, above: BinderItem | undefined) =>
    entry && above ? String(above.children.indexOf(entry) + 1) : aboveTop;
  if (level) {
    const branch = groupBranch(ancestors, item, compile?.group);
    // A level below the item's own gives the item itself.
    return await title(branch[Number(level[1])] ?? item, !level[2]);
  }
  switch (name) {
    case 'title':
      return await title(item);
    case 'parenttitle':
      return await title(parent);
    case 'title_no_spaces':
      return await title(item, false);
    case 'parenttitle_no_spaces':
      return await title(parent, false);
    case 'position':
      return position(item, parent);
    case 'parentposition':
      return position(parent, ancestors.at(GRANDPARENT));
    case 'label':
      return labelName(input.project, item) ?? NO_LABEL;
    case 'status':
      return statusName(input.project, item) ?? NO_STATUS;
    case 'synopsis':
      return await compiledSynopsis(input, item);
    case 'subDocCount':
      return String(item.children.length);
    case 'descendantCount':
      return String(countDescendants(item));
    case 'keywords':
      return keywordTitles(input.project, item).join(KEYWORD_SEPARATOR);
    case 'linecount':
      return String(await lineCount(input, item));
    // With no writing target of its own, a document has 0.
    case 'docTarget':
      return writtenCount(item.textSettings?.target?.count ?? 0, dateLanguage(input));
    case 'revision':
      return await revisionOf(input, item);
    case 'custom':
      return custom(input, item, argument, pass);
    default:
      return notImplemented(name);
  }
}

/**
 * A date in a Unicode date pattern. A field of the pattern that the compile does not write stops
 * it, on the setting of the placeholder's pattern.
 *
 * @param date - The date.
 * @param pattern - The pattern.
 * @param language - The language and region to write it in.
 * @param setting - The setting of the placeholder's pattern.
 * @returns The date as the pattern writes it.
 */
export function patternDate(
  date: Moment,
  pattern: string,
  language: string,
  setting: SettingId,
): string {
  try {
    return formatDate(date, pattern, language);
  } catch (error) {
    throw stopOnSetting(setting, error);
  }
}

/** `<$createdDate>`, `<$longModifiedDate>`, `<$createdTime>` and the like, or with a pattern. */
function binderDateValue(
  [, size = 'short', which = '', kind = '']: RegExpExecArray,
  pattern: string,
  item: BinderItem,
  language: string,
): string {
  const isCreated = which.toLowerCase() === 'created';
  const moment = stampMoment(isCreated ? item.created : item.modified);
  if (pattern) {
    const setting = isCreated ? 'created-date-pattern' : 'modified-date-pattern';
    return patternDate(moment, pattern, language, `placeholders-items/${setting}`);
  }
  // `<$longModifiedDate>` has the style of `<$longdate>`.
  const style = TODAY_STYLES.get(`${size}${kind}`.toLowerCase())!;
  return styledDate(moment, style, language);
}

/**
 * A custom field's value. Scrivener finds the field by its title as typed, never its ID. A
 * field it does not find is empty. Before the replacements it finds only a field whose ID is
 * its title in lower case, as Scrivener names fields itself.
 */
function custom(input: CompileInput, item: BinderItem, name: string, pass: Pass): Value {
  // With no field named, Scrivener 3.5.2 leaves the placeholder as written.
  if (name === '') {
    return undefined;
  }
  const field = input.project.customFields.find((candidate) => candidate.title === name);
  if (pass === 'early' && field?.id !== name.toLowerCase()) {
    return undefined;
  }
  if (!field) {
    return pass === 'between' ? undefined : '';
  }
  const value = item.metadata?.custom[field.id];
  if (field.type === 'List') {
    return listValueName(field, value);
  }
  if (field.type === 'Checkbox') {
    return checkboxValue(isChecked(field, value));
  }
  if (field.type === 'Date' && value) {
    return (
      customDate(field, value, dateLanguage(input)) ??
      unsupported(
        `<$custom> for the Date field "${name}", whose date or format it cannot write`,
        CHOOSE_DATE_FORMAT,
        'placeholders-items/custom-date',
      )
    );
  }
  return value ?? '';
}

/**
 * How many lines a document's text has, an empty one too. An empty last line is not counted, and
 * neither is one that holds `<$toc>` alone, which Scrivener takes out first.
 */
async function lineCount({ documents }: CompileInput, { id }: BinderItem): Promise<number> {
  const { paragraphs } = await documents.promises.text(id);
  const lines = paragraphs.flatMap(({ content }) => markupText(content).split(LINE_BREAK));
  const last = lines.length - 1;
  return lines.filter((line, index) => index < last || !EMPTY_LAST_LINE.test(line)).length;
}

/** The last line of a text where it counts for none. */
const EMPTY_LAST_LINE = /^(?:<\$toc>)?$/i;

/** The revision number of a document: one more than its snapshots, as Scrivener's Help says. */
async function revisionOf({ project }: CompileInput, { id }: BinderItem): Promise<string> {
  const snapshots = await readSnapshots(project.dir, id, project.files.promises);
  return String(snapshots.length + 1);
}

function countDescendants(item: BinderItem): number {
  return item.children.reduce((total, child) => total + 1 + countDescendants(child), 0);
}

/**
 * The fixes that give one setting the one value that keeps a change: an option or a row turned off, a
 * setting of a layout or a style of the format, the TargetFile of a file's items, or a text that a
 * setting holds, as the file has it now.
 */
import * as path from 'pathe';
import { setCustomField } from '../binder/binder-edit.ts';
import { indexBinder } from '../project/project.ts';
import type { Project } from '../project/project.ts';
import { isOutside, textBytes } from '../project/files.ts';
import type { ReplacementList } from '../steps/runs-back.ts';
import { ownersOf } from './asked-now.ts';
import type { ChangeSet, UncompiledChange } from './change-set.ts';
import { readCompileChoices, setCompileChoices } from './compile-choices.ts';
import { readFormatFile, writeFormat } from './compile-format.ts';
import { NORMAL_CASE, readFormatDesign } from './format-design.ts';
import type { FormatDesign, LayoutDesign } from './format-design.ts';
import { setFormatDesign } from './format-edit.ts';
import type { FileMove } from '../git/file-likeness.ts';
import { targetFix, targetFixes } from './target-fixes.ts';
import type { NoMapBack } from './no-map-back.ts';
import { LISTS, OPTION_NAMES } from './reason-text.ts';
import { layoutOf } from './recompile.ts';
import type { Replacement } from './replacements.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { targetFileField } from './target-file.ts';
import { newTexts, newTextWords, settingTexts } from './setting-texts.ts';
import type { HeldTextPlace, SettingText } from './setting-texts.ts';
import { holdingBinder } from '../project/held-index.ts';
import { orRefuse } from '../markdown/import-check.ts';
import type { FixedSetting } from './fixed-setting.ts';

/** A fix of one setting, for a reason that names it. */
export interface SettingFix {
  /** The compiled file whose changes it is for, by its path now. */
  file: string;
  /** Why the changes stay out without it. */
  reason: NoMapBack;
  /** The changes that give the reason. None for a file that moved or went. */
  changes: UncompiledChange[];
  /** The setting, with the value that brings the changes in. */
  change: FixedSetting;
  /** What it does, as a sentence, in the words of the app. */
  words: string;
}

type Offer = Pick<SettingFix, 'change' | 'words'>;

/** A setting of the format's layout, by the name of the layout. */
const ofLayout = (name: string, change: Partial<LayoutDesign>, words: string): Offer => ({
  change: { of: 'layout', name, change },
  words: `${words} the layout "${name}".`,
});

/** The rows of a list, as the compile runs them. */
const rowsOf = ({ settings, format }: ScrivenerModel, list: ReplacementList) =>
  list === 'project' ? settings.replacements : format.replacements;

/** The fix of a replacement row, by its place in the list. */
function ofRow(
  model: ScrivenerModel,
  { list, row }: { list: ReplacementList; row: number },
  change: Partial<Replacement>,
  words: string,
): Offer {
  return {
    change: { of: 'row', list, row: rowsOf(model, list)[row]!, change },
    words: `${words} replacement ${row + 1} of ${LISTS[list]}.`,
  };
}

/**
 * The fix of one setting that a reason names, or none for a reason that names none.
 *
 * @param model - The project at the last commit, in its order.
 * @param reason - Why the change stays out.
 * @param layout - The name of the layout of the change's item, where it has one.
 */
function offerFor(
  model: ScrivenerModel,
  reason: NoMapBack,
  layout: string | undefined,
): Offer | undefined {
  switch (reason.reason) {
    case 'left-out':
      return {
        change: { of: 'choices', change: { [reason.option]: false } },
        words: `Turn off ${OPTION_NAMES[reason.option]} on the Options tab.`,
      };
    case 'removes-text':
    case 'row-finds':
      return ofRow(model, reason, { ignore: true }, 'Turn off');
    case 'any-case':
      return ofRow(model, reason, { caseSensitive: true }, 'Turn on Case-Sensitive for');
    case 'smart-punctuation':
      return {
        change: { of: 'format', change: { removeSmartPunctuation: false } },
        words:
          'Turn off Convert "Smart" punctuation to "dumb" punctuation in the format\'s Transformations pane.',
      };
    case 'subtitles':
      return {
        change: { of: 'format', change: { includeSubtitles: false } },
        words: 'Turn off Insert subtitles between text elements in the format.',
      };
    case 'style-left-out':
      return {
        change: { of: 'style', name: reason.style },
        words: `Turn off Delete text of this style for the style "${reason.style}".`,
      };
    case 'titles-off':
      return ofLayout(reason.layout, { titles: true }, 'Turn on Title for');
    case 'title-gone':
      // A title that the compile wrote is in a layout.
      return ofLayout(layout!, { titles: false }, 'Turn off Title for');
    case 'title-case':
      return ofLayout(reason.layout, { titleCase: NORMAL_CASE }, 'Set Title Case to Normal for');
    case 'uppercased-words':
      return ofLayout(
        reason.layout,
        { uppercasedWords: 0 },
        'Set Number of opening words to make uppercase to 0 for',
      );
    case 'blank-line-separator':
      return ofLayout(reason.layout, { blankLine: '' }, 'Clear the Blank line separator of');
    case 'text-style':
      return ofLayout(
        reason.layout,
        { overrideFormatting: false },
        'Turn off Override text and notes formatting for',
      );
    default:
      return undefined;
  }
}

/** The fixes of a change's reasons. */
function offersOf(
  model: ScrivenerModel,
  file: string,
  change: UncompiledChange,
  layout: string | undefined,
): SettingFix[] {
  return (change.noMapBack ?? []).flatMap((reason) => {
    const offer = offerFor(model, reason, layout);
    return offer === undefined ? [] : [{ file, reason, changes: [change], ...offer }];
  });
}

/** The setting of a new text, by the place of the setting that holds it. */
function textSetting({ at, text }: SettingText, now: string): FixedSetting {
  return at.in === 'row'
    ? { of: 'row', list: at.list, row: at.row, change: { with: now } }
    : { of: 'text', at, was: text, now };
}

/** The fixes that give a setting a new text, as the changes of a file have it. */
async function textFixes({ files, now }: ChangeSet, model: ScrivenerModel): Promise<SettingFix[]> {
  const waiting = files.flatMap(({ file, changes }) =>
    changes.flatMap((change) => {
      const { was, noMapBack: [reason] = [] } = change;
      return was === undefined || reason === undefined ? [] : [{ file, change, was, reason }];
    }),
  );
  if (waiting.length === 0) {
    return [];
  }
  const held = await settingTexts(model);
  return waiting.flatMap(({ file, change, was, reason }) => {
    const said = change.now;
    const text = said === undefined ? '' : now.texts.get(file)!.slice(said.start, said.end);
    const compiled = now.compiled.get(file)!;
    return held.flatMap((setting) =>
      newTexts(setting.text, { compiled, was, now: text }).map((given): SettingFix => ({
        file,
        reason,
        changes: [change],
        change: textSetting(setting, given),
        words: newTextWords(setting, given),
      })),
    );
  });
}

/**
 * The fixes of one setting that the changes of a change set can take, each once for its file: those
 * that the reasons name, and then those that need a new text.
 *
 * @param set - The change set, as `uncompile` gives it.
 * @param model - The project at the last commit, in its order.
 * @param output - The path that the compile writes to.
 * @param pairs - Which new file each file that went can be, where more than one came.
 */
export async function settingFixes(
  set: ChangeSet,
  model: ScrivenerModel,
  output: string,
  pairs: readonly FileMove[] = [],
): Promise<SettingFix[]> {
  const { byId } = indexBinder(model.project.binder);
  // A title that names its file changes the file's path, where the TargetFile is a folder.
  const pathFixes = (file: string, change: UncompiledChange) =>
    (change.noMapBack ?? [])
      .filter(({ reason }) => reason === 'folder-target')
      .map((reason) => ({
        ...targetFix(file, reason, ownersOf([change]), path.relative(output, file)),
        changes: [change],
      }));
  const layoutNamed = ({ part }: UncompiledChange) => {
    const item = 'item' in part && part.item !== undefined ? byId.get(part.item) : undefined;
    return item && layoutOf(model, item)?.name;
  };
  const named = holdingBinder(model.project.binder, () =>
    set.files.flatMap(({ file, changes }) =>
      changes.flatMap((change) => [
        ...offersOf(model, file, change, layoutNamed(change)),
        ...pathFixes(file, change),
      ]),
    ),
  );
  const fixes = [...named, ...targetFixes(set, output, pairs), ...(await textFixes(set, model))];
  const alike = Map.groupBy(fixes, ({ file, change }) => JSON.stringify([file, change]));
  return [...alike.values()].map((same) => ({
    ...same[0]!,
    changes: [...new Set(same.flatMap(({ changes }) => changes))],
  }));
}

/** The only one of a list that is the one wanted, or none where none or more than one is. */
function onlyOne<Entry>(all: readonly Entry[], isWanted: (entry: Entry) => boolean) {
  const [found, ...more] = all.filter(isWanted);
  return more.length === 0 ? found : undefined;
}

/** A list with one of its entries changed. */
const withChanged = <Entry extends object>(
  list: readonly Entry[],
  entry: Entry,
  change: Partial<Entry>,
) => list.map((each) => (each === entry ? { ...each, ...change } : each));

/** A list of rows with the row changed, or none where not exactly one row is the same. */
function rowsWith(
  rows: readonly Replacement[],
  row: Replacement,
  change: Partial<Replacement>,
): Replacement[] | undefined {
  const found =
    onlyOne(rows, (each) => isSameRow(each, row)) ??
    // The project now can have the change already.
    onlyOne(rows, (each) => isSameRow(each, { ...row, ...change }));
  return found && withChanged(rows, found, change);
}

/** Whether two rows find and write the same, in the same way. */
const isSameRow = (one: Replacement, other: Replacement) =>
  one.replace === other.replace &&
  one.with === other.with &&
  (['regex', 'caseSensitive', 'ignore', 'wholeWord'] as const).every(
    (key) => Boolean(one[key]) === Boolean(other[key]),
  );

/** A change that can go in a format. */
type FormatChange = Exclude<FixedSetting, { of: 'choices' | 'target-file' }>;

/** A new text of a setting. */
type NewText = Extract<FixedSetting, { of: 'text' }>;

/** Whether a setting holds the text that a change is to, or the new one already. */
const takes = ({ was, now }: NewText, held: string) => held === was || held === now;

/** What a new text gives a format's design, or none where the format holds another one there. */
function designWithText(design: FormatDesign, change: NewText): Partial<FormatDesign> | undefined {
  const { at, now } = change;
  switch (at.in) {
    case 'layout': {
      const layout = onlyOne(design.layouts, ({ name }) => name === at.layout);
      return layout && takes(change, layout[at.key])
        ? { layouts: withChanged(design.layouts, layout, { [at.key]: now }) }
        : undefined;
    }
    case 'separators':
      return takes(change, design[at.of][at.key])
        ? { [at.of]: { ...design[at.of], [at.key]: now } }
        : undefined;
    case 'metadata': {
      const row = onlyOne(design.metadata, ({ key }) => key === at.key);
      return row && takes(change, row.value)
        ? { metadata: withChanged(design.metadata, row, { value: now }) }
        : undefined;
    }
    default:
      return takes(change, design.documentSuffix) ? { documentSuffix: now } : undefined;
  }
}

/** Puts a new text in a field of the compile panel, where the field holds the old one. */
async function setInField(
  project: Project,
  key: Extract<HeldTextPlace, { in: 'field' }>['key'],
  change: NewText,
): Promise<boolean> {
  const isTaken = takes(change, readCompileChoices(project)[key]);
  if (isTaken) {
    await setCompileChoices(project, { [key]: change.now });
  }
  return isTaken;
}

/** What a change gives a format's design, or none where the format lacks what it names. */
function designWith(design: FormatDesign, change: FormatChange): Partial<FormatDesign> | undefined {
  switch (change.of) {
    case 'format':
      return change.change;
    case 'layout': {
      const layout = onlyOne(design.layouts, ({ name }) => name === change.name);
      return layout && { layouts: withChanged(design.layouts, layout, change.change) };
    }
    case 'style': {
      const style = onlyOne(design.styles, ({ name }) => name === change.name);
      return style && { styles: withChanged(design.styles, style, { deleteText: false }) };
    }
    case 'text':
      return designWithText(design, change);
    default: {
      const replacements = rowsWith(design.replacements, change.row, change.change);
      return replacements && { replacements };
    }
  }
}

/** Makes a change to the format of a project's own, in the project's files in memory. */
async function setInFormat(project: Project, file: string, change: FormatChange) {
  // A shared format is another project's too, so only the person changes it.
  if (isOutside(project.dir, file)) {
    return false;
  }
  const found = await readFormatFile(file, project.files.promises);
  const given = designWith(readFormatDesign(found), change);
  if (given === undefined) {
    return false;
  }
  const isSet = await orRefuse(
    async () => {
      await setFormatDesign(project, found, given);
      return true;
    },
    () => false,
  );
  if (isSet) {
    await project.files.writeAll([[file, textBytes(writeFormat(found))]]);
  }
  return isSet;
}

/**
 * Makes the change of one setting on a project in memory.
 *
 * @param project - The project, whose settings and files in memory change.
 * @param file - The file of the compile format that the compile goes by.
 * @param change - The change.
 * @returns Whether the project could take it. It can't where its format is shared, where not exactly
 *   one layout, style or row is the one of the change, or where the setting holds another text or one
 *   with looks that a new text would lose.
 */
export async function setSetting(
  project: Project,
  file: string,
  change: FixedSetting,
): Promise<boolean> {
  switch (change.of) {
    case 'choices':
      await setCompileChoices(project, change.change);
      return true;
    case 'target-file': {
      const { byId } = indexBinder(project.binder);
      const field = targetFileField(project)!;
      for (const item of change.items.flatMap((id) => byId.get(id) ?? [])) {
        setCustomField(project, item, field, change.value);
      }
      return true;
    }
    case 'row': {
      if (change.list === 'format') {
        return await setInFormat(project, file, change);
      }
      const { replacements: rows } = readCompileChoices(project);
      const replacements = rowsWith(rows, change.row, change.change);
      if (replacements !== undefined) {
        await setCompileChoices(project, { replacements });
      }
      return replacements !== undefined;
    }
    case 'text':
      return change.at.in === 'field'
        ? await setInField(project, change.at.key, change)
        : await setInFormat(project, file, change);
    default:
      return await setInFormat(project, file, change);
  }
}

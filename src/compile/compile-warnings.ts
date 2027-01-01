/** What a compile tells its caller: what it leaves as written, does not find, or goes on without. */
import { lookWarning } from './look-warnings.ts';
import type { DocumentReads } from '../document/document.ts';
import type { CompileInput } from '../project/model.ts';
import { adaptiveTitleAsync, findItem } from '../project/project.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import type { LeftAsWritten, MissingIn, RenderedCompile, UnlistedIn } from './compile-render.ts';
import { markdownHeadings } from './heading-anchors.ts';
import { CONTENTS_TITLE } from './table-of-contents.ts';
import type { CompileState } from './compile-steps.ts';
import type { CompileWarning } from './compile-contents.ts';
import type { CompileOptions } from './compile.ts';
import { unjoinedNotes } from './referenced-notes.ts';
import { runOnLeftOut } from './join-sections.ts';
import { separatorsLeftOut } from './separator-images.ts';
import type { SeparatedSections } from './separator-images.ts';
import { replacementsOf } from './text-steps.ts';
import { ofKind } from '../rtf/bound-marks.ts';
import { findsNothing, WILDCARD } from './replacements.ts';
import type { Replacement } from './replacements.ts';

/**
 * What gives the caller each warning of the write once, however many times a program writes the compile.
 *
 * @param options - What the compile takes, whose `onWarning` hears each one.
 */
export function eachOnce({ onWarning }: CompileOptions): (warning: CompileWarning) => void {
  const told = new Set<string>();
  return (warning) => {
    if (!told.has(warning.message)) {
      told.add(warning.message);
      onWarning?.(warning);
    }
  };
}

/**
 * Tells the caller of each `<$…>` left as written, once each per item.
 *
 * @param strays - Each `<$…>` left as written, and the item it is in.
 * @param documents - Where the items' documents come from, for their titles.
 * @param options - What the compile takes, whose `onLeftAsWritten` hears each one.
 */
export async function report(
  strays: LeftAsWritten[],
  documents: DocumentReads,
  options: CompileOptions,
): Promise<void> {
  const seen = new Set<string>();
  for (const { placeholder, item } of strays) {
    const key = `${placeholder}\u0000${item?.id ?? ''}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    options.onLeftAsWritten?.(placeholder, item && (await adaptiveTitleAsync(item, documents)));
  }
}

/**
 * Warns the caller of each image, and each text file that an include names, that the compile did
 * not find, once each per item.
 *
 * @param missing - The images and the text files, each with the item whose text names it.
 * @param documents - Where the items' documents come from, for their titles.
 * @param options - What the compile takes, whose `onWarning` hears each one.
 */
export async function warnOfMissing(
  missing: MissingIn[],
  documents: DocumentReads,
  { onWarning }: CompileOptions,
): Promise<void> {
  if (!onWarning) {
    return;
  }
  const seen = new Set<string>();
  for (const { path, file, item, text, layout } of missing) {
    const key = `${path}\u0000${item?.id ?? layout ?? ''}\u0000${text ? 'text' : 'image'}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    const holder = item ? `"${await adaptiveTitleAsync(item, documents)}"` : layout;
    const named = holder === undefined ? '' : `, named in ${holder}`;
    const found = { path, ...(file === undefined ? {} : { file }) };
    onWarning({
      ...(text
        ? {
            message: `The compile found no text file "${path}"${named}, so the include stays as written. Add the file, or correct its path.`,
            missingText: found,
          }
        : {
            message: `The compile found no image "${path}"${named}. Add the image, or correct its name or path.`,
            missingImage: found,
          }),
      ...(item ? { item: item.id } : {}),
    });
  }
}

/**
 * Warns the caller of each setting that the compile as a whole went on without, once each: in the
 * sections, the separators between them, the footnotes, the replacements and the contents.
 *
 * @param made - What the render made, with what it left out.
 * @param state - The state that the compile writes.
 * @param written - The metadata block, each section and the separators, as the compile writes them.
 * @param options - What the compile takes, whose `onWarning` hears each one.
 */
export async function warnOfLeftOut(
  made: RenderedCompile,
  state: CompileState,
  written: SeparatedSections & { metadata: BoundText },
  options: CompileOptions,
): Promise<void> {
  if (!options.onWarning) {
    return;
  }
  separatorsLeftOut(written, made.input.leftOut);
  runOnLeftOut(written.sections, written.format, made.input.leftOut);
  compileLeftOut(made, state, [written.metadata, ...written.sections.map(({ text }) => text)]);
  await warnOfLeftOutIn(made.input, made.outside, options);
}

/**
 * Warns the caller of each setting that the compile went on without, once each, and of each look that
 * it leaves out of a document.
 *
 * @param input - The model as the compile read it, with what it left out.
 * @param outside - The items outside the compile group, whose settings the output does not need.
 * @param options - What the compile takes, whose `onWarning` hears each one.
 */
export async function warnOfLeftOutIn(
  input: CompileInput,
  outside: ReadonlySet<string>,
  { onWarning }: CompileOptions,
): Promise<void> {
  if (!onWarning) {
    return;
  }
  const { leftOut, index, documents } = input;
  const titleOf = (id: string) => adaptiveTitleAsync(findItem(index, id), documents.promises);
  for (const warning of await leftOut.warnings(outside, titleOf)) {
    onWarning(warning);
  }
  for (const unwritten of leftOut.unwrittenLooks(outside)) {
    onWarning(lookWarning(unwritten, await titleOf(unwritten.document), input));
  }
  for (const item of leftOut.hyphenHeadings(outside)) {
    const title = await titleOf(item);
    onWarning({
      message: `Put an empty line above the hyphens in "${title}", or they make a heading of the text over them.`,
      item,
    });
  }
}

/**
 * The place in the list of each plain replacement whose wildcard ends Replace, or is in one field
 * alone.
 */
const wildcardRows = (rows: readonly Replacement[]): number[] =>
  rows.flatMap((row, at) =>
    !row.ignore && !row.regex && (findsNothing(row) || hasWrittenWildcard(row)) ? [at + 1] : [],
  );

/** Whether a replacement has the wildcard in With alone. */
const hasWrittenWildcard = ({ replace, with: written }: Replacement): boolean =>
  replace !== '' && !replace.includes(WILDCARD) && written.includes(WILDCARD);

/** The place in the list of each replacement that runs with text in With and an empty Replace. */
const emptyRows = (rows: readonly Replacement[]): number[] =>
  rows.flatMap(({ ignore, replace, with: written }, at) =>
    !ignore && replace === '' && written !== '' ? [at + 1] : [],
  );

/** Takes what the compile as a whole goes on without: its footnotes, replacements and contents. */
function compileLeftOut(
  { input, notes }: RenderedCompile,
  { textSteps, model, footnotes }: CompileState,
  written: readonly BoundText[],
): void {
  const { leftOut } = input;
  for (const item of footnotes ? unjoinedNotes(notes) : []) {
    leftOut.in(item).add('text-to-markdown/repeated-reference');
  }
  const rows = {
    'project-replacements': {
      wildcard: 'replacements/project-wildcard-alone',
      empty: 'replacements/project-replace-empty',
    },
    'format-replacements': {
      wildcard: 'replacements/format-wildcard-alone',
      empty: 'replacements/format-replace-empty',
    },
  } as const;
  for (const step of ['project-replacements', 'format-replacements'] as const) {
    const list = textSteps.includes(step) ? replacementsOf(step, model) : [];
    for (const row of wildcardRows(list)) {
      leftOut.add(rows[step].wildcard, `row ${row} of the list`);
    }
    for (const row of emptyRows(list)) {
      leftOut.add(rows[step].empty, `row ${row} of the list`);
    }
  }
  if (model.format.runsOldCommand) {
    leftOut.add('processing/old-command');
  }
  const { title } = model.settings.contents;
  const untitled = title !== '' && title !== CONTENTS_TITLE;
  if (untitled && written.some((held) => hasContents(held) && !showsTitle(held, title))) {
    leftOut.add('table-of-contents/title');
  }
}

/** Whether a heading of the text is the title. */
const showsTitle = ({ text }: BoundText, title: string): boolean =>
  markdownHeadings(text, false).some((heading) => heading.text === title);

/** Whether a text holds the place of a table of contents. */
const hasContents = ({ marks }: BoundText): boolean => marks.some(ofKind('contents'));

/**
 * Warns the caller of each style that an item uses and the project's list of styles does not have,
 * once each per item. The compile writes such text as text in no style.
 *
 * @param unlisted - The styles, each with the item that uses it.
 * @param documents - Where the items' documents come from, for their titles.
 * @param options - What the compile takes, whose `onWarning` hears each one.
 */
export async function warnOfUnlisted(
  unlisted: UnlistedIn[],
  documents: DocumentReads,
  { onWarning }: CompileOptions,
): Promise<void> {
  const byItem = Map.groupBy(unlisted, ({ item }) => item);
  for (const [item, uses] of onWarning ? byItem : []) {
    const title = await adaptiveTitleAsync(item, documents);
    for (const id of new Set(uses.map((use) => use.id))) {
      onWarning?.({
        message: `"${title}" uses a style that the project's list of styles does not have, so its text compiles in no style. The ID of the style is ${id}. Add the style to the project again, or put the text in another style.`,
        item: item.id,
      });
    }
  }
}

/**
 * Warns the caller of each style that a section prefix or suffix uses and the format does not have,
 * once each.
 *
 * @param made - What the render made, whose sections have the layouts that they take.
 * @param options - What the compile takes, whose `onWarning` hears each one.
 */
export function warnOfLayoutStyles(
  { entries, outside }: RenderedCompile,
  { onWarning }: CompileOptions,
): void {
  const written = entries.filter(({ item }) => !outside.has(item.id));
  const messages = written.flatMap(({ layout }) =>
    (layout?.ownUnlisted ?? []).map(
      ({ id, layout: holder }) =>
        `The style of a text in ${holder} is not in the format, so the text compiles in no style. The ID of the style is ${id}. Give the text another style.`,
    ),
  );
  for (const message of new Set(messages)) {
    onWarning?.({ message });
  }
}

/**
 * The compile that a step's state writes: the render of its sections, each piece of text through
 * the text steps that have run, the metadata block and the footnotes when their steps have run,
 * all ready for Write.
 */
import type { BinderItem } from '../binder/binder-item.ts';
import { metadataBlock } from '../project/metadata.ts';
import type { CompileInput } from '../project/model.ts';
import { projectName } from '../project/project.ts';
import type { Project } from '../project/project.ts';
import { BoundText } from '../rtf/bound-text.ts';
import { fenceWarnings } from './code-fences.ts';
import type { FencedDocument } from './code-fences.ts';
import { duplicateLabels } from './heading-labels.ts';
import {
  collect,
  missingIn,
  unlistedIn,
  plannedModel,
  renderedSections,
} from './compile-render.ts';
import type { RenderedCompile } from './compile-render.ts';
import type { UnlistedStyle } from '../document/unlisted-styles.ts';
import { CONTENTS_PLACEHOLDER, contentsOf, withoutContents } from './table-of-contents.ts';
import type { CompileSettings } from './compile-settings.ts';
import type { CompileState } from './compile-steps.ts';
import { writeCompile } from './compile.ts';
import type { CompileOptions, PreparedCompile } from './compile.ts';
import type { Counts } from './counts.ts';
import { countsIn } from './evaluation-counts.ts';
import { pictureNames } from './image-names.ts';
import { counted, noteDefinitions } from './note-definitions.ts';
import type { PreparedNote } from './note-definitions.ts';
import { entryNumbers } from './numbered-entries.ts';
import { Placeholders } from './placeholders.ts';
import type { CompileContext, Found, ProjectNames } from './compile-context.ts';
import { joinedNotes } from './referenced-notes.ts';
import { itemText } from './section.ts';
import type { Entry, PreparedSection } from './section.ts';
import { withSeparatorImages } from './separator-images.ts';
import { fileByField } from './file-paths.ts';
import { separatedFrom } from './section-separators.ts';
import { itemSeparator } from './separator-placeholders.ts';
import type { CompileFormat } from './compile-format.ts';
import type { SeparatedSections } from './separator-images.ts';
import { entryText, inItem, inItemAsync, preparedSection } from './section-entry.ts';
import { warnOfOutside } from './outside-files.ts';
import { newReplacer } from './replacements.ts';
import { finishText } from './text-steps.ts';
import { ofKind } from '../rtf/bound-marks.ts';
import {
  report,
  warnOfLayoutStyles,
  eachOnce,
  warnOfLeftOut,
  warnOfMissing,
  warnOfUnlisted,
} from './compile-warnings.ts';
import { stopOnSharedNames } from './shared-image-names.ts';

/**
 * The project's names for placeholders. The compile metadata's names come first, when its step
 * has run, and the names given fill in where it has none.
 *
 * @param project - The project, whose name is its title by default.
 * @param settings - The project's compile settings, or none when the metadata step has not run.
 * @param options - The names that the compile takes besides its model.
 * @returns The names.
 */
export function projectNames(
  project: Project,
  settings: CompileSettings | undefined,
  options: CompileOptions,
): ProjectNames {
  const projectTitle = settings?.projectTitle || projectName(project);
  return {
    projectTitle,
    abbreviatedTitle: settings?.abbreviatedTitle || projectTitle,
    author: settings?.author || (options.author ?? ''),
    forename: settings?.forename || (options.forename ?? ''),
    surname: settings?.surname || (options.surname ?? ''),
  };
}

/** A copy of what the render made, which one evaluation changes and the render keeps as it was. */
function madeCopy(made: RenderedCompile): RenderedCompile {
  const copied = [...made.fenced].map(([id, held]): [string, FencedDocument] => [
    id,
    { ...held, ends: [...held.ends] },
  ]);
  const input: CompileInput = {
    ...made.input,
    leftOut: made.input.leftOut.copy(),
    replace: newReplacer(),
  };
  return {
    ...made,
    input,
    entries: [...made.entries],
    notes: [...made.notes],
    outsideNotes: [...made.outsideNotes],
    strays: [...made.strays],
    missing: [...made.missing],
    unlisted: [...made.unlisted],
    fenced: new Map(copied),
  };
}

/**
 * The render of the metadata document, after the sections. It takes the styles that the document
 * uses and the project's list does not have.
 */
async function metadataRendered(made: RenderedCompile, item: BinderItem) {
  const { input } = made;
  const unlistedStyles: UnlistedStyle[] = [];
  const text = await itemText(
    { ...inItem(input, item), unlistedStyles },
    item,
    {},
    counted(made.notes),
  );
  const rendered = await collect(made, text, item);
  made.unlisted.push(...unlistedIn(input, unlistedStyles, item));
  return rendered;
}

/** Each text of a prepared compile, through `change`. */
const textsChanged = (
  prepared: PreparedCompile,
  change: (text: BoundText) => BoundText,
): PreparedCompile => ({
  ...prepared,
  metadata: change(prepared.metadata),
  sections: prepared.sections.map((section) => ({
    ...section,
    text: change(section.text),
    ...(section.lateSuffix
      ? { lateSuffix: { ...section.lateSuffix, rest: change(section.lateSuffix.rest) } }
      : {}),
  })),
  footnotes: prepared.footnotes.map((note) => ({ ...note, definition: change(note.definition) })),
  suffix: change(prepared.suffix),
});

/** A prepared compile with a name for each picture that has none. */
function withGivenNames(prepared: PreparedCompile): PreparedCompile {
  const texts: BoundText[] = [];
  textsChanged(prepared, (text) => {
    texts.push(text);
    return text;
  });
  return textsChanged(prepared, pictureNames(texts));
}

/** A state's compile, evaluated once: its pieces, and what the evaluation found. */
interface Evaluation {
  /** What the render made, with what the evaluation left as written and did not find. */
  made: RenderedCompile;
  metadata: BoundText;
  /** The compile format, and each section of the compile group. */
  separated: SeparatedSections;
  footnotes: PreparedNote[];
  suffix: BoundText;
  /** What the next evaluation writes, when a placeholder asks for what only the end knows. */
  found?: Found;
}

/** What the placeholders of a state's compile know of the whole of it. */
function contextOf(
  state: CompileState,
  entries: readonly Entry[],
  { input, outside }: Pick<RenderedCompile, 'input' | 'outside'>,
): CompileContext {
  return {
    ...state.options,
    numbers: entryNumbers(entries, state, input),
    positions: new Map(entries.map(({ item }, index) => [item.id, index + 1])),
    documents: entries.filter(({ item }) => !outside.has(item.id)).length,
  };
}

/**
 * The sections of a compile group with their text evaluated, and the custom separators before them.
 * Each section evaluates in order, so the counters count those outside the group too.
 *
 * @param made - The rendered sections, and which items are outside the group.
 * @param entries - The sections, with their notes numbered.
 * @param format - The format.
 * @param finish - Takes a text through the text steps.
 * @param fill - Fills in the placeholders of a separator for an item, or false where that step is off.
 * @param field - The custom field whose values name the files, if the compile writes many.
 */
async function evaluatedSections(
  { input, outside }: Pick<RenderedCompile, 'input' | 'outside'>,
  entries: readonly Entry[],
  format: CompileFormat,
  finish: Parameters<typeof preparedSection>[2],
  fill: false | Parameters<typeof itemSeparator>[4],
  field: string | undefined,
): Promise<PreparedSection[]> {
  const sections: PreparedSection[] = [];
  for (const entry of entries) {
    if (outside.has(entry.item.id)) {
      await preparedSection(input, entry, finish);
      continue;
    }
    // The separator comes before the section, so its counters count before those of the text.
    const file = field === undefined ? undefined : await fileByField(entry.item, field, input);
    const placed: PreparedSection = { ...entry, ...(file === undefined ? {} : { file }) };
    const previous = separatedFrom(sections, placed);
    const separator = fill && (await itemSeparator(input, format, previous, placed, fill));
    const section = await preparedSection(input, placed, finish);
    sections.push({ ...section, ...(separator ? { separator } : {}) });
  }
  return sections;
}

/**
 * Evaluates the compile that a state writes, each piece of text through the text steps that have
 * run, in their order. The metadata block and the footnotes come only when their steps have run.
 *
 * @param state - The state after a step.
 * @param found - What an evaluation before this one found.
 * @returns The compile's pieces.
 * @throws Error When the read of a file fails, which names the file.
 */
async function evaluatedOf(state: CompileState, found?: Found): Promise<Evaluation> {
  const { plan, options, textSteps } = state;
  const made = madeCopy(await renderedSections(plan));
  const { input, outside } = made;
  const { format, settings } = plannedModel(plan, state.model);
  // The metadata document renders after the sections, so its footnotes number after theirs.
  const metadataItem = state.metadata ? made.metadataItem : undefined;
  const metadataRender =
    metadataItem && BoundText.join([(await metadataRendered(made, metadataItem)) ?? '']);
  // An item outside the group keeps its own markers, which number apart from those of the group.
  const inside = made.entries.filter(({ item }) => !outside.has(item.id));
  const texts = [...inside.map(({ text }) => text), metadataRender ?? BoundText.of('')];
  const joined = joinedNotes(made.notes, texts);
  const entries = made.entries.map((entry) =>
    outside.has(entry.item.id) ? entry : { ...entry, ...entryText(joined.marked(entry.text)) },
  );
  const lastInside = entries.findLastIndex(({ item }) => !outside.has(item.id));
  const typed = entries.slice(0, lastInside + 1);
  const typedNotes = [...made.outsideNotes, ...joined.notes];
  const names = projectNames(input.project, state.metadata ? settings : undefined, options);
  const context = { ...contextOf(state, entries, made), found };
  const placeholders = new Placeholders(input, names, context);
  const finish = async (text: string | BoundText, item?: BinderItem) => {
    const run = () => finishText(text, item, textSteps, placeholders, state.model);
    const done = await (item ? inItemAsync(input, item, run) : run());
    made.strays.push(...done.leftAsWritten.map((placeholder) => ({ placeholder, item })));
    if (!(item && outside.has(item.id))) {
      made.missing.push(...missingIn(input, done.missingImages, item));
    }
    return done.text;
  };
  const metadataText =
    metadataItem &&
    metadataRender &&
    BoundText.section(
      await finish(BoundText.trimmed(joined.marked(metadataRender), 'end'), metadataItem),
      metadataItem.id,
    );
  // The metadata comes first, before any heading a link in it could name. So Scrivener 3.5.2 writes
  // each link in it as plain text.
  const metadata = state.metadata
    ? (await metadataBlock(format, settings, finish, metadataText)).writeLinks(() => undefined)
    : BoundText.of('');
  const fillsIn = textSteps.includes('late-placeholders');
  const fill = (text: string, item: BinderItem) =>
    finishText(text, item, ['late-placeholders'], placeholders, state.model);
  const sections = await evaluatedSections(
    made,
    entries,
    format,
    finish,
    fillsIn && fill,
    options.field,
  );
  const separated = fillsIn
    ? await withSeparatorImages(input, format, sections)
    : { format, sections };
  const footnotes = state.footnotes ? await noteDefinitions(joined.notes, finish) : [];
  // The Document suffix comes last, after the footnotes, so its placeholders count after theirs.
  const ending = await finish(format.documentSuffix);
  // The suffix comes after the list is made, so its <$toc> stays as written.
  const suffix = withoutContents(ending);
  made.strays.push(
    ...ending.marks.filter(ofKind('contents')).map(() => ({ placeholder: CONTENTS_PLACEHOLDER })),
  );
  const { numbers } = placeholders;
  return {
    made,
    metadata,
    separated,
    footnotes,
    suffix,
    ...(numbers.asksForFound || placeholders.asksForCounts
      ? {
          found: {
            keyed: numbers.keyed,
            streams: numbers.streams,
            // The text has every number by the next evaluation, which then gives the counts.
            ...(numbers.asksForFound
              ? {}
              : {
                  counts: countsIn(input, { sections, footnotes, typed, typedNotes }),
                }),
          },
        }
      : {}),
  };
}

/**
 * The last evaluation of the compile that a state writes, and what it knew. A placeholder can ask for
 * what only the end of the compile knows: the number of a later keyword, or the count of its words.
 * The compile then evaluates again, and writes what the evaluation before found: first the numbers,
 * then the counts of the text that has them.
 */
async function lastEvaluation(state: CompileState) {
  let known: Found | undefined;
  let evaluation = await evaluatedOf(state);
  while (evaluation.found) {
    known = evaluation.found;
    evaluation = await evaluatedOf(state, known);
  }
  return { evaluation, known };
}

/**
 * The counts that the compile that a state writes has in its text.
 *
 * @param state - The state after a step.
 * @returns The counts, or nothing where no placeholder writes one.
 * @throws Error When the read of a file fails, which names the file.
 */
export async function countsWritten(state: CompileState): Promise<Counts | undefined> {
  return state.model.format.statistics && (await lastEvaluation(state)).known?.counts;
}

/** What a state writes, from an evaluation of it. The options hear what the write warns of. */
function writtenOf(
  { plan, options, model }: CompileState,
  { metadata, separated, footnotes, suffix }: Evaluation,
  heard: CompileOptions,
): PreparedCompile {
  const { settings } = plannedModel(plan, model);
  const { format, sections } = separated;
  // Anchors tell headings of one name apart themselves, so they need no labels.
  const labelled = settings.text.convertLinks && !format.usePandocSyntax;
  const labels = labelled ? duplicateLabels(sections, format) : new Map<string, string>();
  return withGivenNames({
    ...separated,
    metadata,
    footnotes,
    suffix,
    labels,
    contents: contentsOf(settings.contents, options.contents),
    warn: eachOnce(heard),
  });
}

/**
 * The compile that a state writes, evaluated but not yet written.
 *
 * @param state - The state after a step.
 * @returns The prepared compile.
 * @throws Error When the read of a file fails, which names the file.
 */
export async function preparedOf(state: CompileState): Promise<PreparedCompile> {
  const { plan, options } = state;
  const { evaluation } = await lastEvaluation(state);
  const { made } = evaluation;
  const { input, outside } = made;
  const { format } = plannedModel(plan, state.model);
  const written = writtenOf(state, evaluation, options);
  await stopOnSharedNames(input, written);
  // Every document has its render by now, so each fence warning offers one fence for them all.
  for (const warning of fenceWarnings([...made.fenced.values()], format)) {
    options.onWarning?.(warning);
  }
  await report(
    made.strays.filter(({ item }) => !(item && outside.has(item.id))),
    input.documents.promises,
    options,
  );
  await warnOfMissing(made.missing, input.documents.promises, options);
  warnOfOutside(state.model, options);
  await warnOfUnlisted(made.unlisted, input.documents.promises, options);
  warnOfLayoutStyles(made, options);
  await warnOfLeftOut(made, state, written, options);
  return written;
}

/**
 * The text after a step: the compile that the step's state writes.
 *
 * @param state - The state after the step.
 * @returns The compiled text.
 * @throws Error When the read of a file fails, which names the file.
 */
export async function stepText(state: CompileState): Promise<string> {
  return writeCompile(await preparedOf(state));
}

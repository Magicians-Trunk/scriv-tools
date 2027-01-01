/**
 * The compile that the uncompile runs again: the compile of the project as git last committed it,
 * and of that project with changes brought back, to check that they compile to what a file holds.
 */
import * as path from 'pathe';
import { WholeCompile } from './file-alone.ts';
import { z } from 'zod';
import { stepsToRunBack } from '../steps/scrivener-steps.ts';
import { newItemIds } from './new-item-ids.ts';
import type { NewItemIds } from './new-item-ids.ts';
import type { NoMapBack } from './no-map-back.ts';
import type { HeldParts } from './other-halves.ts';
import type { StepToRunBack } from '../steps/runs-back.ts';
import { compiledRoles, styleRoles } from '../markdown/style-mapping.ts';
import type { ChosenRoles, StyleRoles } from '../markdown/style-mapping.ts';
import type { BinderItem } from '../binder/binder-item.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { sectionTypes } from '../project/section-types.ts';
import type { RepeatedCompile } from './compile-context.ts';
import { countsWritten, preparedOf } from './compile-evaluate.ts';
import { markedFiles } from './compile-files.ts';
import type { MarkedFile } from './compile-files.ts';
import { runSteps } from './compile-steps.ts';
import { withLastSeparators } from './compiled-joins.ts';
import { targetFileField } from './target-file.ts';
import type { CompileState } from './compile-steps.ts';
import { compileOptionsSchema, writeMarked } from './compile.ts';
import { blockPlace, compiledChanges, titleText } from './compiled-changes.ts';
import type { BlockPlace, CompiledChange, TitleReading, TitleText } from './compiled-changes.ts';
import type { SectionLayout } from './section-layout.ts';
import type { RunBack } from './item-back.ts';
import { blockOf, bringsAlone, said, saysTheSame, wholeSays } from './block-says.ts';
import type { FileLinks } from './page-links.ts';
import type { FileHeadings } from './heading-rules.ts';
import type { NoteNames } from './footnote-labels.ts';
import type { MovedNotes } from './moved-notes.ts';
import { metadataEnd } from './metadata-place.ts';
import { compiledBlocks, stylesBackOf } from './styles-back.ts';
import type { StylesBack } from './styles-back.ts';
import { fitsFor } from './format-fits.ts';
import type { CompileFormat } from './compile-format.ts';
import { ofKind } from '../rtf/bound-marks.ts';
import { BoundText } from '../rtf/bound-text.ts';
import { newRound } from '../markdown/run-reads.ts';

/**
 * The schema of what the uncompile takes besides its input: the compile's options, as `project
 * compile`'s, and how text that a style fits comes back.
 */
export const uncompileOptionsSchema = compileOptionsSchema.omit({ selection: true }).extend({
  /**
   * Whether text that a style fits that writes no text of its own comes back in that style, for
   * this run, in place of the Source step's `fittingStyle`. The step's setting by default.
   */
  fittingStyle: z.boolean().optional(),
});

/** What the uncompile takes besides its input. See `uncompileOptionsSchema`. */
export type UncompileOptions = z.infer<typeof uncompileOptionsSchema>;

/** A compiled file, as the compile at the last commit wrote it, and the names of its footnotes. */
export interface NamedFile extends MarkedFile {
  notes: NoteNames;
  /** Where its links go. None where the compile writes no links. */
  links: FileLinks | undefined;
  /** What the person says of its new headings. */
  headings: FileHeadings;
  /** The footnotes that moved between two items and can't map back in both, so in neither. */
  halves: MovedNotes;
}

/** A block of the compile that a change took out or changed, with the text that the change put there. */
export interface TouchedBlock {
  was: BlockPlace;
  /** The change's text in the file now, empty where it took the block out. */
  now: string;
}

/** A compiled file as the compile at the last commit wrote it, and how its headings are read. */
export interface ReadFile extends NamedFile {
  /** How a heading that came in the file is read for an item's title, in the second pass. */
  reading: TitleReading;
  /** The blocks of the compile that the changes took out or changed, each with its text now. */
  blocks: TouchedBlock[];
  /** The text of each change in the file now. */
  written: string[];
  /** The items that each item's text takes a paragraph or a note with placeholders from. */
  takes: Map<string, Set<string>>;
  /** The items that gave or took a paragraph whose other half can't map back, each with why. */
  apart: ReadonlyMap<string, NoMapBack[]>;
  /**
   * The places in the file now of the changes whose new document took a paragraph whose other
   * half can't map back, each with why.
   */
  parted: ReadonlyMap<number, NoMapBack[]>;
  /** The items of such moves, of a paragraph or a footnote, that a placeholder's words refuse. */
  placeheld: ReadonlySet<string>;
  /** The parts that stay out, since their words may be the other half of a move. */
  held: HeldParts;
}

/** What the uncompile reads of the compile at the last commit, once. */
export interface Committed extends RunBack {
  /** The state that the compile's steps came to. */
  state: CompileState;
  /** Whether the links of the model have numbers, which those of the project now lack. */
  isNumbered?: boolean;
  /** The steps of the compile, with their settings where it runs in Scrivener's order. */
  steps: readonly StepToRunBack[];
  /** Where the compile writes: a file, or a folder with `field`. */
  output: string;
  /** The project's TargetFile field, whose values name the files, or none for one file. */
  field: string | undefined;
  /** Gives each new item its binder ID. */
  newIds: NewItemIds;
  /** The compile's options, with the counts that the compile wrote. */
  options: UncompileOptions & RepeatedCompile;
  /** The compile to many files, which says what each compiles to without the rest of the project. */
  whole: WholeCompile;
}

/** The layout that the compile gives an item of the model, if any. */
export function layoutOf(model: ScrivenerModel, item: BinderItem): SectionLayout | undefined {
  const { type } = sectionTypes(model.project, item).get(item.id)!;
  const id = [...model.assignment.layouts].find(([each]) => each === type)?.[1];
  return [...model.format.layouts.values()].find((layout) => layout.id === id);
}

/**
 * The compile of a model, to `output`, as files with their marks, by their paths: one file for
 * each value of `field`, or one file with none. A compile to one file writes the state that the
 * compile's steps came to.
 */
export async function compiledFiles(
  model: ScrivenerModel,
  output: string,
  field: string | undefined,
  options: UncompileOptions & RepeatedCompile,
  state?: CompileState,
): Promise<MarkedFile[]> {
  if (field === undefined) {
    const end = state ?? (await runSteps(model, options)).at(-1)!.state;
    return [{ name: output, marked: writeMarked(await preparedOf(end)) }];
  }
  const files = await markedFiles(model, field, options);
  return files.map((file) => ({ ...file, name: path.join(output, file.name) }));
}

/** A compiled file's path, and the text that Write gives it. */
export interface WrittenFile {
  /** The path, as the uncompile names the file. */
  file: string;
  /** Write's text. */
  text: string;
}

/**
 * Write's text of each file of a project's compile, as `uncompile` compares it with the files. A
 * caller that runs tools on the files after Write starts from these.
 *
 * @param model - The project's model.
 * @param output - The path the compile writes to, as `uncompile` takes it.
 * @param options - The compile's options, as `uncompile` takes them.
 * @returns Each file, in the compile's order.
 */
export async function compiledTexts(
  model: ScrivenerModel,
  output: string,
  options: UncompileOptions = {},
): Promise<WrittenFile[]> {
  const files = await compiledFiles(model, output, targetFileField(model.project), options);
  return files.map(({ name, marked }) => ({ file: name, text: marked.text }));
}

/**
 * The roles that the format gives its block quote, code blocks and code span styles, which mean
 * those in Markdown.
 */
function formatRoles(format: CompileFormat): ChosenRoles {
  const { blockQuoteStyle: quote, codeBlockStyle: code, codeSpanStyle: codeSpan } = format;
  return {
    ...(quote === undefined ? {} : { quote }),
    ...(code === undefined ? {} : { code }),
    ...(codeSpan === undefined ? {} : { codeSpan }),
  };
}

/** Which style means what in Markdown that a model compiles to. */
export const rolesOf = (model: ScrivenerModel): StyleRoles =>
  compiledRoles(model, styleRoles(model.project, formatRoles(model.format)));

/** What the uncompile reads of the compile at the last commit. */
export async function committedOf(
  model: ScrivenerModel,
  output: string,
  options: UncompileOptions,
): Promise<Committed> {
  const field = targetFileField(model.project);
  const state = (await runSteps(model, { ...options, field })).at(-1)!.state;
  const styles = await stylesBackOf(model);
  const counts = await countsWritten(state);
  // The first compile of the project gave each warning already.
  const quiet = { ...options, counts, onWarning: undefined };
  return {
    model,
    state,
    chain: state.textSteps,
    steps: await stepsToRunBack(model),
    roles: rolesOf(model),
    styles,
    fits: fitsFor(model, styles.marked, options.fittingStyle),
    output,
    field,
    newIds: newItemIds(model.project.binder),
    options: { ...options, counts },
    whole: new WholeCompile(model, (each, onShared) =>
      compiledFiles(each, output, field, { ...quiet, onShared }),
    ),
  };
}

/**
 * A model that compiles to one file in the order of the compile at the last commit. That is
 * Scrivener's where the last commit keeps none, whatever order the project's model has now.
 */
export const ordered = (
  { model: { order }, field }: Pick<Committed, 'model' | 'field'>,
  model: ScrivenerModel,
): ScrivenerModel => (field === undefined ? { ...model, order } : model);

/** A model's compile, by the paths that the compile at the last commit gives the files. */
export const recompiledFiles = (
  committed: Committed,
  model: ScrivenerModel,
): Promise<MarkedFile[]> =>
  compiledFiles(ordered(committed, model), committed.output, committed.field, committed.options);

/** One file of a compile. A compile with no item left in the file has no such file, which reads as an empty one. */
export const fileIn = (files: readonly MarkedFile[], file: string): BoundText =>
  files.find(({ name }) => name === file)?.marked ?? new BoundText();

/**
 * A model's compile of one file, by the path that the compile at the last commit gave it. Of a compile
 * to many files, it compiles the file alone, where the rest of the project gives it nothing.
 */
export async function recompiled(
  committed: Committed,
  model: ScrivenerModel,
  file: string,
): Promise<BoundText> {
  const alone =
    committed.field === undefined ? undefined : await committed.whole.fileOf(model, file);
  return alone ?? fileIn(await recompiledFiles(committed, model), file);
}

/**
 * What a model's compile writes around each item's title in a file, by the item, where it writes
 * the title: one compile.
 */
export async function titlesIn(
  committed: Committed,
  model: ScrivenerModel,
  file: string,
): Promise<(item: string) => TitleText | undefined> {
  const marked = await recompiled(committed, model, file);
  const blocks = compiledBlocks(marked.text, committed.styles, metadataEnd(marked)).map(blockPlace);
  const titles = marked.marks.filter(ofKind('heading')).filter(({ part }) => part === 'title');
  const marks = new Map(titles.toReversed().map((mark) => [mark.heading, mark]));
  return (item) => {
    const mark = marks.get(item);
    return mark && titleText(marked, blocks, mark);
  };
}

/** Where a change was, and what it belongs to, to compare two changes of one compile. */
export const changeKey = ({ part, was, at }: CompiledChange) => JSON.stringify({ part, was, at });

/** Where a change was in the last compile's output, or where a block came, and what it now says. */
export const placeSaid = (source: string, change: CompiledChange, styles: StylesBack) =>
  JSON.stringify({ was: change.was, at: change.at, says: blockOf(source, change, styles) });

/** What a model's compile makes of a file's changes. */
export interface Reproduced {
  /** The changes of `allowed` that the compile makes, in the same place and saying the same. */
  found: Set<CompiledChange>;
  /** The changes the compile makes that none of `allowed` is, as the compile makes them. */
  other: CompiledChange[];
}

/**
 * The changes to a file that a changed model's compile makes as the file does, and those it makes
 * otherwise.
 *
 * @param committed - The compile at the last commit.
 * @param file - The compiled file, as the compile at the last commit wrote it, and how its
 *   headings are read. The model's compile reads them as the file's do, by the same compile.
 * @param markdown - The file's Markdown now.
 * @param model - The model with the changes brought back.
 * @param allowed - The changes the model may make.
 */
export async function reproduced(
  committed: Committed,
  file: ReadFile,
  markdown: string,
  model: ScrivenerModel,
  allowed: readonly CompiledChange[],
): Promise<Reproduced> {
  newRound();
  const compiled = await recompiled(committed, model, file.name);
  return reproducedBy(committed, file, markdown, compiled, allowed);
}

/**
 * Whether two changes add or take out the same block beside blocks that are the same, where either one
 * gives the same text.
 */
function isSamePlace(
  compiled: string,
  one: { change: CompiledChange; text: string },
  other: CompiledChange,
): boolean {
  const { change, text } = one;
  if (changeKey(change) === changeKey(other)) {
    return true;
  }
  const places = [change, other].map(({ was, at }) => was ?? { start: at!, end: at! });
  const block = change.was === undefined ? change.now! : change.was;
  const words = (change.was === undefined ? text : compiled).slice(block.start, block.end);
  const start = Math.min(...places.map((place) => place.start));
  const end = Math.max(...places.map((place) => place.end));
  return (
    (change.was === undefined) === (other.was === undefined) &&
    (change.now === undefined) === (other.now === undefined) &&
    (change.was === undefined || change.now === undefined) &&
    JSON.stringify(change.part) === JSON.stringify(other.part) &&
    compiled.slice(start, end).replaceAll(words, '').trim() === ''
  );
}

/** The changes to a file that a compile of it makes, as `reproduced` gives them. */
function reproducedBy(
  committed: Committed,
  file: ReadFile,
  markdown: string,
  compiled: BoundText,
  allowed: readonly CompiledChange[],
): Reproduced {
  // A filled separator tells of the item after it. So a renamed item changes it, and the file can
  // still hold the last one.
  const text = file.notes.again(withLastSeparators(file.marked, compiled, markdown));
  // A marker that the compile has as words says the same as the file's, but its footnote is not there.
  const words = file.notes.asWords(compiled);
  const isWords = ({ now }: CompiledChange) =>
    now !== undefined && words.some((mark) => text.slice(now.start, now.end).includes(mark));
  const asWas = ({ was, stands }: CompiledChange) =>
    was &&
    said(file.marked.text.slice(was.start, was.end), committed.styles, file.links, stands?.was);
  const found = new Set<CompiledChange>();
  const other: CompiledChange[] = [];
  const reading = { titleAt: file.reading.titleAt };
  for (const change of compiledChanges(file.marked, text, reading, committed.styles)) {
    const says = blockOf(text, change, committed.styles, file.links);
    const match = allowed.find(
      (each) =>
        !isWords(change) &&
        !found.has(each) &&
        isSamePlace(file.marked.text, { change, text }, each) &&
        !bringsAlone(file.marked.text, markdown, each) &&
        blockOf(markdown, each, committed.styles, file.links) === says,
    );
    if (match !== undefined) {
      found.add(match);
    } else if (says === undefined || says !== asWas(change)) {
      // A block can say the same in another form. The mark alone on the line after a quote goes when
      // the quote ends the text.
      other.push(change);
    }
  }
  // Blocks that change places can pair in another order. No block is lost where the whole text says the same.
  if (
    other.length > 0 &&
    words.length === 0 &&
    !allowed.some((change) => bringsAlone(file.marked.text, markdown, change)) &&
    wholeSays(text, committed.styles, file.links) ===
      wholeSays(markdown, committed.styles, file.links)
  ) {
    return { found: new Set(allowed), other: [] };
  }
  for (const change of allowed) {
    // The compile makes no change where only the address of a link differs, which goes to the item
    // that it went to.
    if (saysTheSame(file, markdown, change, committed.styles)) {
      found.add(change);
    }
  }
  return { found, other };
}

/**
 * The changes to a file that a changed model explains, or none when it does not compile to what
 * the file holds. Each change that its compile makes to the compile at the last commit must be
 * one of `allowed`, in the same place and saying the same, and each of `own` must be among them.
 * The rest it explains are what the compile itself writes because of the change, such as a table
 * of contents line or a later section's number.
 *
 * @param committed - The compile at the last commit.
 * @param file - The compiled file, as the compile at the last commit wrote it, and how its
 *   headings are read. The model's compile reads them as the file's do, by the same compile.
 * @param markdown - The file's Markdown now.
 * @param model - The model with the changes brought back.
 * @param own - The changes that the model brings back.
 * @param allowed - The changes the model may make, which hold `own`.
 */
export async function explained(
  committed: Committed,
  file: ReadFile,
  markdown: string,
  model: ScrivenerModel,
  own: readonly CompiledChange[],
  allowed: readonly CompiledChange[],
): Promise<Set<CompiledChange> | undefined> {
  newRound();
  const compiled = await recompiled(committed, model, file.name);
  return explainedBy(committed, file, markdown, compiled, own, allowed);
}

/** The changes to a file that a compile of it explains, as `explained` gives them. */
export function explainedBy(
  committed: Committed,
  file: ReadFile,
  markdown: string,
  compiled: BoundText,
  own: readonly CompiledChange[],
  allowed: readonly CompiledChange[],
): Set<CompiledChange> | undefined {
  const { found, other } = reproducedBy(committed, file, markdown, compiled, allowed);
  return other.length === 0 && own.every((change) => found.has(change)) ? found : undefined;
}

/** The two states of a project that the uncompile compares: now, and as git last committed it. */
import type { FileCalls } from '@magicians/filesystem/file-calls';
import { stopOnPassingContents } from '../compile/compared-files.ts';
import type { CompileGroup } from '../compile/compile-group.ts';
import type { FormatRequest } from '../compile/format-request.ts';
import type { OrderReader, WholeCompile } from '../compile/order-reader.ts';
import {
  compileCommitted,
  stopOnFilesOfOtherChoice,
  stopOnOtherChoice,
  withOwnFiles,
} from '../compile/other-choice.ts';
import type { CompiledTexts } from '../compile/other-choice.ts';
import { takeInImages } from '../compile/outside-images.ts';
import type { UncompileOptions } from '../compile/recompile.ts';
import { setSetting } from '../compile/setting-fixes.ts';
import type { FixedSetting } from '../compile/fixed-setting.ts';
import { outsideFormat, takeInFormat, takeInOutside } from '../compile/take-in.ts';
import { committedProject } from '../git/committed-project.ts';
import { isThere } from '../project/file-reads.ts';
import { homedAt } from '../project/home-folder.ts';
import type { HomeFolder } from '../project/home-folder.ts';
import { readModel, withMarkdownStyle } from '../project/model.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { openProject } from '../project/open-project.ts';
import type { ReadProject } from '../project/open-project.ts';
import { openInMemory } from '../project/project.ts';
import type { Project } from '../project/project.ts';

/** What an uncompile reads. */
export interface UncompileFiles {
  /** The project's `.scrivx` file or `.scriv` folder. */
  project: string;
  /** The full path of the file or the folder that the project compiles to. */
  output: string;
  /** The file system that holds the project, its git repository and the compiled files. */
  fileSystem: FileCalls;
  /** Where the order of the compile comes from, with the run of its tools. */
  order: OrderReader;
  /** The compile format and the file type of the compile. By default, those of the last compile. */
  asked?: FormatRequest;
  /** The compile's options, and how text that a style fits comes back. */
  options?: UncompileOptions;
  /**
   * Gives the compile group of the compile that wrote the files, from the project at the last commit,
   * where the options have none. The Draft folder by default.
   */
  groupOf?: (last: Project) => Promise<CompileGroup>;
  /** Gives the person's home folder, where the compile finds an image whose path starts with `~`. */
  home?: HomeFolder;
}

/** The project as it is now, with the files outside it that its compile reads. */
export async function projectNow({
  project,
  output,
  fileSystem,
  order,
  asked = {},
  options,
  home,
}: UncompileFiles) {
  const held = homedAt(await openProject(project, fileSystem, options), home);
  await takeInFormat(held, asked);
  const read = await readModel(held, asked);
  await takeInOutside(held, order.files);
  await takeInOutside(held, [output]);
  return { held, read };
}

/** The project at the last commit, with what its whole compile wrote. */
export interface LastCompile {
  /** The project as the last commit has it, with no change of a tool. */
  last: ReadProject;
  /** The model that the compile rendered, with the changes of the tools before it. */
  committed: ScrivenerModel;
  /** What the tools made after Write. None where the order has no such tool. */
  whole: WholeCompile | undefined;
  /** The text of each compiled file after every tool, by its path as the compile names it. */
  texts: CompiledTexts;
  /** The text that Write gave each compiled file, before the tools after it. */
  written: CompiledTexts;
  /** The model as read, before any tool. */
  lastRead: ScrivenerModel;
  /** The options that the compile went by. */
  options: UncompileOptions;
  /** Whether the commit, or the project itself, holds the compile format. */
  holdsFormat: boolean;
}

/**
 * The project as git last committed it, in its order, with what its whole compile wrote. The options
 * hold the choice of the Document suffix, the Markdown style and the compile group that it keeps,
 * where the caller gives none.
 *
 * @param now - The project now, whose compile format and file type have to be those of the commit.
 */
export async function lastCompile(
  {
    project,
    output,
    fileSystem,
    order,
    asked = {},
    options: given = {},
    groupOf,
    home,
  }: UncompileFiles,
  now: ScrivenerModel,
): Promise<LastCompile> {
  // Git holds no file outside the project, so both compiles read the images there as they are now.
  const shared = outsideFormat(now.project, asked);
  const beside = shared === undefined ? order.files : [...order.files, shared];
  const last = {
    ...homedAt(await committedProject(project, beside, fileSystem, given), home),
    fileSystem,
  };
  // A format that the commit does not hold is the one that is there now, as an image is.
  const holdsFormat = shared === undefined || (await isThere(last.files.promises, shared));
  if (!holdsFormat) {
    await takeInFormat(last, asked);
  }
  const suffixFiles = given.suffixFiles ?? (await order.suffixFiles?.(last));
  const group = given.group ?? (await groupOf?.(last));
  const markdownStyle = { ...(await order.markdownStyle?.(last)), ...given.markdownStyle };
  const options = { ...given, suffixFiles, markdownStyle, group };
  const lastRead = withMarkdownStyle(await readModel(last, asked), markdownStyle);
  stopOnOtherChoice(now.format, lastRead.format, asked);
  for (const each of [lastRead, now]) {
    stopOnPassingContents(each, group);
  }
  // The tools of the compile can change the files that it reads.
  const compile = { last: withOwnFiles(last), order, output, options };
  const { committed: read, whole, texts, written } = await compileCommitted(lastRead, compile);
  const committed = withMarkdownStyle(read, markdownStyle);
  await stopOnFilesOfOtherChoice(compile, lastRead.format, texts);
  return { last, committed, whole, texts, written, lastRead, options, holdsFormat };
}

/** Where the uncompile started from, with the settings that are picked since. */
export interface Start {
  /** The project now, before any picked setting. */
  held: ReadProject;
  /** The project at the last commit, before any picked setting. */
  last: ReadProject;
  /** The settings picked so far, in order. */
  settings: readonly FixedSetting[];
}

/** The project now and at the last commit, each ready to compile. */
export interface BothModels extends Omit<LastCompile, 'holdsFormat'> {
  /** The project now, with the files outside it that its compile reads. */
  held: ReadProject;
  /** The model of the project now, with the changes of the tools before the render. */
  model: ScrivenerModel;
  /** Where the order of the next compile comes from. */
  order: OrderReader;
  /** The compile format and the file type that the caller asked for. */
  asked: FormatRequest;
  /** Where the uncompile started from. */
  start: Start;
}

/**
 * The project now and as git last committed it, each in its order.
 *
 * @param before - The project at the last commit, where an earlier read has it.
 */
export async function bothModels(given: UncompileFiles, before?: LastCompile): Promise<BothModels> {
  const { asked = {} } = given;
  const { held, read } = await projectNow(given);
  if (before !== undefined) {
    stopOnOtherChoice(read.format, before.lastRead.format, asked);
    stopOnPassingContents(read, before.options.group);
  }
  const { committed, whole, holdsFormat: _, ...last } = before ?? (await lastCompile(given, read));
  // The order's own run of the tools is for the compile of the last commit.
  const order = before === undefined ? given.order : (given.order.again?.(asked) ?? given.order);
  await takeInOutside(held, [...(whole?.made.keys() ?? [])]);
  const model = withMarkdownStyle(await order.ordered(read), last.options.markdownStyle);
  await takeInImages(held, model, last.options);
  const start = { held, last: last.last, settings: [] };
  return { held, committed, model, whole, ...last, order, asked, start };
}

/** A project opened again from its files in memory, with files of its own that a change can go in. */
export async function openedAgain({
  dir,
  files: held,
  fileSystem,
}: ReadProject): Promise<ReadProject> {
  const files = held.copy();
  return homedAt({ ...(await openInMemory(dir, files)), files, fileSystem }, held.home);
}

/**
 * The project now and at the last commit, each with one more setting changed, in memory alone. The tools of
 * the order run again, on a run of their own.
 *
 * @returns The two, or none where one of them can't take the change.
 */
export async function modelsWith(
  { start, options, asked }: BothModels,
  { order: first, output }: UncompileFiles,
  change: FixedSetting,
): Promise<BothModels | undefined> {
  const now = await openedAgain(start.held);
  const last = await openedAgain(start.last);
  const settings = [...start.settings, change];
  for (const project of [now, last]) {
    const { format } = await readModel(project, asked);
    for (const setting of settings) {
      if (!(await setSetting(project, format.file, setting))) {
        return undefined;
      }
    }
  }
  const order = first.again?.(asked) ?? first;
  const lastRead = await readModel(last, asked);
  const compile = { last: withOwnFiles(last), order, output, options };
  const compiled = await compileCommitted(lastRead, compile);
  const { whole, texts, written } = compiled;
  const committed = withMarkdownStyle(compiled.committed, options.markdownStyle);
  const model = withMarkdownStyle(
    await order.ordered(await readModel(now, asked)),
    options.markdownStyle,
  );
  await takeInImages(now, model, options);
  return {
    held: now,
    last,
    committed,
    model,
    whole,
    texts,
    written,
    lastRead,
    options,
    order,
    asked,
    start: { ...start, settings },
  };
}

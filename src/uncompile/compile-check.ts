/** The check at the end of an uncompile: the project compiles to the files, or the command says where not. */
import { differingFiles } from '../compile/compile-differs.ts';
import type { ComparedCompiles, DifferingFile } from '../compile/compile-differs.ts';
import type { ChangeSet } from '../compile/change-set.ts';
import { gapWords, lineGaps } from '../compile/line-gaps.ts';
import { plainFile } from '../compile/plain-file.ts';
import { compiledTexts } from '../compile/recompile.ts';
import type { UncompileRead } from './read-uncompile.ts';

/** What the check found, for the caller to say. */
export interface CompileCheck {
  /** One line for each kind of difference. */
  lines: string[];
  /** Those of the lines that name the files with only another escape. */
  escaped: string[];
  /** Whether each difference is a change that the project or a tool made. */
  isOwn: boolean;
  /** The files that hold what the project can't, each with where its compile differs first. */
  wrong: DifferingFile[];
}

/** Write's text of each file of a project's compile, by its path. */
export const writtenTexts = async (...compile: Parameters<typeof compiledTexts>) =>
  new Map((await compiledTexts(...compile)).map(({ file, text }) => [file, text]));

/** Whether two compiles write the same files with the same text. */
const sameTexts = (one: ReadonlyMap<string, string>, other: ReadonlyMap<string, string>) =>
  one.size === other.size && [...one].every(([file, text]) => other.get(file) === text);

/** The compile at the last commit, and whether a tool changed its text before Write. */
async function committedTexts({
  given: { output },
  models: { committed, lastRead, options, order },
}: UncompileRead) {
  const texts = await writtenTexts(committed, output, options);
  const alone =
    order.committed && (await writtenTexts(await order.ordered(lastRead), output, options));
  return { committed: texts, hasTools: alone !== undefined && !sameTexts(alone, texts) };
}

/** What the check of a project's compile goes by, beside the compiles before and after the changes. */
export async function comparedWith(
  from: UncompileRead,
  { moved }: Pick<ChangeSet, 'moved'>,
): Promise<Omit<ComparedCompiles, 'before' | 'after'>> {
  const { input, wraps, models, rewritten } = from;
  return {
    ...(await committedTexts(from)),
    piped: models.whole && input.base,
    moved: new Set([...moved.map(({ to }) => to), ...rewritten]),
    writesLinks: models.model.settings.text.convertLinks,
    read: input.read,
    joinedLines: async (file) => wraps.own(file, (await wraps.read(file))!).lines,
    unwrapped: wraps.whole,
  };
}

/** How many other files differ, in words. */
const others = ({ length }: readonly DifferingFile[]) =>
  length === 1 ? '' : `, and from ${length - 1} other ${length === 2 ? 'file' : 'files'}`;

const placeOf = ([first]: readonly DifferingFile[]) =>
  `${first!.file}, first at line ${first!.line}`;

/** Says that the project can't hold what some files have. */
const lostLine = (files: readonly DifferingFile[]) =>
  `The compile of the project differs from ${placeOf(files)}${others(files)}. Compile the project to see the difference.`;

/** Says how the compile writes the stars and the underscores of a file. */
const escapedLine = (file: string, line: number, count: number) =>
  `${file}: The compile writes the backslash before a star or an underscore otherwise on ${count} ${count === 1 ? 'line' : 'lines'}, the first on line ${line}.`;

/** The lines for those of some files that differ only by the escapes of bold and italics. */
const escapedLines = (files: readonly DifferingFile[]) =>
  files.flatMap(({ file, line, escapes }) =>
    escapes === undefined ? [] : [escapedLine(file, line, escapes)],
  );

/** Says what the project can't hold of some files: a line for each with only escapes, then one for the rest. */
export function otherwiseLines(files: readonly DifferingFile[]): string[] {
  const rest = files.filter(({ escapes }) => escapes === undefined);
  return [...escapedLines(files), ...(rest.length === 0 ? [] : [lostLine(rest)])];
}

/**
 * What a run that leaves something out says of the check: where the compile of a new file that came in
 * differs. The lines on what stays out say nothing of such a file.
 */
export function checkOfNew(
  { wrong }: Pick<CompileCheck, 'wrong'>,
  made: ReadonlyMap<string, unknown>,
): CompileCheck {
  const news = wrong.filter(({ file }) => made.has(file));
  return {
    lines: otherwiseLines(news),
    escaped: escapedLines(news),
    isOwn: news.length === 0,
    wrong: news,
  };
}

/**
 * Names each place where the compile of a new file that came in has other empty lines than the file. The
 * report names those of every other file.
 */
export async function linesOfNew(
  { wrong }: Pick<CompileCheck, 'wrong'>,
  made: ReadonlyMap<string, unknown>,
  { after, read }: Pick<ComparedCompiles, 'after' | 'read'>,
): Promise<string[]> {
  const lines: string[] = [];
  for (const { file } of wrong.filter((each) => made.has(each.file))) {
    const gaps = lineGaps(plainFile((await read(file))!), plainFile(after.get(file)!));
    lines.push(...gaps.map((gap) => `${file}: ${gapWords(gap)}`));
  }
  return lines;
}

/**
 * Compares the compile of the project, as the save leaves it, with the files.
 *
 * @param compiles - The compiles of the project, at the last commit, before and after the changes.
 * @param readsDisk - Reads a file as it is, where `compiles` reads some as the commit has them. A file that is
 *   as the project compiles it differs in no way.
 */
export async function compileCheck(
  compiles: ComparedCompiles,
  readsDisk?: ComparedCompiles['read'],
): Promise<CompileCheck> {
  const all = await differingFiles(compiles);
  const real =
    readsDisk === undefined ? all : await differingFiles({ ...compiles, read: readsDisk });
  const differs = new Set(real.map(({ file }) => file));
  const found = all.filter(({ file }) => differs.has(file));
  const [own, wrong] = [true, false].map((is) => found.filter(({ isOwn }) => isOwn === is));
  return {
    lines: [
      ...otherwiseLines(wrong!),
      ...(own!.length === 0
        ? []
        : [
            `The compile of the project differs from ${placeOf(own!)}${others(own!)}, by changes that the project or a tool made. Compile the project to write them.`,
          ]),
    ],
    escaped: escapedLines(wrong!),
    isOwn: wrong!.length === 0,
    wrong: wrong!,
  };
}

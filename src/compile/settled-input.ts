/** The input of an uncompile with the project's settled changes in it. */
import type { MarkedFile } from './compile-files.ts';
import { ownTexts } from './tool-words.ts';
import { plainFile } from './plain-file.ts';
import type { TakenBefore } from './other-halves.ts';
import { committedOf, compiledFiles, recompiledFiles } from './recompile.ts';
import type { Committed, UncompileOptions } from './recompile.ts';
import { pipedNow, settledBase } from './settled-base.ts';
import { hasOwnLink, withOurLinks } from './settled-links.ts';
import { converting } from './word-link-set.ts';
import type { WordModel } from './word-link-set.ts';
import { thereFile } from './there-files.ts';
import type { ThereFile } from './there-files.ts';
import type { UncompileInput } from './uncompile-input.ts';

/** Whether two compiles write the same files. */
const isSameCompile = (some: readonly MarkedFile[], others: readonly MarkedFile[]) =>
  some.length === others.length &&
  some.every((file) =>
    others.some(({ name, marked }) => name === file.name && marked.text === file.marked.text),
  );

/** The compiles that tell what the project has already. */
interface Compiles {
  last: Committed;
  /** The compile of the project at the last commit. */
  written: readonly MarkedFile[];
  /** The compile of the project now. */
  ours: readonly MarkedFile[];
}

/**
 * Reads the files with each link that the project has already as the project compiles it, or none
 * where they have no such link.
 */
async function readWithOurLinks(
  { committed, project, moved = [], read }: UncompileInput,
  words: WordModel | undefined,
  { last, written, ours }: Compiles,
): Promise<UncompileInput['read'] | undefined> {
  const movedTo = new Map(moved.map(({ from, to }) => [from, to]));
  const texts = new Map<string, string>();
  for (const { name, marked } of ours) {
    const now = movedTo.get(name) ?? name;
    const text = await read(now);
    if (text !== undefined && hasOwnLink(plainFile(text), marked.text)) {
      texts.set(now, plainFile(text));
    }
  }
  if (texts.size === 0) {
    return undefined;
  }
  const sides = { moved, anchored: last.model.format.usePandocSyntax };
  const withLinks = withOurLinks(
    words === undefined
      ? { ...sides, written, ours }
      : {
          ...sides,
          written: await recompiledFiles(last, converting(committed)),
          ours: await recompiledFiles(last, converting(project)),
          asWords: ours,
        },
  );
  const told = new Map([...texts].map(([file, text]) => [file, withLinks(file, text)]));
  return [...told].every(([file, text]) => texts.get(file) === text)
    ? undefined
    : async (file) => told.get(file) ?? (await read(file));
}

/**
 * The input with the project's settled changes in place of the last commit, or none where the project
 * has none.
 */
export async function baseOf(
  given: UncompileInput,
  words: WordModel | undefined,
  compiles: Compiles,
  options: UncompileOptions,
): Promise<{ input: UncompileInput; before: TakenBefore } | undefined> {
  const { last, written, ours } = compiles;
  const isSame = isSameCompile(written, ours);
  if (isSame && words === undefined) {
    return undefined;
  }
  const withLinks = await readWithOurLinks(given, words, compiles);
  const input = { ...given, read: withLinks ?? given.read };
  const { committed: model, project, output, moved = [], base } = input;
  const were = new Map(written.map(({ name, marked }) => [name, marked.text]));
  const linked =
    withLinks === undefined ? undefined : { input, before: { written: were, parts: [] } };
  if (isSame) {
    return linked;
  }
  // The compile with the marks of the words of links has other marks than the project's own.
  const committed = words === undefined ? last : await committedOf(model, output, options);
  const files =
    words === undefined
      ? written
      : await compiledFiles(model, output, committed.field, options, committed.state);
  const read = await withoutTools(input, committed, files);
  const found = await settledBase(committed, project, { written: files, moved, read });
  if (found === undefined) {
    return linked;
  }
  const { model: settled, names, texts, before } = found;
  const pipedOf = (file: string) => {
    const was = names.get(file) ?? file;
    const piped = base?.(was);
    const wrote = before.written.get(was);
    return piped === undefined || wrote === undefined
      ? piped
      : pipedNow(wrote, plainFile(piped), texts.get(file)!);
  };
  return {
    input: {
      ...input,
      committed: settled,
      moved: moved.filter(({ from }) => names.has(from)),
      ...(base === undefined ? {} : { base: pipedOf }),
    },
    before,
  };
}

/** Reads each file as it is now, without the words that a tool after Write put in it. */
async function withoutTools(
  input: UncompileInput,
  { styles }: Committed,
  files: readonly MarkedFile[],
): Promise<UncompileInput['read']> {
  const { moved = [], base, read } = input;
  const movedTo = new Map(moved.map(({ from, to }) => [from, to]));
  const there: ThereFile[] = [];
  for (const file of files.filter(({ name }) => base?.(name) !== undefined)) {
    const now = movedTo.get(file.name) ?? file.name;
    const text = await read(now);
    if (text !== undefined) {
      there.push(thereFile(file, now, plainFile(text), input));
    }
  }
  const own = ownTexts(there, styles);
  const texts = new Map(there.map(({ now }, at) => [now, own[at]!.whole]));
  return async (file) => texts.get(file) ?? (await read(file));
}

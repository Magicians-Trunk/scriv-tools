/**
 * The check that the compiled files of the last commit are those of the compile format and file type
 * that a caller goes by. Where another choice wrote them, the caller would take the difference
 * between the two choices for a person's edits.
 */
import { formatFiles, readFormatFile } from './compile-format.ts';
import { stopOnPassingContents } from './compared-files.ts';
import { bothNames, fileTypesOf } from './file-type.ts';
import type { FileType } from './file-type.ts';
import { takeInImages } from './outside-images.ts';
import { plainFile } from './plain-file.ts';
import { compiledTexts } from './recompile.ts';
import type { UncompileOptions } from './recompile.ts';
import { filesBeside } from '../git/committed-project.ts';
import { isThere } from '../project/file-reads.ts';
import { readTextAsync } from '../project/files.ts';
import { copyDocuments } from '../document/copy-documents.ts';
import type { ReadDocuments } from '../document/copy-documents.ts';
import { readModel } from '../project/model.ts';
import type { FormatRequest } from './format-request.ts';
import type { ScrivenerModel } from '../project/model.ts';
import type { ReadProject } from '../project/open-project.ts';
import { homedAt } from '../project/home-folder.ts';
import type { OrderReader } from './order-reader.ts';

/** The text that a compile gives each of its files, by the file's full path. */
export type CompiledTexts = ReadonlyMap<string, string>;

/** A compile format and a file type, by the format's name. */
export interface NamedChoice {
  /** The name of the format, as Scrivener shows it. */
  name: string;
  /** The file type that the compile is for. */
  fileType: FileType;
}

/** The compile format and the file type of a compile. */
type Chosen = NamedChoice & Pick<ScrivenerModel['format'], 'id'>;

/**
 * A stop on two choices of a compile format or a file type, since nothing says which one wrote the
 * compiled files, or since the other one did.
 */
export class OtherChoiceError extends Error {
  /**
   * `format` and `file-type`: the project now chooses another than at the last commit. `files`: the
   * files of the last commit are what the choice `last` writes.
   */
  readonly differs: 'format' | 'file-type' | 'files';
  /** What the caller goes by. */
  readonly now: NamedChoice;
  /** What the last commit has. */
  readonly last: NamedChoice;

  constructor(
    message: string,
    differs: OtherChoiceError['differs'],
    now: NamedChoice,
    last: NamedChoice,
  ) {
    super(message);
    this.differs = differs;
    this.now = now;
    this.last = last;
  }
}

/**
 * Stops where the project now and at the last commit choose another compile format or file type, and the
 * caller gives none that holds for both.
 *
 * @param now - What the project chooses now.
 * @param last - What it chose at the last commit, with no type where nothing chose one.
 * @param asked - What the caller gives.
 * @throws {@link OtherChoiceError} Which names both choices.
 */
export function stopOnOtherChoice(
  now: Chosen,
  last: Omit<Chosen, 'fileType'> & { fileType: FileType | undefined },
  asked: FormatRequest,
): void {
  const chosen = { ...last, fileType: last.fileType ?? now.fileType };
  if (asked.format === undefined && now.id !== last.id) {
    throw new OtherChoiceError(
      `The project now compiles with the format "${now.name}", and at the last commit with "${last.name}", so nothing says which one wrote the files.`,
      'format',
      now,
      chosen,
    );
  }
  if (asked.fileType === undefined && now.fileType !== chosen.fileType) {
    throw new OtherChoiceError(
      `The project now compiles for ${bothNames(now.fileType)}, and at the last commit for ${bothNames(chosen.fileType)}, so nothing says which one the files are for.`,
      'file-type',
      now,
      chosen,
    );
  }
}

/** How the project of the last commit compiles. */
export interface CommittedCompile {
  /** The project as the last commit has it, with no change of a tool. */
  last: ReadProject;
  /** Where the order of the compile comes from. */
  order: OrderReader;
  /** The full path of the file or the folder that the project compiles to. */
  output: string;
  /** The compile's options. */
  options: UncompileOptions;
  /** Whether the caller compares a file. By default, it compares each one. */
  compares?: (file: string) => boolean;
}

/** A compile format of the project with one of its file types, as a compile can go by them. */
interface Choice extends Chosen {
  /** The path of the format's file. */
  file: string;
}

/** The project of the last commit with files of its own, which the tools of one compile can change. */
export const withOwnFiles = (last: ReadProject): ReadProject =>
  homedAt({ ...last, files: last.files.copy() }, last.files.home);

/**
 * Compiles the project of the last commit as `project compile` does, with each tool of its order.
 *
 * @param model - Its model, in the format and the file type to compile with.
 * @param compile - How to compile it. Its order takes the model as it is.
 * @returns The model in its order, what the whole compile wrote, the text of each file, and the text
 *   that Write gave it.
 */
export async function compileCommitted(
  model: ScrivenerModel,
  { last: { fileSystem }, order, output, options }: Omit<CommittedCompile, 'compares'>,
) {
  const committed = await (order.committed ?? order.ordered)(model, options);
  await takeInImages({ files: model.project.files, fileSystem }, committed, options);
  const written = await compiledTexts(committed, output, options);
  const whole = await order.whole?.(committed, written);
  const texts: CompiledTexts = new Map(
    written.map(({ file, text }) => [file, whole?.texts.get(file) ?? text]),
  );
  const own: CompiledTexts = new Map(written.map(({ file, text }) => [file, text]));
  return { committed, whole, texts, written: own };
}

/** What `work` gives, or none where it fails. A person's stop of its tools goes on up. */
async function orNone<Result>(
  work: () => Promise<Result>,
  stop?: AbortSignal,
): Promise<Result | undefined> {
  try {
    return await work();
  } catch (error) {
    if (stop?.aborted) {
      throw error;
    }
    return undefined;
  }
}

/**
 * The files that the project of the last commit compiles to with a choice, or none where it stops.
 * `read` holds what the compiles with the other choices read of the documents.
 */
export async function filesOfChoice(
  compile: CommittedCompile,
  asked: Parameters<NonNullable<OrderReader['again']>>[0],
  read: ReadDocuments = new Map(),
): Promise<CompiledTexts | undefined> {
  const order = compile.order.again?.(asked) ?? compile.order;
  return await orNone(async () => {
    const last = withOwnFiles(compile.last);
    const documents = copyDocuments(last.dir, last.files, read);
    const model = { ...(await readModel(last, asked)), documents };
    stopOnPassingContents(model, compile.options.group);
    return (await compileCommitted(model, { ...compile, order })).texts;
  }, order.stop);
}

/** Each other choice of the project: the other types of the format `now` first, then the other formats. */
async function otherChoices(last: ReadProject, now: Omit<Choice, 'file'>): Promise<Choice[]> {
  const choices: Choice[] = [];
  for (const file of await formatFiles(last)) {
    const found = await orNone(() => readFormatFile(file, last.files.promises));
    for (const fileType of found === undefined ? [] : fileTypesOf(found.model)) {
      choices.push({ file, id: found!.id, name: found!.name, fileType });
    }
  }
  const ofFormat = choices.filter(({ id }) => id === now.id);
  return [
    ...ofFormat.filter(({ fileType }) => fileType !== now.fileType),
    ...choices.filter(({ id }) => id !== now.id),
  ];
}

/**
 * Stops where the compiled files of the last commit are not what the choice of the caller writes, and
 * another choice of the project writes exactly those files. It compiles with the other choices only
 * where a file differs. A file that no commit holds says nothing, and so does one that no choice gives,
 * such as a file that a person edited and then committed.
 *
 * @param compile - How the caller compiles the project of the last commit.
 * @param now - The format and the file type that the caller goes by.
 * @param texts - The files that they compile the project of the last commit to.
 * @throws {@link OtherChoiceError} Which names the format and the type that wrote the files.
 */
export async function stopOnFilesOfOtherChoice(
  compile: CommittedCompile,
  now: Omit<Choice, 'file'>,
  texts: CompiledTexts,
): Promise<void> {
  const { last, output, compares = () => true } = compile;
  const held = (await filesBeside(last.dir, output, last.fileSystem)).promises;
  const heldText = async (file: string) =>
    (await isThere(held, file)) ? plainFile(await readTextAsync(held, file)) : undefined;
  // A file that only one of the two choices writes tells them apart too.
  async function areFrom(other: CompiledTexts): Promise<boolean> {
    for (const file of new Set([...texts.keys(), ...other.keys()])) {
      const text = compares(file) ? await heldText(file) : undefined;
      const written = other.get(file);
      const isSame =
        text === undefined
          ? !compares(file) || texts.has(file)
          : written !== undefined && plainFile(written) === text;
      if (!isSame) {
        return false;
      }
    }
    return true;
  }
  if (await areFrom(texts)) {
    return;
  }
  const read: ReadDocuments = new Map();
  for (const { file, name, fileType } of await otherChoices(last, now)) {
    const other = await filesOfChoice(compile, { format: file, fileType }, read);
    if (other !== undefined && (await areFrom(other))) {
      throw new OtherChoiceError(
        `At the last commit, the compiled files are what the format "${name}" writes for ${bothNames(fileType)}, and not what "${now.name}" writes for ${bothNames(now.fileType)}.`,
        'files',
        now,
        { name, fileType },
      );
    }
  }
}

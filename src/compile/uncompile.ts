/**
 * The uncompile's change set: the changes to a project's compiled files, each brought back as an
 * edit to the item it came from. It compares three versions: the compile of the project as git
 * last committed it, each compiled file as the repository holds it now, and the project now. A
 * change to an item's title or text runs back through the text steps onto the item as it was
 * committed, and merges with the project's own changes since. What a change did not touch stays
 * as the project holds it. A change that cannot map back says why.
 */
import * as path from 'pathe';
import { holdingBinders } from '../project/held-index.ts';
import { stopOnPassingContents } from './compared-files.ts';
import type { FileMove } from '../git/file-likeness.ts';
import { classifyFolder } from '../markdown/classify-folder.ts';
import type { FolderClassification } from '../markdown/classify-folder.ts';
import type { LinkPlan } from '../markdown/kept-links.ts';
import { isNoteWithNoPlace } from '../markdown/end-notes.ts';
import { styleRoles } from '../markdown/style-mapping.ts';
import type { StyleRoles } from '../markdown/style-mapping.ts';
import { isFolderThere } from '../project/file-reads.ts';
import { readOnce } from '../project/model.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { goneFile, movedItems } from './moved-files.ts';
import type { MarkedFile } from './compile-files.ts';
import { emptySet, heldItems, newFilesOf } from './change-set.ts';
import type { ChangeSet, NewFile } from './change-set.ts';
import { ownTexts } from './tool-words.ts';
import { fileChanges } from './file-changes.ts';
import { astrayParts } from './astray-words.ts';
import type { FileAfter } from './astray-words.ts';
import { askedNow } from './asked-now.ts';
import { newItemIds } from './new-item-ids.ts';
import { withNewItems } from './new-item-links.ts';
import type { FileHeadings } from './heading-rules.ts';
import { FileLinks } from './page-links.ts';
import { plainFile } from './plain-file.ts';
import { newFileLinks, pageMap } from './uncompile-links.ts';
import type { FileSides, HeldParts, PartTexts, TakenBefore } from './other-halves.ts';
import { committedOf, compiledFiles, ordered } from './recompile.ts';
import type { Committed, UncompileOptions } from './recompile.ts';
import { settledFile } from './tried-fixes.ts';
import type { TriesFile } from './tried-fixes.ts';
import { NOTHING_APART } from './refused-moves.ts';
import { styleAnswered } from '../markdown/style-fits.ts';
import { PlainTexts } from './stray-words.ts';
import { heldComments } from './held-comments.ts';
import { withCommentsSettled } from './moved-comments.ts';
import { wholeMoves } from './whole-moves.ts';
import { withWordLinksSettled, wordLinkPlan, wordModel } from './word-link-set.ts';
import type { WordModel } from './word-link-set.ts';
import { withPartedBreaks } from './file-sections.ts';
import {
  hasPartedBreaks,
  PARTED_BREAK,
  withLineBreaks,
  withSectionsApart,
} from './section-breaks.ts';
import { HARD_BREAK } from './section-layout.ts';
import { withLinesNamed } from './line-gaps.ts';
import { BoundText } from '../rtf/bound-text.ts';
import { inRun } from '../markdown/run-reads.ts';
import { unreadable } from '../project/files.ts';
import { baseOf } from './settled-input.ts';
import { withUnknownLevels } from './unknown-levels.ts';
import type { UncompileInput } from './uncompile-input.ts';
import { otherFiles, thereFile } from './there-files.ts';
import type { ThereFile } from './there-files.ts';

export type { UncompileOptions } from './recompile.ts';

/**
 * The committed project with each document read once. Each check of a change compiles it again, and
 * nothing changes it.
 */
const readingOnce = (committed: ScrivenerModel): ScrivenerModel => ({
  ...committed,
  documents: readOnce(committed.documents),
});

/** The text of each new file, by its path. */
async function textsOf(
  { read }: UncompileInput,
  came: readonly NewFile[],
): Promise<Map<string, string>> {
  const texts = new Map<string, string>();
  for (const { file } of came) {
    texts.set(file, plainFile((await read(file)) ?? ''));
  }
  return texts;
}

/** What the halves of the moves are read from, beside the texts of the files that are there. */
async function movesFrom(
  input: UncompileInput,
  written: readonly MarkedFile[],
  came: readonly NewFile[],
  files: PartTexts['files'],
): Promise<PartTexts> {
  return {
    files,
    written: new Map(written.map(({ name, marked }) => [name, marked.text])),
    came: await textsOf(input, came),
    leftFiles: new Set(input.leftFiles),
    freshFiles: new Set(input.freshFiles),
    leftTies: new Set(input.leftTies),
    leftTexts: input.leftTexts ?? new Map(),
    twoChanges: input.twoChanges ?? [],
    plain: new PlainTexts(),
  };
}

/** The compile at the last commit, with the files that it wrote and that the repository holds. */
interface ReadFiles {
  committed: Committed;
  files: MarkedFile[];
  there: ThereFile[];
}

/**
 * The compile that the files are read against. Where the project has Convert links off and a file
 * has a link of its own, that is a compile which converts links (see `wordLinkPlan`).
 */
async function linkedFiles(
  read: ReadFiles,
  words: WordModel | undefined,
  input: UncompileInput,
  options: UncompileOptions,
): Promise<ReadFiles & { plan?: LinkPlan }> {
  if (words === undefined) {
    return read;
  }
  const { output } = input;
  const { field } = read.committed;
  const compile = async (model: ScrivenerModel) => {
    const files = await compiledFiles(model, output, field, options);
    return files.map(({ name, marked }) => ({ name, text: marked.text }));
  };
  const said = read.there.map(({ file, now, piped, markdown, rewritten }) => ({
    name: file.name,
    now,
    piped,
    markdown,
    isRewritten: rewritten !== undefined,
  }));
  const { converts, ...plan } = await wordLinkPlan(words, said, compile);
  if (!converts) {
    return { ...read, committed: { ...read.committed, isNumbered: true }, plan };
  }
  const committed = { ...(await committedOf(plan.model, output, options)), isNumbered: true };
  const files = await compiledFiles(plan.model, output, field, options, committed.state);
  const there = read.there.map(({ file, now, text, rewritten }) =>
    thereFile(
      files.find(({ name }) => name === file.name)!,
      now,
      text,
      input,
      rewritten,
    ),
  );
  return { committed, files, there, plan };
}

/**
 * The change set of a project's compiled files: each change to a file since the compile of the
 * project as git last committed it, with the edit it gives its item. A change to an item's title
 * or text runs back through the text steps, onto the item as it was committed, and merges with the
 * project's text now. A change in the layout's text, one whose item compiles to other text with
 * the change brought back, and one that the item's text cannot take, cannot map back, and says
 * why. A new heading makes a new document where the compile writes a new item's title as that
 * heading (see `newDocuments`). A file that git shows as moved gives the items that the project
 * now compiles to it the TargetFile of its new path, and its changes come back as any file's do.
 * The move of the one file of a compile to one file is a change to the output path, which cannot
 * map back. Each new Markdown file in the output folder comes classified by the ingest's rules,
 * for the ingest. A file that went moves the items that the project now compiles to it to the
 * Trash, unless a new file may be it, where it cannot map back and its
 * items stay. The uncompile never deletes an item. A section whose whole compiled text went, title
 * and text, is a tie: a move of its item to the Trash and its Include in Compile turned off each
 * compile to the file, and the change set offers both. The project as committed compiles to many
 * files where it has a TargetFile field, whose values name them, and else to one. Each file's
 * changes are those that the base, the file as the whole compile wrote it, does not make
 * too, so a step after Write, such as a formatter, gives no changes. Where a person changed a block
 * that such a step rewrote, only the person's words come back. Words that both changed stay out,
 * unless `takeWords` holds them. Without a base, the base is Write's own text.
 *
 * @param given - The project as git last committed it, the project now, where the compile writes,
 *   the compiled files as the repository holds them now, the files that moved, and the base.
 * @param options - The compile's options, as `project compile` takes them.
 * @returns Each file's changes, each item's edit, the new documents, and the files that moved,
 *   came and went.
 * @throws {@link UnsupportedError} When the contents can change with no change to the project, as
 *   `stopOnPassingContents` says.
 * @throws Error What stopped a read of a file, as the files or `read` give it.
 * @example
 * ```ts
 * const set = await uncompile({ committed, project, output: 'docs', read });
 * ```
 */
export async function uncompile(
  given: UncompileInput,
  options: UncompileOptions = {},
): Promise<ChangeSet> {
  const binders = [given.committed, given.project].map(({ project }) => project.binder);
  return await inRun(() =>
    holdingBinders(binders, async () =>
      withUnknownLevels(await changeSetOf(given, options, given.committed), given.project),
    ),
  );
}

/** Stops where a new file of the output folder is not in UTF-8, as the read of a compiled one does. */
function refuseUnread(output: string, { unread = [] }: Pick<FolderClassification, 'unread'>): void {
  for (const { file, why } of unread) {
    throw unreadable(path.join(output, file), why);
  }
}

/** The input, where both projects compile with their sections apart. */
const withModelsApart = (given: UncompileInput): UncompileInput => ({
  ...given,
  committed: withSectionsApart(readingOnce(given.committed)),
  project: withSectionsApart(given.project),
});

/** The files now, and as the compile at the last commit has them. */
const askedOf = (sides: readonly [string, FileSides][]) => ({
  texts: new Map(sides.map(([file, { now }]) => [file, now])),
  compiled: new Map(sides.map(([file, { was }]) => [file, was])),
});

/** The input, where each file has its sections apart as the compile at the last commit has them. */
function withFilesApart(input: UncompileInput, written: readonly MarkedFile[]): UncompileInput {
  const { read, base, moved = [] } = input;
  const wrote = new Map(written.map(({ name, marked }) => [name, marked]));
  const from = new Map(moved.map((each) => [each.to, each.from]));
  const parted = (file: string, text: string | undefined) => {
    const marked = wrote.get(from.get(file) ?? file);
    return text === undefined || marked === undefined
      ? text
      : withPartedBreaks(marked, plainFile(text));
  };
  return {
    ...input,
    read: async (file) => parted(file, await read(file)),
    ...(base === undefined ? {} : { base: (file) => parted(file, base(file)) }),
  };
}

/** A compiled file as the compile writes it, with its line breaks between sections. */
const asWritten = (file: MarkedFile): MarkedFile => ({
  ...file,
  marked: new BoundText(withLineBreaks(file.marked), file.marked.marks),
});

/** A compiled file that moved, with the items that take its new path. */
async function movedFile(
  { from, to }: FileMove,
  project: ScrivenerModel,
  field: string | undefined,
  output: string,
  held: (name: string) => Parameters<typeof movedItems>[2],
): Promise<ChangeSet['moved'][number]> {
  return field === undefined
    ? { from, to, items: [], noMapBack: [{ reason: 'output-moved' }] }
    : { from, to, items: await movedItems(project, field, held(from), path.relative(output, to)) };
}

/**
 * The classification of new files whose footnotes at the end are apart from their sections, with each
 * file read again as it stands where a footnote in it can only come in as raw markup. Raw markup
 * stands in the text of a section.
 */
async function withNotesInPlace(
  apart: FolderClassification,
  project: ScrivenerModel,
  output: string,
  roles: StyleRoles,
  old: ReadonlySet<string>,
): Promise<FolderClassification> {
  const plain = apart.files.filter(({ constructs }) => !constructs.some(isNoteWithNoPlace));
  if (plain.length === apart.files.length) {
    return apart;
  }
  const known = new Set([...old, ...plain.map(({ file }) => path.join(output, file))]);
  const again = await classifyFolder(project, output, roles, { addsStyles: false, known });
  const inPlace = new Map(again.files.map((each) => [each.file, each]));
  return { ...apart, files: apart.files.map((each) => inPlace.get(each.file) ?? each) };
}

/**
 * The Markdown files of the output folder that are none of the `known` ones, and that no tool makes
 * after Write.
 */
async function cameFiles(
  { committed, project, output, read, made = [] }: UncompileInput,
  known: readonly string[],
): Promise<NewFile[]> {
  if (!(await isFolderThere(project.project.files.promises, output))) {
    return [];
  }
  const roles = styleRoles(project.project);
  const old = new Set([...known, ...made]);
  const apart = await classifyFolder(project, output, roles, {
    notesApart: true,
    addsStyles: false,
    known: old,
  });
  refuseUnread(output, apart);
  const classified = await withNotesInPlace(apart, project, output, roles, old);
  const texts = await Promise.all(
    classified.files.map(async ({ file }) => (await read(path.join(output, file))) ?? ''),
  );
  const newIds = newItemIds(committed.project.binder, project.project.binder);
  return newFilesOf(output, classified, texts, newIds);
}

/** Where the compiled files are now, and what the items of each become. */
interface FilesNow {
  /** The path now of each file that moved. */
  movedTo: ReadonlyMap<string, string>;
  /** The items that the project compiles to a file. */
  held: (name: string) => string[];
  field: string | undefined;
  /** Whether a file that is not there can be a new file. */
  isUnsure: (file: string) => boolean;
}

/** The compiled files that are there. Those that moved or went come into the change set. */
async function filesThere(
  input: UncompileInput,
  set: ChangeSet,
  written: readonly MarkedFile[],
  { movedTo, held, field, isUnsure }: FilesNow,
): Promise<ThereFile[]> {
  const { project, output } = input;
  const found: ThereFile[] = [];
  for (const file of written) {
    const now = movedTo.get(file.name) ?? file.name;
    const text = await input.read(now);
    if (text === undefined) {
      set.gone.push(goneFile(file.name, held(file.name), field, isUnsure(file.name)));
      continue;
    }
    if (now !== file.name) {
      set.moved.push(await movedFile({ from: file.name, to: now }, project, field, output, held));
    }
    found.push(thereFile(file, now, plainFile(text), input));
  }
  return found;
}

/** The items that a compiled file holds, where the project compiles to it. */
function heldIn(files: readonly MarkedFile[], name: string): string[] {
  const found = files.find((file) => file.name === name);
  return found === undefined ? [] : heldItems(found.marked);
}

/** Each file that is there, with what the project compiles to it before and after the changes. */
function filesAfter(
  there: readonly ThereFile[],
  sides: readonly [string, FileSides][],
  ours: readonly MarkedFile[],
  after: readonly MarkedFile[],
): FileAfter[] {
  return sides.flatMap(([file, { now }], at) => {
    const { name, marked } = there[at]!.file;
    const [before, made] = [ours, after].map((all) =>
      all.find((each) => each.name === name || each.name === file),
    );
    return before === undefined || made === undefined
      ? []
      : [{ file, was: marked, text: now, before: before.marked, after: made.marked }];
  });
}

/** What the person says of the headings of a file, with the answers of one try. */
const headingsOf = (
  { headingAnswers = [] }: Pick<UncompileInput, 'headingAnswers'>,
  file: string,
  answers: FileHeadings['answers'],
  trial: FileHeadings['trial'],
): FileHeadings => ({ file, answers: [...answers, ...headingAnswers], trial });

/** Names each place where the compile of the project with the changes has other empty lines than a file. */
function nameLines(
  set: ChangeSet,
  { namesLines = true }: Pick<UncompileInput, 'namesLines'>,
  compiled: readonly FileAfter[],
): void {
  if (!namesLines) {
    return;
  }
  const byFile = new Map(compiled.map((each) => [each.file, each]));
  set.files = set.files.map(({ file, changes }) => {
    const found = byFile.get(file);
    if (found === undefined) {
      return { file, changes };
    }
    const before = withLineBreaks(found.before);
    const after = withLineBreaks(found.after);
    const text = hasPartedBreaks(found.was)
      ? found.text.replaceAll(PARTED_BREAK, HARD_BREAK)
      : found.text;
    return { file, changes: withLinesNamed(changes, { text, before, after }) };
  });
}

/**
 * The change set, as `uncompile` gives it.
 *
 * @param lastCommit - The project at the last commit, where `given` starts from its settled changes.
 */
async function changeSetOf(
  given: UncompileInput,
  options: UncompileOptions,
  lastCommit: ScrivenerModel,
  before?: TakenBefore,
): Promise<ChangeSet> {
  const parted = withModelsApart(given);
  const { output, project } = parted;
  [parted.committed, project].forEach((model) => stopOnPassingContents(model, options.group));
  const words = await wordModel(parted.committed);
  const last = await committedOf(words?.model ?? parted.committed, output, options);
  const { field, state } = last;
  const set = emptySet();
  const written = await compiledFiles(last.model, output, field, options, state);
  const compileOf = (model: ScrivenerModel) =>
    compiledFiles(ordered(last, model), output, field, last.options);
  const ours = await compileOf(project);
  const input = withFilesApart(parted, written);
  const base =
    before !== undefined ? undefined : await baseOf(input, words, { last, written, ours }, options);
  if (base !== undefined) {
    return await changeSetOf(base.input, options, lastCommit, base.before);
  }
  const held = (name: string) => heldIn(ours, name);
  const { unsure = [] } = input;
  const mayHaveMoved = new Set(unsure.flatMap(({ from }) => from));
  const movedTo = new Map((input.moved ?? []).map(({ from, to }) => [from, to]));
  const known = [...[...written, ...ours].map(({ name }) => name), ...movedTo.values()];
  const came = field === undefined ? [] : await cameFiles(input, known);
  const isUnsure = (file: string) => came.length > 0 || mayHaveMoved.has(file);
  set.newFiles = came.filter(({ file }) => !unsure.some(({ to }) => to === file));
  const readFiles = await filesThere(input, set, written, { movedTo, held, field, isUnsure });
  const { committed, files, there, plan } = await linkedFiles(
    { committed: last, files: written, there: readFiles },
    words,
    input,
    options,
  );
  const newIds = newItemIds(committed.model.project.binder, project.project.binder);
  const own = ownTexts(there, committed.styles);
  const texts = new Map(there.map(({ file }, at) => [file.name, own[at]!.markdown]));
  const newFiles = input.keepsAddresses ? [] : set.newFiles;
  const map = await pageMap(committed, input, files, { movedTo, came, newFiles, texts });
  const linksOf = (name: string, now: string) =>
    committed.model.settings.text.convertLinks
      ? new FileLinks(map, { name, now }, input.linkAnswers ?? [])
      : undefined;
  const sides = there.map(({ now, marked }, at): [string, FileSides] => {
    const { markdown, whole } = own[at]!;
    return [now, { was: marked.text, now: markdown, whole }];
  });
  const partTexts = { ...(await movesFrom(input, files, came, new Map(sides))), before };
  const { twoChanges } = partTexts;
  const everyFile = otherFiles(there, own);
  const after: { last: FileAfter[] } = { last: [] };
  const compiledAfter = async (model: ScrivenerModel) =>
    (after.last = filesAfter(there, sides, ours, await compileOf(model)));
  const run = async (found: ChangeSet, stay: HeldParts) => {
    after.last = [];
    for (const [at, { file, now, notes }] of there.entries()) {
      const links = linksOf(file.name, now);
      const script = input.writeScript;
      const sections = input.sectionAnswers ?? [];
      const apart = { ...NOTHING_APART, twoChanges, held: stay };
      const fits = styleAnswered(committed.fits, now, input.styleAnswers ?? []);
      const tries: TriesFile = async (into, { answers, trial }) => {
        const headings = headingsOf(input, now, answers, trial);
        const others = everyFile.toSpliced(at, 1);
        const whole = { ...own[at]!, now, notes, links, headings, sections, others, script };
        await fileChanges({ ...committed, fits, newIds }, project, file, whole, into, apart);
      };
      await settledFile(found, now, own[at]!.markdown, tries);
    }
    await newFileLinks(found, input, plan ? () => undefined : linksOf);
  };
  const made = await withNewItems(map, partTexts, input.linkAnswers ?? [], () =>
    wholeMoves(set, project, partTexts, run, {
      comments: (found) => heldComments(found, input, partTexts),
      astray: (found) => astrayParts(found, project, committed.model, compiledAfter),
    }),
  );
  const linked = plan ? await withWordLinksSettled(made, words!, plan, project, input) : made;
  const found = await withCommentsSettled(linked, input, partTexts);
  const now = await askedNow(found, lastCommit, project, askedOf(sides));
  nameLines(found, input, after.last);
  return { ...found, was: files.map(asWritten), now };
}

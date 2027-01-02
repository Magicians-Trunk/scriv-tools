/**
 * The new Markdown files of the uncompile's change set, taken in by the ingest under the Draft
 * folder, as the direct edit takes them.
 */
import type { FoundFormat } from './compile-format.ts';
import type { ItemEdit } from '../edit/editable.ts';
import { addedStyles, rawStyled } from '../markdown/added-styles.ts';
import { rawStyleOf } from '../markdown/classify-constructs.ts';
import { heldNames } from '../markdown/ignored-files.ts';
import { writingOf } from '../markdown/compile-writing.ts';
import { forFirstFiles, withFirstFiles } from '../markdown/first-files.ts';
import { heldItems } from '../markdown/held-items.ts';
import { intakeOf } from '../markdown/ingest.ts';
import type { SharedIntake } from '../markdown/intake-files.ts';
import { needsRawStyle, rawStyleLine } from '../markdown/raw-style.ts';
import type { AddedRawStyle } from '../markdown/raw-style.ts';
import type { StyleRoles } from '../markdown/style-mapping.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { flatten } from '../project/project.ts';
import { PlainLooks } from '../rtf/plain-look.ts';
import type { NewFile } from './change-set.ts';
import { withLinkedEdits } from './comment-lines.ts';
import { joinedFormats } from './joined-formats.ts';
import { missingPictures } from './missing-pictures.ts';
import { reasonText } from './reason-text.ts';
import { targetFileField } from './target-file.ts';

/** What the ingest of the new files comes to. */
export interface NewFilesIn {
  /** The edits that give the new items their text, for `applyEdits`. */
  edits: ItemEdit[];
  /** The project's own compile formats that the edits change, to save with them. */
  formats?: FoundFormat[];
  /** The IDs of the new items that name each file that came in, by the file's path as listed. */
  made: Map<string, string[]>;
  /** The raw markup style that the format gets for what has no other place in the project. */
  rawStyle?: AddedRawStyle;
  /**
   * What to know of each compile format, in words: one that cannot take a new code language's style, and
   * the one that the first files of a blank project change.
   */
  passedOver: string[];
  /** Each picture of the files that came in whose own file can't be read, in words. */
  pictures: string[];
  /** Each new file that could not come in, with why, in words. Its items are not in the binder. */
  problems: {
    /** The new file's path, as the change set lists it. */
    file: string;
    /** Why the file could not come in, in words. */
    problems: string[];
  }[];
}

/** The ID of each item with a value in the field that names the files. */
const namedIn = (
  { binder }: Pick<ScrivenerModel['project'], 'binder'>,
  field: string | undefined,
) =>
  flatten(binder)
    .filter(({ metadata }) => field !== undefined && metadata?.custom[field])
    .map(({ id }) => id);

/** What to know of the new files that came in, and of the compile formats that they change, in words. */
export const newFileLines = ({ passedOver, rawStyle, pictures }: NewFilesIn): string[] => [
  ...passedOver,
  ...(rawStyle ? [rawStyleLine(rawStyle)] : []),
  ...pictures,
];

/** What the ingest comes to before any file comes in. */
const nothingIn = (): NewFilesIn => ({
  edits: [],
  made: new Map(),
  passedOver: [],
  pictures: [],
  problems: [],
});

/** Why a new file stays out before any read of it, in words. */
const outBefore = ({ unsureLinks = [], noMapBack = [] }: NewFile): string[] =>
  [...unsureLinks.map((link) => ({ reason: 'unsure-link' as const, ...link })), ...noMapBack].map(
    reasonText,
  );

/**
 * Takes each new Markdown file of the change set in under the Draft folder, last, in the change
 * set's order. Each file's items come in in the file's own order, each with the file's path from
 * the output folder as its TargetFile, and each section and construct as the file's classification
 * gives it. The format gets a raw markup style where it has none and a file needs one. A file that
 * cannot come in changes nothing, and the others still come in. The project and `roles` change in one
 * step once every read ends, so a read that fails takes no file in.
 *
 * @param model - The project now, with its compile format, as the uncompile read it. Its binder
 *   then holds the new items, and its stylesheet the styles that they take.
 * @param files - The new files, as the change set lists them.
 * @param output - The output folder, which the files' paths start from.
 * @param roles - Which style means what, as the ingest reads Markdown.
 * @returns The edits, the formats that they change, and each file that could not come in.
 * @throws Error What stopped a read of a file.
 */
export async function ingestNewFiles(
  model: ScrivenerModel,
  files: readonly NewFile[],
  output: string,
  roles: StyleRoles,
): Promise<NewFilesIn> {
  const { project } = model;
  const first = await forFirstFiles(model);
  // The files go into a project of the call's own, until nothing more is to read.
  const trial = {
    ...first.model,
    project: { ...project, binder: structuredClone(project.binder), styles: [...project.styles] },
  };
  const trialRoles = { ...roles };
  const draft = trial.project.binder.find(({ type }) => type === 'DraftFolder')!;
  const field = targetFileField(project);
  const given = rawStyleOf(trial);
  const classification = {
    files: files.filter((each) => outBefore(each).length === 0).map(({ classified }) => classified),
    ...(given === undefined ? {} : { rawStyle: given }),
  };
  const writing = await writingOf(trial);
  const needing = classification.files.filter((each) => needsRawStyle(each, given, writing));
  const styled = await rawStyled(trial, classification, needing);
  const {
    model: reading,
    classification: read,
    ...added
  } = typeof styled === 'string' ? { model: trial, classification } : styled;
  const readable = new Map(read.files.map((each) => [each.file, each]));
  const taken = nothingIn();
  const formats: FoundFormat[] = [];
  let shared: SharedIntake | undefined;
  for (const each of files) {
    const { file, classified, items, links = [] } = each;
    const lacks =
      typeof styled === 'string' && needing.includes(classified)
        ? [`${classified.file}: ${styled}`]
        : [];
    const problems = [...outBefore(each), ...lacks];
    if (problems.length > 0) {
      taken.problems.push({ file, problems });
      continue;
    }
    const source = {
      classification: { ...read, files: [readable.get(classified.file)!] },
      model: reading,
      folder: output,
    };
    // Each new file is one that the compile does not write, so one compile says it for them all.
    shared ??= {
      held: await heldNames(source, field),
      items: heldItems(trial.project, field),
      looks: new PlainLooks(trial.project, trial.documents.promises),
    };
    const own = { ...shared, links, ids: items };
    const had = new Set(namedIn(trial.project, field));
    const ingested = await intakeOf(trial, draft, file, trialRoles, own, field, source);
    if (ingested.problems.length > 0) {
      taken.problems.push({ file, problems: ingested.problems });
      continue;
    }
    const named = namedIn(trial.project, field);
    taken.made.set(
      file,
      named.filter((id) => !had.has(id)),
    );
    taken.edits.push(...withLinkedEdits(ingested.edits, each.comments ?? []));
    taken.pictures.push(
      ...(await missingPictures(project.files.promises, output, classified.file)),
    );
    taken.passedOver.push(...(ingested.passedOver ?? []));
    formats.push(...(ingested.formats ?? []));
  }
  Object.assign(project, { binder: trial.project.binder, styles: trial.project.styles });
  Object.assign(roles, trialRoles);
  // The format gets the style only with a file that needs it.
  const isUsed = files.some(
    ({ file, classified }) => taken.made.has(file) && needing.includes(classified),
  );
  const styles = addedStyles({ formats: joinedFormats(formats) }, isUsed ? added : {}, {
    model: reading,
  });
  return withFirstFiles(project, { ...taken, ...styles }, first.format);
}

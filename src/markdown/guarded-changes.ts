/** The changes of the files that items already hold, as an ingest takes them from the uncompile. */
import * as path from 'pathe';
import type { ChangeSet } from '../compile/change-set.ts';
import { uncompile } from '../compile/uncompile.ts';
import { keepingComments } from './comment-guard.ts';
import { keepingWords } from './word-guard.ts';
import { givingBack } from './given-back.ts';
import { withWrittenTitles } from './written-titles.ts';
import { withLinksTo } from '../compile/new-item-links.ts';
import type { FolderLinks } from './folder-links.ts';
import { flatten } from '../project/project.ts';
import type { ClassifiedSource } from './classified-source.ts';
import type { HeldFiles } from './held-files.ts';
import type { IngestSettings } from './ingest-settings.ts';
import type { Intake } from './intake-files.ts';
import type { NewComments, NewTexts } from './new-file-comments.ts';

/**
 * The uncompile's changes to the files that items already hold, with the project now as its base:
 * its compile, against each changed file. Every other file that the compile writes reads as the
 * compile writes it, so it changes nothing. The new files are the intake's own.
 */
async function uncompiledOf(
  root: string,
  { model }: ClassifiedSource,
  { changed, compiled, leftTexts }: HeldFiles,
  newTexts: NewTexts,
): Promise<ChangeSet> {
  const read = async (file: string) => changed.get(file) ?? compiled.get(file);
  const files = { output: root, read, leftTexts, keepsAddresses: true };
  return await uncompile({ committed: model, project: model, ...files, newTexts });
}

/** What an intake does with a file that the project compiles and that changed, by the setting. */
const CHANGED_FILE = { update: uncompiledOf } satisfies Record<
  IngestSettings['changedFile'],
  unknown
>;

/** What the changes of the files that items already hold read of the new files. */
export interface NewFilesRead {
  newTexts: NewTexts;
  /** Reads the links between the files of the folder, where the compile writes links. */
  links: () => Promise<FolderLinks | undefined>;
}

/** What the uncompile's changes come to, once the guards took out what stays out. */
interface GuardedChanges {
  set: ChangeSet;
  /** The comments that go into each new file. */
  comments: NewComments;
  /** Why changes stay out, in words. */
  left: string[];
  /** Each link of the changes to a file of the folder that stays an address, in words, with why. */
  linksPlain: string[];
  /** Each file as the project compiles it with the changes, by its full path. */
  compiled: ReadonlyMap<string, string>;
}

/**
 * The uncompile's changes to the files that items already hold, each title with its placeholders as
 * written, without those of each file whose words they would change otherwise, or that the project
 * would compile otherwise. Each such file comes with why its changes stay out.
 */
export async function guardedChanges(
  { model, root, field }: Intake,
  classified: ClassifiedSource,
  again: HeldFiles,
  settings: IngestSettings,
  { newTexts, links }: NewFilesRead,
): Promise<GuardedChanges> {
  const uncompiled = await CHANGED_FILE[settings.changedFile](root, classified, again, newTexts);
  const items = new Map(flatten(model.project.binder).map((item) => [item.id, item]));
  const set = withWrittenTitles(uncompiled, items, again.titles);
  // The uncompile adds the styles of new text to the project that it read, not to this one.
  const { styles } = classified.model.project;
  const { format } = classified.model;
  const reading = { ...model, format, project: { ...model.project, styles } };
  const words = await keepingWords(reading, set, again, root);
  const given = await givingBack(classified.model, words.set, again, root, field!);
  const kept = keepingComments(set, given.set, root);
  const comments = new Map(
    kept.set.newFiles.map(({ file, comments: placed = [] }) => [path.relative(root, file), placed]),
  );
  // The intake makes the items of the new files, so the links to them go in after the guards.
  const folder = await links();
  const linksPlain: string[] = [];
  const linked = withLinksTo(kept.set, (file, address, text) =>
    folder?.itemOf(path.relative(root, file), address, text, linksPlain),
  );
  return {
    set: { ...linked, newFiles: [] },
    comments,
    left: [...words.left, ...given.left, ...kept.left],
    linksPlain: [...new Set(linksPlain)],
    compiled: given.compiled,
  };
}

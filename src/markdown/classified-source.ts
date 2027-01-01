/** What an ingest takes a classified folder in by. */
import type { LookedThrough } from '../project/looking-through.ts';
import type { ScrivenerModel } from '../project/model.ts';
import type { FileMove } from '../git/file-likeness.ts';
import type { ClassifiedFile, FolderClassification } from './classify-folder.ts';
import { writingOf } from './compile-writing.ts';
import type { CompileWriting } from './compile-writing.ts';
import type { LinkAsking } from './link-questions.ts';
import type { ReadingAsking } from './unsure-files.ts';
import type { BinderItem } from '../binder/binder-item.ts';

/** A classification, and the model that read the files for it, whose compile it runs back. */
export interface ClassifiedSource extends LinkAsking, ReadingAsking, LookedThrough {
  /** The folder or file, classified, as `classifyFolder` gives it. */
  classification: FolderClassification;
  /** The model that `classifyFolder` read it with: the project now, with its compile format. */
  model: ScrivenerModel;
  /**
   * The paths, from the folder, of the files that the model's compile writes now, as `heldNames`
   * gives them. The intake compiles the project for them without it.
   */
  held?: ReadonlySet<string>;
  /**
   * The folder that the paths of the files start from, as `classifyFolder` took it. The folder or
   * file that the intake takes in by default. A file in the folder that comes in on its own takes
   * its path from the folder.
   */
  folder?: string;
  /**
   * The item that keeps each path in the custom field, by the path. A file that the compile does
   * not write goes to the item that keeps its path. Without it, such a file becomes a new item.
   */
  tied?: ReadonlyMap<string, BinderItem>;
  /**
   * The files that moved since the last commit, by their paths from the folder, whose items have
   * their new paths. A link that a file still holds by an old path is no change to it.
   */
  moved?: readonly FileMove[];
  /** The items that the record proves an ingest made, with nothing that wrote their text since, by ID. */
  made?: ReadonlySet<string>;
}

/** What the rules make of a file, and how the compile writes the text that comes in. */
export interface AppliedRules {
  classified: ClassifiedFile;
  rawStyle: string | undefined;
  writing: CompileWriting;
}

/** What the rules make of each file of a classification, by its path. */
export async function rulesOf({
  classification: { files, rawStyle },
  model,
}: ClassifiedSource): Promise<Map<string, AppliedRules>> {
  const writing = await writingOf(model);
  return new Map(files.map((classified) => [classified.file, { classified, rawStyle, writing }]));
}

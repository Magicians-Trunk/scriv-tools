/**
 * The first files of a blank project. They give its compile format the settings of a project from a
 * folder, so that the compile writes each file with the empty lines that it had.
 */
import * as path from 'pathe';
import { BINDER_FOLDERS } from '../binder/binder-item.ts';
import {
  FORMAT_EXTENSION,
  formatFiles,
  PROJECT_FORMATS,
  readFormatFile,
} from '../compile/compile-format.ts';
import type { FoundFormat } from '../compile/compile-format.ts';
import { compileFormat } from '../compile/compiled-format.ts';
import { readFormatDesign } from '../compile/format-design.ts';
import { formatChangesSince } from '../compare/format-since.ts';
import { blankTemplate } from '../project/blank/blank-template.ts';
import { keepLinesIn } from '../project/folder-lines.ts';
import { memoryFiles } from '../project/memory-files.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { flatten } from '../project/project.ts';
import type { Project } from '../project/project.ts';
import type { ClassifiedSource } from './classified-source.ts';
import type { Ingested } from './ingested.ts';

/** Whether an item of the project has a title of its own, or text. */
async function hasWords({ project, documents }: ScrivenerModel): Promise<boolean> {
  for (const { id, type, title } of flatten(project.binder)) {
    if (title && !BINDER_FOLDERS.has(type)) {
      return true;
    }
    const { paragraphs } = await documents.promises.text(id);
    if (paragraphs.some(({ content }) => content.length > 0)) {
      return true;
    }
  }
  return false;
}

/** Whether a format is as a new project has it, with an empty line between its sections. */
async function isAsNew(project: Project, format: FoundFormat): Promise<boolean> {
  const name = path.join(...PROJECT_FORMATS, `${format.name}${FORMAT_EXTENSION}`);
  const bytes = blankTemplate().files.get(name);
  if (bytes === undefined || readFormatDesign(format).textSeparators.between !== 'Double') {
    return false;
  }
  const { promises } = memoryFiles([[`/${name}`, bytes]]);
  return (await formatChangesSince(project, format, `/${name}`, promises)) === undefined;
}

/** A model for the files of an intake, and the format to save with them where they change it. */
interface FirstFiles {
  model: ScrivenerModel;
  format?: FoundFormat;
}

/**
 * The model that files come into a project by. Where no item has words and the format is as a new
 * project has it, its compile keeps the empty lines of the files, as `keepFileLines` sets it. Any
 * other model stays as it is. It changes nothing in the project.
 */
export async function forFirstFiles(model: ScrivenerModel): Promise<FirstFiles> {
  const { project, format } = model;
  if (!(await formatFiles(project)).includes(format.file) || (await hasWords(model))) {
    return { model };
  }
  const found = await readFormatFile(format.file, project.files.promises);
  if (!(await isAsNew(project, found))) {
    return { model };
  }
  keepLinesIn(project, found);
  const { removeSmartPunctuation, styles, textSeparators } = compileFormat(found, format.fileType);
  return {
    model: { ...model, format: { ...format, removeSmartPunctuation, styles, textSeparators } },
    format: found,
  };
}

/** What an intake comes to: the edits of its items, and the formats to save with them. */
type TakenIn = Pick<Ingested, 'edits' | 'formats'>;

/**
 * What an intake comes to, with the format that its first files change among the formats to save. A
 * format that the intake gave styles to keeps them. An intake that takes nothing in changes none.
 */
export function withFirstFiles<Taken extends TakenIn>(
  project: Project,
  taken: Taken,
  format: FoundFormat | undefined,
): Taken {
  if (format === undefined || taken.edits.length === 0) {
    return taken;
  }
  const { formats = [] } = taken;
  const changed = formats.find(({ file }) => file === format.file);
  if (changed === undefined) {
    return { ...taken, formats: [...formats, format] };
  }
  keepLinesIn(project, changed);
  return taken;
}

/** What `take` takes in of classified files, by the model and with the format of `forFirstFiles`. */
export async function takenAsFirst<Taken extends TakenIn>(
  project: Project,
  classified: ClassifiedSource,
  take: (given: ClassifiedSource) => Promise<Taken>,
): Promise<Taken> {
  const { model, format } = await forFirstFiles(classified.model);
  return withFirstFiles(project, await take({ ...classified, model }), format);
}

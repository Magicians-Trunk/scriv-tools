import type { TextInput } from '../document/document-text.ts';
import type { FileCalls } from '@magicians/filesystem/file-calls';
import type { UnlistedStyle } from '../document/unlisted-styles.ts';
import type { ImageSource } from '../document/image-source.ts';
import { findFormatFile } from '../compile/compile-format.ts';
import { formatRequest } from '../compile/format-request.ts';
import { compileFormat, fileTypeFor } from '../compile/compiled-format.ts';
import { fileTypeWarnings } from '../compile/file-type-warnings.ts';
import { unfenceForCompile } from '../compile/code-blocks-setting.ts';
import { settingSkipped, skipsPostProcessing } from '../compile/format-stops.ts';
import { LeftOut } from '../compile/left-out.ts';
import type { CompileWarning } from '../compile/compile-contents.ts';
import type { CompileOrder } from '../compile/compile-order.ts';
import type { CompileFormat } from '../compile/compile-format.ts';
import type { FormatRequest } from '../compile/format-request.ts';
import { compileFile, readAssignment, readSettings } from '../compile/compile-settings.ts';
import type { CompileSettings, FormatAssignment } from '../compile/compile-settings.ts';
import type { MarkdownStyle } from '../document/markdown-style.ts';
import { projectDocuments } from '../document/document.ts';
import type { DocumentPart, DocumentText, ProjectDocuments } from '../document/document.ts';
import { indexBinder } from './project.ts';
import { openProject } from './open-project.ts';
import { readFootnoteMarker } from './footnote-marker.ts';
import type { BinderIndex, Project } from './project.ts';
import { localLanguage } from '../xml/dates.ts';
import { newReplacer } from '../compile/replacements.ts';
import type { Replacement, Replacer } from '../compile/replacements.ts';

/**
 * A Scrivener project as the compile sees it: the binder (`project`), where its documents come
 * from, the project's compile settings, and the compile format. The compile reads nothing else,
 * so a changed model compiles as Scrivener would compile the changed project.
 */
export interface ScrivenerModel {
  /** The project, with its binder. */
  project: Project;
  /** Where its documents come from, as promises. */
  documents: ProjectDocuments;
  /** The project's compile settings. */
  settings: CompileSettings;
  /** The compile format. */
  format: CompileFormat;
  /** The project's layout for each section type, and front and back matter, for the format. */
  assignment: FormatAssignment;
  /** Where the image files are that its text names by path. The project's own files by default. */
  imageSource?: ImageSource | undefined;
  /**
   * The language and region of its compile, such as `fr-FR`, where the options of the compile give
   * none. The one that this program runs in without it.
   */
  language?: string | undefined;
  /** The order that the compile runs its steps in. Scrivener's order without it. */
  order?: CompileOrder | undefined;
  /**
   * The address that a compile to many files writes for a link from one file to another, in place of
   * the way between their paths, or none to write that way. An ingest gives it for the links that
   * go by the old path of a file that moved.
   */
  heldAddress?: ((from: string, to: string) => string | undefined) | undefined;
}

/**
 * A model whose compile writes lists and tables in a Markdown style. A setting that the style leaves
 * out stays as the model has it.
 */
export const withMarkdownStyle = <Model extends ScrivenerModel>(
  model: Model,
  style: MarkdownStyle | undefined,
): Model =>
  style === undefined
    ? model
    : { ...model, format: { ...model.format, markdown: { ...model.format.markdown, ...style } } };

/** A model as one compile reads it: with its binder indexed, and every replacement in order. */
export interface CompileInput extends ScrivenerModel {
  /** The binder, with its index as it was when the input came into being. */
  index: BinderIndex;
  /** The language and region of the dates and the number words, such as `en-US`. */
  language: string;
  /** The project's replacements, then the format's. */
  replacements: Replacement[];
  /** What runs the replacements, with the pattern of each one built once for the compile. */
  replace: Replacer;
  /** The settings and placeholders that the compile went on without. */
  leftOut: LeftOut;
  /**
   * The mark that the project gives to linked footnotes in its text, when Use footnote marker is on.
   * It reads the project's preferences once, at the first call.
   */
  footnoteMarker: () => Promise<string | undefined>;
  /** The compile marks each range of its text with the settings that shaped it. */
  keepsShapers?: true;
  /** Set where a section layout includes the item, so that text of the layout can follow the item's. */
  inLayout?: true;
  /** Takes each style that the text uses and the project's list of styles does not have. */
  unlistedStyles?: UnlistedStyle[];
  /** Takes the looks that the compile leaves out of a document of an item. */
  takeLooks?: NonNullable<TextInput['takeLooks']>;
  /** Hears of an item's line of hyphens that makes a heading of the text above it. */
  takeHyphenHeading?: NonNullable<TextInput['takeHyphenHeading']>;
}

/**
 * Reads a project, with its compile settings and format (a name, file name or path, or the last one
 * used when the caller gives none). The library reads its documents from the project's files when
 * it needs them. A format whose code blocks style has a code fence compiles with its code blocks
 * setting off. That setting puts a tab before the fence. Its file stays as it is. The compile skips
 * a format's post-processing, and warns that it does.
 *
 * @param input - The project, already open, or its `.scrivx` file or `.scriv` folder,
 *   which `openProject` reads.
 * @param format - The compile format: a name, file name or path, alone or with the file type to
 *   compile for. By default, the last one used, and the type that `usualFileType` gives.
 * @param onWarning - Hears when the compile takes a format's code blocks setting off, and when it
 *   skips the format's post-processing. It also hears what the Markdown of a file type leaves to
 *   another tool.
 * @param fileSystem - The file system to read the project from, when `input` is a path. The disk by
 *   default.
 * @returns The model.
 * @throws Error When the library cannot open the project, or cannot find the compile format.
 */
export async function readModel(
  input: string | Project,
  format?: string | FormatRequest,
  onWarning?: (warning: CompileWarning) => void,
  fileSystem?: FileCalls,
): Promise<ScrivenerModel> {
  const project = typeof input === 'string' ? await openProject(input, fileSystem) : input;
  const settings = readSettings(project);
  const chosen = await findFormatFile(project, format);
  const unfenced = unfenceForCompile(chosen);
  if (unfenced !== undefined) {
    onWarning?.({ message: unfenced });
  }
  if (skipsPostProcessing(chosen.model)) {
    onWarning?.(settingSkipped('processing/run', chosen.name));
  }
  const { fileType, isStopRead } = formatRequest(format);
  const type = fileTypeFor(project, chosen, fileType);
  const found = compileFormat(chosen, type, isStopRead);
  for (const warning of fileTypeWarnings(
    chosen.model,
    type,
    compileFile(project).projectSettings,
  )) {
    onWarning?.(warning);
  }
  return {
    project,
    documents: projectDocuments(project.dir, project.files),
    settings,
    format: found,
    assignment: readAssignment(project, found, type),
  };
}

/** The mark that a project gives to linked footnotes in its text, read once at the first call. */
function footnoteMarkerOf(project: Pick<Project, 'dir' | 'files'>) {
  let read: Promise<string | undefined> | undefined;
  return () => (read ??= readFootnoteMarker(project));
}

/**
 * The model as a compile reads it, the binder as it is now, and each document read once: the
 * compile reads an item's text for its section and again for its title, and its files do not
 * change while it runs.
 *
 * @param model - The model.
 * @param language - The language and region of the compile. The model's by default, or else the
 *   one that this program runs in.
 * @returns The input of the compile.
 */
export function compileInput(
  model: ScrivenerModel,
  language = model.language ?? localLanguage(),
): CompileInput {
  return {
    ...model,
    language,
    documents: readOnce(model.documents),
    index: indexBinder(model.project.binder),
    replacements: [...model.settings.replacements, ...model.format.replacements],
    replace: newReplacer(),
    leftOut: new LeftOut(),
    footnoteMarker: footnoteMarkerOf(model.project),
  };
}

/** What each read of one kind gave, and the reads that run, each by its place. */
interface Reads<T> {
  /** What each read that ended gave. */
  held: Map<string, T>;
  /** Each read that runs, which every call for its place waits for. */
  running: Map<string, Promise<T>>;
}

const noReads = <T>(): Reads<T> => ({ held: new Map(), running: new Map() });

/**
 * What the read of a place gave, or the read that runs for it, or else the one that `read` starts. A
 * read that fails holds nothing, so the next call reads again.
 */
function heldOrRead<T>(reads: Reads<T>, place: string, read: () => Promise<T>): T | Promise<T> {
  const { held, running } = reads;
  const found = held.get(place) ?? running.get(place);
  if (found !== undefined) {
    return found;
  }
  const started = read()
    .then((given) => {
      held.set(place, given);
      return given;
    })
    .finally(() => running.delete(place));
  running.set(place, started);
  return started;
}

/** The place of an item's text or notes, among the reads of one kind. */
const placeOf = (id: string, part: DocumentPart) => `${id}/${part}`;

/**
 * Documents that read each item's text, notes and synopsis once, and give the same after. They are
 * for reading only, while the files that they come from do not change.
 */
export function readOnce({ promises }: ProjectDocuments): CompileInput['documents'] {
  const texts = noReads<DocumentText>();
  const synopses = noReads<string>();
  return {
    promises: {
      text: async (id, part = 'content') =>
        await heldOrRead(texts, placeOf(id, part), () => promises.text(id, part)),
      synopsis: async (id) => await heldOrRead(synopses, id, () => promises.synopsis(id)),
    },
  };
}

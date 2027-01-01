/** Where a compile takes its order from: Scrivener's own, or that of a tool built on scriv-tools. */
import type { MarkdownStyle } from '../document/markdown-style.ts';
import type { FolderStyle } from '../markdown/folder-style.ts';
import type { CompileOptions, SuffixFiles } from './compile.ts';
import type { CompileOutput } from './compile-outputs.ts';
import type { WrittenFile } from './recompile.ts';
import type { FormatRequest } from './format-request.ts';
import type { ScrivenerModel } from '../project/model.ts';
import type { OrderedModel } from './item-compile.ts';
import type { ReadProject } from '../project/open-project.ts';
import type { Project } from '../project/project.ts';
import type { SourceSettings } from '../steps/source-settings.ts';
import type { FileIn } from '../uncompile/apply-uncompile.ts';
import type { TextRecords } from '../both-sides/text-records.ts';
import type { UpdatedFile } from './updated-files.ts';

/** What the whole compile of the project as committed wrote, with each tool that runs after Write. */
export interface WholeCompile {
  /** The text of each compiled file, by its path as the compile names it. */
  texts: ReadonlyMap<string, string>;
  /** The text of each Markdown file that the tools made besides, by its path in the output folder. */
  made: ReadonlyMap<string, string>;
  /** The full path of the script in Write's place, if there is one, for the words of a change. */
  writeScript?: string;
}

/**
 * Whether a command may write a file of its compile. A file that it may not write stays as it is.
 * `all` names each file of the compile.
 */
export type MayWrite = (file: CompileOutput, all: readonly string[]) => Promise<boolean>;

/** Writes a file of a compile, and says whether it did. `all` names each file of the compile. */
export type WriteOne = (file: CompileOutput, all: readonly string[]) => Promise<boolean>;

/** What a compile compiles to. */
export interface CompileTarget {
  /** The file or the folder that `--output` names, or none for a compile to stdout. */
  output?: string;
  /** The ID of the custom field whose values name the files. With none, the compile makes one file. */
  field?: string;
  /** The command writes no file: a compile to stdout, `--dry-run` or `--check`. */
  writesNothing: boolean;
  /**
   * Writes a file of the compile to its place, and says whether it did. It leaves a file that the order
   * does not let it write (see: `OrderReader.mayWrite`), and one that the system refuses, which the
   * command names at its end. A target that writes nothing has none.
   */
  write?: WriteOne;
}

/** A compile whose order runs tools around it. */
export interface ToolCompile {
  /** The model as the tools before the render left it, in the order of its compile. */
  model: ScrivenerModel;
  /**
   * Ends the run of the tools for a compile to stdout, before the command prints the text.
   *
   * @throws Error What stops the print.
   */
  beforePrint: () => Promise<void>;
  /**
   * Takes the compiled files in the place of the command's own write, and runs the tools after
   * Write. A compile to stdout ends at the render, so it never calls this.
   *
   * @returns Write's files. For a target that writes nothing, each is as the tools left its copy.
   */
  finish: (files: CompileOutput[]) => Promise<CompileOutput[]>;
}

/**
 * An order that cannot compile the project, such as one whose tool failed. A step that only tries a
 * compile goes on without it. Any other error of an order is a fault, and stops each step.
 */
export class OrderError extends Error {}

/** What a project has of the files that an ingest takes in, by their paths from the folder. */
export interface TextsIn {
  /**
   * What the record keeps of each file, once the project is saved: each block that both then share, and
   * what the record had of a place that differs.
   */
  records: ReadonlyMap<string, string>;
  /** The text of each file that takes text of the project, as the ingest read it. */
  kept: ReadonlyMap<string, string>;
}

/** Where a command takes the order of a project's compile from. */
export interface OrderReader {
  /**
   * The files and folders outside the project's folder that the order is read from. A command takes
   * them into the project's files: as they are now, and as the last commit has them for the project
   * as committed.
   */
  files: readonly string[];
  /** The settings of the Source step, or none where nothing sets them. */
  source: (project: ReadProject) => Promise<SourceSettings | undefined>;
  /**
   * The full path of the folder that the ingest takes its files in from, where the settings keep one.
   * A file or a folder in it that comes in on its own keeps its paths from there. An ingest from any
   * other place stops.
   */
  ingestsFrom?: (project: ReadProject) => Promise<string | undefined>;
  /**
   * Which files end with the Document suffix, as the project as committed keeps it, for an uncompile
   * whose command line does not say.
   */
  suffixFiles?: (committed: Project) => Promise<SuffixFiles | undefined>;
  /**
   * How the compile writes lists and tables, with each setting named, as the project as committed keeps
   * it, for an uncompile whose command line does not say. The order itself gives the style that the
   * project keeps now.
   */
  markdownStyle?: (committed: Project) => Promise<Required<MarkdownStyle>>;
  /**
   * Hears the Markdown style that an ingest reads from its files. With it, the ingest goes by that
   * style, as the first ingest of a project from a folder does.
   */
  takesStyle?: (style: FolderStyle) => void;
  /** Gives a model the order that its compile runs in. */
  ordered: OrderedModel;
  /**
   * Runs the tools before the render of `project compile`, in the place of `ordered`. It gives none
   * where the order runs no tool, and the command then calls `ordered` and writes the files itself.
   */
  compile?: (
    model: ScrivenerModel,
    options: CompileOptions,
    target: CompileTarget,
  ) => Promise<ToolCompile | undefined>;
  /**
   * Whether `project compile` may write a file. The command asks right before it writes the file. It
   * asks nothing of a compile to stdout. `--dry-run` asks too, and leaves out each file that would stay.
   */
  mayWrite?: MayWrite;
  /**
   * Hears what `project compile` wrote, once every write is done. `output` is the folder of many files,
   * or with no `toFolder`, the one file. It can then remove files that no page writes any more. `--dry-run` calls it with `writesNothing`, and nothing goes.
   * `compiled` holds the path of each file that the compile made, where a tool in the place of the
   * write can give the files of `files` other names. `refused` holds the path of each file that the
   * system did not write.
   *
   * @returns The full path of each file that went, or that would go.
   */
  afterWrite?: (
    model: ScrivenerModel,
    files: readonly CompileOutput[],
    target: Pick<CompileTarget, 'writesNothing'> & {
      output: string;
      toFolder: boolean;
      compiled: readonly string[];
      refused: readonly string[];
    },
    warn: (message: string) => void,
  ) => Promise<string[]>;
  /**
   * Gives the model of the project as committed its order, where that needs more than `ordered`. It
   * throws where the last commit does not say the order.
   */
  committed?: (model: ScrivenerModel, options: CompileOptions) => Promise<ScrivenerModel>;
  /**
   * Runs the tools after Write on the compile of the project as committed, whose files Write gives.
   * With none, the compile ends at Write. A command calls it after `committed` and before `ordered`.
   */
  whole?: (
    committed: ScrivenerModel,
    files: readonly WrittenFile[],
  ) => Promise<WholeCompile | undefined>;
  /**
   * Looks at the project of an ingest before the command saves it: a copy in memory, as the save
   * leaves it, with the files that came in, and those that changed items that the project had. Their
   * paths are from the folder that the ingest read. `texts` says what the project then has of them. An
   * error stops the save. A dry run saves nothing, so it does not call this.
   */
  beforeSave?: (
    project: Project,
    cameIn: readonly string[],
    updated: readonly UpdatedFile[],
    texts: TextsIn,
  ) => Promise<void>;
  /**
   * Gives what the record has of each file as it last came in or went out, by its path from `folder`,
   * the folder that the paths of the files start from. An ingest and an uncompile then leave an edit of the
   * project alone, and ask where nothing proves which side changed. With none, an ingest takes each change
   * of a file in, and an uncompile goes by the last commit alone.
   */
  lastTexts?: (folder: string) => Promise<TextRecords>;
  /**
   * Hears right before an uncompile writes the project which files come in whole, and what the record
   * keeps of each file. What it gives runs once the project is saved. A dry run saves nothing, so it does
   * not call this.
   */
  takesIn?: (files: readonly FileIn[], records: TextsIn['records']) => Promise<() => Promise<void>>;
  /**
   * The order for one more compile of the project as committed, in another format or file type, with a
   * run of its own for the tools. With none, this order serves each compile.
   */
  again?: (asked: FormatRequest) => OrderReader;
  /** A person's stop of the tools, after which the command goes on with nothing. */
  stop?: AbortSignal;
}

/** Scrivener's order, which is the order of a model that is given none. */
export const SCRIVENER_ORDER_READER: OrderReader = {
  files: [],
  source: async () => undefined,
  ordered: async (model) => model,
};

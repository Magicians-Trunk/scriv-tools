/** The compile of a project to many files, as an ingest reads it. */
import { markedFiles } from '../compile/compile-files.ts';
import { filesAsWritten } from '../compile/files-as-written.ts';
import type { ScrivenerModel } from '../project/model.ts';
import type { BoundText } from '../rtf/bound-text.ts';

/** A model's compile to many files, with what only some files need, read once when one needs it. */
export class FileCompiles {
  #marked: Map<string, BoundText> | undefined;
  #asWritten: Map<string, string> | undefined;

  readonly model: ScrivenerModel;
  readonly field: string;

  constructor(model: ScrivenerModel, field: string) {
    this.model = model;
    this.field = field;
  }

  /** The compile of a file that the model writes, with its marks. */
  async marked(name: string): Promise<BoundText> {
    this.#marked ??= new Map(
      (await markedFiles(this.model, this.field)).map((each) => [each.name, each.marked]),
    );
    return this.#marked.get(name)!;
  }

  /** A file's compile with each placeholder as the project has it. */
  async asWritten(name: string): Promise<string | undefined> {
    this.#asWritten ??= await filesAsWritten(this.model, this.field);
    return this.#asWritten.get(name);
  }
}

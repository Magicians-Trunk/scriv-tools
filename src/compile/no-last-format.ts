/** The stop of a command or a call that needs a compile format, and has none to take. */
import { NotFoundError } from '../edit/edit-pieces.ts';

/** A call names no format, and the project has none that it used last. */
export class NoLastFormatError extends NotFoundError {
  /** @param found - The name of each format that the project has. */
  constructor(found: readonly string[]) {
    super(
      'compile format',
      `Compile format not found: the last used format (none). Found: ${found.join(', ')}. Give a format, or bring one in with \`scriv-tools format import\`.`,
    );
    this.name = 'NoLastFormatError';
  }
}

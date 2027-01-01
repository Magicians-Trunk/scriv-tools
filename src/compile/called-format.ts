/** The compile format that a name means, by its own name or by that of its file. */
import * as path from 'pathe';
import { compilesTo, fileTypesOf, MULTIMARKDOWN } from './file-type.ts';
import type { FileType } from './file-type.ts';
import type { Scrformat } from './scrformat.ts';

/** The extension of a compile format's file. */
export const FORMAT_EXTENSION = '.scrformat';

/** What a name goes by: the name of a format, the path of its file, and its file types. */
interface NamedFormat {
  name: string;
  file: string;
  model: Scrformat;
}

/** Whether a format has this name, or its file has, with or without the extension. */
export const isCalled = (format: NamedFormat, name: string): boolean =>
  format.name === name ||
  [path.basename(format.file), path.basename(format.file, FORMAT_EXTENSION)].includes(name);

/**
 * The one format of those a name names: the only one, or the only one that compiles to the file type
 * that the caller asks for. With no type, that is the only one for MultiMarkdown, or for any type of
 * Markdown. A name that still names several stops, with each one's file.
 */
export function oneCalled<Format extends NamedFormat>(
  name: string,
  called: readonly Format[],
  asked?: FileType,
): Format {
  const choices = [
    called,
    called.filter(({ model }) => compilesTo(model, asked ?? MULTIMARKDOWN)),
    ...(asked === undefined ? [called.filter(({ model }) => fileTypesOf(model).length > 0)] : []),
  ];
  const [only] = choices.find((choice) => choice.length === 1) ?? [];
  if (only !== undefined) {
    return only;
  }
  const files = called.map(({ file }) => file).join(', ');
  throw new Error(
    `"${name}" names ${called.length} compile formats: ${files}. Give the one to use by its path.`,
  );
}

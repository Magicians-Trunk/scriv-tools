/** The space that a format gives its quotes, which a compile writes as a line with the quote's mark alone. */
import { linesOf } from '../document/paragraph-spacing.ts';
import type { EditingModel, ItemEdit } from '../edit/editable.ts';
import type { Project } from '../project/project.ts';
import { findFormatFile } from './compile-format.ts';
import type { CompileFormat } from './compile-format.ts';
import { compileFormat } from './compiled-format.ts';
import { MULTIMARKDOWN } from './file-type.ts';

/** The format that a project compiles with. None where the project has none that the compile can read. */
export const usualFormat = async (project: Project): Promise<CompileFormat | undefined> =>
  await findFormatFile(project).then(
    (found) => compileFormat(found, MULTIMARKDOWN),
    () => undefined,
  );

/** The style of quotes of a format, where the format writes empty lines for a space that it gives the style. */
function spacedQuote({ blockQuoteStyle, styles, paragraphSpacing }: CompileFormat) {
  const spacing = styles.get(blockQuoteStyle ?? '')?.spacing;
  return paragraphSpacing && linesOf(spacing).after > 0 ? blockQuoteStyle : undefined;
}

/** Whether an edit brings a quote with other text after it. */
function bringsQuote(edit: ItemEdit['edit'], count: number, quote: string): boolean {
  if (edit.kind === 'style') {
    return edit.style === quote && edit.paragraph < count - 1;
  }
  return (
    edit.kind === 'insert' &&
    edit.paragraphs.some(
      ({ style }, at) => style === quote && (at < edit.paragraphs.length - 1 || edit.at < count),
    )
  );
}

/**
 * What to say of each item that gets a quote which the compile writes a line with the quote's mark
 * after, since the format gives the style of quotes its own space. No space of the paragraph changes that.
 *
 * @param model - The project, before the edits.
 * @param edits - The edits of its items.
 * @returns A line for each such item. None where the project has no format that the compile can read.
 */
export async function quoteSpaces(
  { project, documents }: EditingModel,
  edits: readonly ItemEdit[],
): Promise<string[]> {
  const format = await usualFormat(project);
  const quote = format && spacedQuote(format);
  if (format === undefined || quote === undefined) {
    return [];
  }
  const items = new Set<string>();
  for (const { item, edit } of edits) {
    const { paragraphs } = await documents.promises.text(item);
    if (bringsQuote(edit, paragraphs.length, quote)) {
      items.add(item);
    }
  }
  return [...items].map(
    (item) =>
      `The compile writes a line with ">" alone after a new quote in ${item}, since the format "${format.name}" gives the style "${quote}" a space after it. To write an empty line there, take that space off the style in the format's Styles pane.`,
  );
}

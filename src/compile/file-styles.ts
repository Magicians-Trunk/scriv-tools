/** The styles that run back for one file of a compile, by the kind of the file. */
import { rawStyleOf } from '../markdown/classify-constructs.ts';
import { classifyFile, folderReading } from '../markdown/classify-folder.ts';
import { compileWriting } from '../markdown/compile-writing.ts';
import type { CompileWriting } from '../markdown/compile-writing.ts';
import { isMdxFile } from '../markdown/markdown-files.ts';
import { isMdxCode, isOneLineOfWords } from '../markdown/mdx-code.ts';
import { noLines, rawParagraphs } from '../markdown/raw-lines.ts';
import type { TextBlock } from '../markdown/markdown-tree.ts';
import { rawStyleFor } from '../markdown/raw-style.ts';
import type { RunBack } from './item-back.ts';
import type { StylesBack } from './styles-back.ts';

/** The paragraphs of raw markup in a style, or why the style can't hold its lines. */
function rawIn(
  raw: string,
  writing: CompileWriting,
): (text: string, isParted: boolean) => TextBlock[] | string {
  const isSpaced = writing.spaces && !writing.spacesStyle(raw);
  return (text, isParted) =>
    // The compile writes no empty line after raw markup, so the markup holds its own.
    rawParagraphs(isSpaced && isParted ? `${text}\n` : text, raw, writing) ?? noLines(raw);
}

/** Why code of MDX that comes to a format with no raw markup style stays out. */
const noRawStyle = (format: string): string =>
  `The compile format "${format}" has no raw markup style, which keeps each line of MDX code on a line of its own. To bring the code in, add a style to the format that treats its text as raw markup.`;

/**
 * What an alert that no style writes comes back as. A classification of the alert alone says whether a
 * style writes it, as it says so of an alert in a new file. A format with no raw markup style takes
 * the one that an ingest gives it.
 */
async function rawAlertOf({
  model,
  roles,
}: Pick<RunBack, 'model' | 'roles'>): Promise<NonNullable<StylesBack['rawAlert']>> {
  const { reading } = await folderReading(model, roles);
  const { writing } = reading;
  const asRaw = rawIn(reading.rawStyle ?? rawStyleFor(model).style, writing);
  return (alert, isParted) => {
    const { constructs } = classifyFile(reading, '', alert, { asOneItem: true });
    return constructs[0]?.style.by === 'raw' ? asRaw(alert, isParted) : undefined;
  };
}

/** The start of an alert on a line of its own. */
const ALERT_START = /^> ?\[!/m;

/**
 * The styles of a compile that run back for a file. In an MDX file, each block of code and each element
 * comes back in the format's raw markup style. Without one, a line of code is text where Markdown reads
 * only words in it. An alert that no style writes comes back in that style in each file.
 *
 * @param back - What runs the compile back.
 * @param file - The file's name or path.
 * @param text - The file's text.
 */
export async function stylesOfFile(
  { model, roles, styles }: Pick<RunBack, 'model' | 'roles' | 'styles'>,
  file: string,
  text: string,
): Promise<StylesBack> {
  const alerts = ALERT_START.test(text) ? { rawAlert: await rawAlertOf({ model, roles }) } : {};
  if (!isMdxFile(file)) {
    return { ...styles, ...alerts };
  }
  const raw = rawStyleOf(model);
  return {
    ...styles,
    ...alerts,
    mdxCode:
      raw === undefined
        ? (code) =>
            isMdxCode(code) && !isOneLineOfWords(code) ? noRawStyle(model.format.name) : undefined
        : rawIn(raw, compileWriting(model)),
  };
}

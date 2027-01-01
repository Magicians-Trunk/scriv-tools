/** Where a setting does not do the same for every Markdown file type, and what each type writes. */
import { FILE_TYPES, isForPandoc } from '../../src/compile/file-type.ts';
import type { FileType } from '../../src/compile/file-type.ts';

/** The types whose final file comes from LaTeX. */
const LATEX: readonly FileType[] = ['mmd-latex', 'mmd-pdf'];

/**
 * The types that take HTML in their Markdown, to match L&L manual 24.19.2, Markdown-Based
 * Annotations.
 */
const HTML: readonly FileType[] = ['mmd', 'mmd-html', 'pandoc-epub'];

/** The types that Pandoc makes the final file of. */
const PANDOC = FILE_TYPES.filter(isForPandoc);

/** The types that MultiMarkdown makes the final file of. */
const MADE_BY_MULTIMARKDOWN = FILE_TYPES.filter((type) => type !== 'mmd' && !isForPandoc(type));

/** The file types of each setting that does something for some of them only, by its ID. */
export const TYPES_OF: ReadonlyMap<string, readonly FileType[]> = new Map([
  ['footnotes-comments/html-annotations', HTML],
  [
    'footnotes-comments/html-annotations-elsewhere',
    FILE_TYPES.filter((type) => !HTML.includes(type)),
  ],
  ['markdown-options/latex-class', LATEX],
  ['markdown-options/latex-header', LATEX],
  ['markdown-options/latex-begin', LATEX],
  ['markdown-options/latex-footer', LATEX],
  // Pandoc's own types take its syntax with the setting off too.
  ['markdown-options/pandoc-syntax', ['mmd']],
  ['markdown-options/pandoc-syntax-elsewhere', MADE_BY_MULTIMARKDOWN],
]);

/** The settings with no effect on the Markdown that the compile says it leaves to the next tool. */
export const LEFT_TO_THE_TOOL: ReadonlyMap<string, readonly FileType[]> = new Map([
  ['general-options/save-pandoc-files', PANDOC],
  ['general-options/pandoc-headings', PANDOC],
  ...[
    'subject',
    'company',
    'copyright',
    'keywords',
    'comments',
    'contributors',
    'description',
    'publisher',
    'rights',
    'date',
    'book-id',
  ].map((key): [string, readonly FileType[]] => [`metadata/${key}`, ['pandoc-epub']]),
]);

/** What each link and label of the trials is in Pandoc's Markdown, by its form in MultiMarkdown's. */
const PANDOC_LINKS = {
  '[First][]': '[First](#first)',
  '[List][]': '[List](#list)',
  '[P][]': '[P](#p)',
  '[Deep][]': '[Deep](#deep)',
  '[Second][Nr Second]': '[Second](#nr-second)',
  '[Nr B][]': '[Nr B](#nr-b)',
  '[Nr][Nr B]': '[Nr](#nr-b)',
  '[B][Nr B]': '[B](#nr-b)',
  '[Nr: B][Nr B]': '[Nr: B](#nr-b)',
  '[Nr B][Nr B end]': '[Nr B](#nr-b-end)',
  '[Nr B (end)][Nr B end]': '[Nr B (end)](#nr-b-end)',
  // A second heading of one name has a label in MultiMarkdown, and a number in its anchor in Pandoc.
  '# Nr B [ref1]': '# Nr B',
  '[it][ref1]': '[it](#nr-b-1)',
};

/** The metadata block of a text, by its lines, before the first empty line. */
const METADATA_BLOCK = /^(?:[^\n]+: [^\n]*\n)+/;

/**
 * The key of each line of the block. Pandoc's types write it in small letters, but for `Key`, which
 * a trial types in the Metadata document, whose text goes in as typed.
 */
const KEYS = /^(?!Key: )[^:\n]+(?=: )/gm;

/** The size of an image, at the end of the line of its label. */
const IMAGE_SIZE = / width=(?<width>\d+)px height=(?<height>\d+)px$/gm;

/** The block as Pandoc's types write it. */
const pandocBlock = (block: string) =>
  `---\n${block.replace(KEYS, (key) => key.toLowerCase())}---\n`;

/** The text of a trial for MultiMarkdown, as one of Pandoc's types writes it. */
function forPandoc(text: string): string {
  const linked = Object.entries(PANDOC_LINKS).reduce(
    (held, [link, inPandoc]) => held.replaceAll(link, inPandoc),
    text,
  );
  return linked
    .replace(METADATA_BLOCK, pandocBlock)
    .replace(IMAGE_SIZE, ' {width=$<width> height=$<height>}');
}

/**
 * The text of a trial for one file type, from its text for plain MultiMarkdown.
 *
 * @param text - The text for plain MultiMarkdown.
 * @param type - The file type.
 */
export function forFileType(text: string, type: FileType): string {
  if (LATEX.includes(type)) {
    return text.replaceAll('\n----\n', '\n`\\newpage`{=latex}\n');
  }
  return isForPandoc(type) ? forPandoc(text) : text;
}

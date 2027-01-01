/**
 * What a compile says of the file type that it writes Markdown for: that another tool makes the final
 * file, and each setting of the format that the Markdown goes without. A compile for plain MultiMarkdown
 * says none of it.
 */
import type { CompileWarning } from './compile-contents.ts';
import { CUSTOM_CLASS, NO_CLASS } from './design-options.ts';
import type { ProjectCompileSettings } from './compile-xml.ts';
import {
  fileTypeName,
  isForLatex,
  isForPandoc,
  MULTIMARKDOWN,
  takesHtmlAnnotations,
} from './file-type.ts';
import type { FileType } from './file-type.ts';
import { settingSkipped } from './format-stops.ts';
import { settingsForPandoc } from './pandoc-settings.ts';
import type { LeftOutId } from './register/left-out-id.ts';
import type { Scrformat } from './scrformat.ts';

/** That the compile wrote Markdown, what makes the final file, and the settings that are left to it. */
function markdownOnly(type: FileType, model: Scrformat, settings: ProjectCompileSettings): string {
  const tool = isForPandoc(type) ? 'Pandoc' : 'MultiMarkdown';
  const says = `The compile writes Markdown for ${fileTypeName(type)}. Another tool, such as ${tool}, makes the final file from it.`;
  const left = isForPandoc(type) ? settingsForPandoc(type, model, settings) : [];
  return left.length === 0
    ? says
    : `${says} The compile leaves these settings to that tool: ${left.join(', ')}.`;
}

/** The LaTeX Options that a format sets. The three tabs count only for a custom class. */
function latexOptions({ mmd }: Scrformat): LeftOutId[] {
  const documentClass = mmd?.latexDocumentClass ?? NO_CLASS;
  const custom = documentClass === CUSTOM_CLASS;
  const set: [LeftOutId, boolean][] = [
    ['markdown-options/latex-class', documentClass !== NO_CLASS],
    ['markdown-options/latex-header', custom && Boolean(mmd?.latexHeader)],
    ['markdown-options/latex-begin', custom && Boolean(mmd?.latexBeginDocument)],
    ['markdown-options/latex-footer', custom && Boolean(mmd?.latexFooter)],
  ];
  return set.flatMap(([id, on]) => (on ? [id] : []));
}

/** The settings of a format that the Markdown of a file type goes without. */
function settingsLeftOut(model: Scrformat, type: FileType): LeftOutId[] {
  const syntaxElsewhere = !isForPandoc(type) && model.mmd?.usePandocSyntax === true;
  const htmlElsewhere =
    !takesHtmlAnnotations(type) && model.footnotesAndComments?.comments?.convertToHtml === true;
  return [
    ...(isForLatex(type) ? latexOptions(model) : []),
    ...(syntaxElsewhere ? (['markdown-options/pandoc-syntax-elsewhere'] as const) : []),
    ...(htmlElsewhere ? (['footnotes-comments/html-annotations-elsewhere'] as const) : []),
  ];
}

/**
 * What a compile says of its file type.
 *
 * @param model - The format, as its file reads.
 * @param type - The file type that the compile writes Markdown for.
 * @param settings - The compile settings of the project.
 * @returns Each warning. None for plain MultiMarkdown.
 */
export function fileTypeWarnings(
  model: Scrformat,
  type: FileType,
  settings: ProjectCompileSettings,
): CompileWarning[] {
  if (type === MULTIMARKDOWN) {
    return [];
  }
  return [
    { message: markdownOnly(type, model, settings) },
    ...settingsLeftOut(model, type).map((id) => settingSkipped(id, model.name)),
  ];
}

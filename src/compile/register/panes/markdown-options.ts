/** Scrivener's MultiMarkdown and Pandoc Options, Metadata and LaTeX Options panes. */
import { AS_A_LIST, noEffect, NOT_PROVEN, warns, written } from '../setting-entry.ts';
import type { PaneEntries } from '../setting-entry.ts';

/** Where the files hold what this pane sets. */
const MMD = 'CompileFormat/MMD';

/** What a compile for a type that LaTeX makes does with the LaTeX Options. No other type takes them. */
const LATEX_ONLY =
  'A compile for LaTeX or PDF writes the Markdown without it. The other file types do not take it.';

export const markdownOptions = {
  'block-quote-style': {
    name: 'Block quotes style',
    pane: 'MultiMarkdown and Pandoc Options',
    at: [`${MMD}/BlockQuoteStyleID`],
    state: written('check-editor'),
    labels: ['Block quotes style:'],
  },
  'code-block-style': {
    name: 'Code blocks style',
    pane: 'MultiMarkdown and Pandoc Options',
    at: [`${MMD}/CodeBlockStyleID`],
    state: written('check-editor'),
    labels: ['Code blocks style:'],
  },
  'code-span-style': {
    name: 'Code span style',
    pane: 'MultiMarkdown and Pandoc Options',
    at: [`${MMD}/CodeSpanID`],
    state: written('check-editor'),
    labels: ['Code span style:'],
  },
  'table-caption-style': {
    name: 'Captions style: table captions',
    pane: 'MultiMarkdown and Pandoc Options',
    at: [`${MMD}/CaptionStyleID`],
    state: written('tables2'),
    labels: ['Captions style:'],
  },
  'image-caption-style': {
    name: 'Captions style: image captions',
    pane: 'MultiMarkdown and Pandoc Options',
    at: [`${MMD}/CaptionStyleID`],
    state: written(NOT_PROVEN),
    labels: ['Captions style:'],
  },
  'format-metadata': {
    name: 'Metadata of the format',
    pane: 'Metadata',
    at: [
      `${MMD}/MetaData/Value`,
      `${MMD}/MetaData/Value@Key`,
      `${MMD}/MetaData/Value@IsProjectMetaDataPlaceholder`,
    ],
    state: written('pandoc-syntax'),
    noLabel: AS_A_LIST,
  },
  'latex-class': {
    name: 'LaTeX document class',
    pane: 'LaTeX Options',
    at: [`${MMD}/LaTeXDocumentClass`],
    state: { ...warns(LATEX_ONLY), sample: NOT_PROVEN },
    labels: ['LaTeX document class:'],
  },
  'latex-class-none': {
    name: 'LaTeX document class: None',
    pane: 'LaTeX Options',
    at: [`${MMD}/LaTeXDocumentClass`],
    state: noEffect('It adds no document class, and leaves it to the metadata.'),
    labels: ['LaTeX document class:'],
  },
  'latex-header': {
    name: 'LaTeX Header',
    pane: 'LaTeX Options',
    at: [`${MMD}/LaTeXHeader`],
    state: { ...warns(LATEX_ONLY), sample: NOT_PROVEN },
    labels: ['Document class and other header material:'],
  },
  'latex-begin': {
    name: 'LaTeX Begin Document',
    pane: 'LaTeX Options',
    at: [`${MMD}/LaTeXBeginDocument`],
    state: { ...warns(LATEX_ONLY), sample: NOT_PROVEN },
    labels: ['All preamble material after metadata:'],
  },
  'latex-footer': {
    name: 'LaTeX Footer',
    pane: 'LaTeX Options',
    at: [`${MMD}/LaTeXFooter`],
    state: { ...warns(LATEX_ONLY), sample: NOT_PROVEN },
    labels: ['Inserted at the bottom of the compiled document:'],
  },
  'pandoc-syntax': {
    name: 'Use Pandoc syntax',
    pane: 'Processing',
    at: [`${MMD}/UsePandocSyntax`],
    state: written(
      'pandoc-syntax',
      "The metadata block is as in the sample. Links between documents use GitHub's anchors.",
    ),
    labels: ['Use Pandoc syntax'],
  },
  'pandoc-syntax-elsewhere': {
    name: 'Use Pandoc syntax, for a file type that MultiMarkdown makes',
    pane: 'Processing',
    at: [`${MMD}/UsePandocSyntax`],
    state: {
      ...warns(
        "The compile writes the syntax of MultiMarkdown, which makes the file. The setting is for MultiMarkdown (.md), and Pandoc's types always take its syntax.",
      ),
      sample: NOT_PROVEN,
    },
    labels: ['Use Pandoc syntax'],
  },
  'html-compatible': {
    name: 'Use Markdown compatibility mode',
    pane: 'MultiMarkdown and Pandoc Options',
    unread: [`${MMD}/HTMLMarkdownCompatible`],
    state: noEffect('Scrivener 3.5.2 writes the same Markdown with it on.'),
    labels: ['Use Markdown compatibility mode'],
  },
  'pandoc-epub': {
    name: 'Pandoc ePub Format (2 or 3), Custom CSS',
    pane: 'MultiMarkdown and Pandoc Options',
    at: ['CompileFormat/EBookSettings/PandocSettings/**'],
    state: noEffect('Pandoc reads it when it makes the ebook.'),
    labels: ['Custom CSS:'],
  },
} satisfies PaneEntries;

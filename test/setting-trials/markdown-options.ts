/** The trials of the MultiMarkdown panes. */
import { table } from '../rtf-builder.ts';
import { STYLES } from '../fixture.ts';
import { inParagraphStyle, inStyle, pictureAt } from '../setting-trial.ts';
import type { PaneTrials, Setup } from '../setting-trial.ts';

const MMD = 'CompileFormat/MMD';

/** The text in a paragraph style of the project. */
const styled = (style: string, text: string): Setup => ({
  text: inParagraphStyle(text),
  item: { styles: [style] },
});

const TYPE = 'CompileFormat/SupportedTypes/Type';

/** A format for LaTeX, with a document class. */
const forLatex = (documentClass: string): Setup => ({
  set: { [TYPE]: 'mmd-latex', [`${MMD}/LaTeXDocumentClass`]: documentClass },
});

export const markdownOptionsTrials = {
  'block-quote-style': {
    base: { ...styled(STYLES.marked, 'said'), set: { [`${MMD}/BlockQuoteStyleID`]: '' } },
    set: { [`${MMD}/BlockQuoteStyleID`]: 'F-MARKED' },
  },
  'code-block-style': {
    base: { ...styled(STYLES.marked, 'code'), set: { [`${MMD}/CodeBlockStyleID`]: '' } },
    set: { [`${MMD}/CodeBlockStyleID`]: 'F-MARKED' },
  },
  'code-span-style': {
    base: {
      text: inStyle('code'),
      item: { styles: [STYLES.codeSpan] },
      set: { [`${MMD}/CodeSpanID`]: '' },
    },
    set: { [`${MMD}/CodeSpanID`]: 'F-CODESPAN' },
  },
  'table-caption-style': {
    base: styled(STYLES.marked, `Caption\\\n${table([[{ text: 'a' }], [{ text: 'b' }]])}`),
    set: { [`${MMD}/CaptionStyleID`]: 'F-MARKED' },
  },
  'image-caption-style': {
    base: styled(STYLES.marked, `Caption\\\n<!$Scr_Ps::0>${pictureAt(8)}`),
    set: { [`${MMD}/CaptionStyleID`]: 'F-MARKED' },
  },
  'format-metadata': {
    set: {
      [`${MMD}/MetaData/Value`]: 'mine',
      [`${MMD}/MetaData/Value@Key`]: 'Own',
      [`${MMD}/MetaData/Value@IsProjectMetaDataPlaceholder`]: 'No',
    },
  },
  'latex-class': { base: forLatex('None'), set: { [`${MMD}/LaTeXDocumentClass`]: 'Memoir' } },
  'latex-header': { base: forLatex('Custom'), set: { [`${MMD}/LaTeXHeader`]: 'x' } },
  'latex-begin': { base: forLatex('Custom'), set: { [`${MMD}/LaTeXBeginDocument`]: 'x' } },
  'latex-footer': { base: forLatex('Custom'), set: { [`${MMD}/LaTeXFooter`]: 'x' } },
  'pandoc-syntax-elsewhere': {
    base: { set: { [TYPE]: 'mmd-html' } },
    set: { [`${MMD}/UsePandocSyntax`]: 'Yes' },
  },
  'pandoc-syntax': { set: { [`${MMD}/UsePandocSyntax`]: 'Yes' } },
} satisfies PaneTrials;

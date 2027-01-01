/** The trials of the Footnotes & Comments pane. */
import { annotation, link } from '../rtf-builder.ts';
import type { PaneTrials, Setup } from '../setting-trial.ts';

const COMMENTS = 'CompileFormat/FootnotesAndComments/Comments';

/** A document with a comment linked to its text. */
const comment = {
  text: link('scrivcmt://N', 'word'),
  item: { comment: { id: 'N', text: 'remark' } },
} satisfies Setup;

export const footnotesCommentsTrials = {
  'annotation-markers': {
    base: { text: `a ${annotation('remark')}` },
    set: { [`${COMMENTS}/AnnotationPrefix`]: '<<', [`${COMMENTS}/AnnotationSuffix`]: '>>' },
  },
  'comment-format': {
    base: comment,
    set: {
      [`${COMMENTS}/CommentFormatString`]: '<$lnk> (<$cmt>)',
      [`${COMMENTS}/CommentFormatString@Use`]: 'Yes',
    },
  },
  'comments-as-annotations': {
    base: comment,
    set: {
      [`${COMMENTS}/AnnotationPrefix`]: '<<',
      [`${COMMENTS}/CommentFormatString`]: '<$lnk> (<$cmt>)',
      [`${COMMENTS}/CommentFormatString@Use`]: 'No',
    },
  },
  'html-annotations-elsewhere': {
    base: {
      text: `a ${annotation('remark')}`,
      set: { 'CompileFormat/SupportedTypes/Type': 'mmd-latex' },
    },
    set: { [`${COMMENTS}/ConvertMMDAnnotationsToHTML`]: 'Yes' },
  },
  'html-annotations': {
    base: { text: `a ${annotation('remark')}` },
    set: { [`${COMMENTS}/ConvertMMDAnnotationsToHTML`]: 'Yes' },
  },
} satisfies PaneTrials;

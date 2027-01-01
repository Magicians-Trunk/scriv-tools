/** The trials of the General Options tab. */
import { annotation, footnote, link, PARA, struck } from '../rtf-builder.ts';
import type { PaneTrials } from '../setting-trial.ts';

const OPTIONS = 'CompileSettings/ProjectSettings/Options';

export const generalOptionsTrials = {
  'remove-footnotes': {
    base: { text: `a${footnote('note')}` },
    set: { [`${OPTIONS}/RemoveFootnotes`]: 'Yes' },
  },
  'remove-comments': {
    base: { text: link('scrivcmt://N', 'word'), item: { comment: { id: 'N', text: 'remark' } } },
    set: { [`${OPTIONS}/RemoveComments`]: 'Yes' },
  },
  'remove-annotations': {
    base: { text: `a ${annotation('remark')}` },
    set: { [`${OPTIONS}/RemoveAnnotations`]: 'Yes' },
  },
  'delete-struck-through': {
    base: { text: `a ${struck('gone')}` },
    set: { [`${OPTIONS}/DeleteStruckThroughText`]: 'Yes' },
  },
  'remove-trailing-whitespace': {
    base: { text: `a${PARA}${PARA}b  ${PARA}${PARA}` },
    set: { [`${OPTIONS}/RemoveTrailingWhitespace`]: 'Yes' },
  },
  'back-links': {
    base: { text: 'said', set: { [`${OPTIONS}/ConvertLinksToMMD`]: 'Yes' } },
    set: { [`${OPTIONS}/Links/InsertBackLinks`]: 'Yes' },
  },
  'plain-back-links': {
    base: {
      text: 'said',
      set: { [`${OPTIONS}/Links/InsertBackLinks`]: 'Yes', [`${OPTIONS}/ConvertLinksToMMD`]: 'Yes' },
    },
    set: { [`${OPTIONS}/Links/PlainTextBackLinks`]: 'Yes' },
  },
} satisfies PaneTrials;

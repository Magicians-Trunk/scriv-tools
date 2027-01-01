/**
 * What each setting that no sample shows writes in its trial, and what says so: Scrivener's manual,
 * its program, or our own choice. No row is a text of Scrivener's own: a sample that shows the setting
 * takes its place.
 */

import { FILE_TYPES, MULTIMARKDOWN } from '../../src/compile/file-type.ts';
import { forFileType } from './file-type-rules.ts';

/** What the text of a row rests on. */
export type Proof = 'the manual' | "Scrivener's program" | 'our own choice';

/** The metadata block that each trial's format writes. */
const METADATA = 'Title: Fixture  \nAuthor: Ada Quill\n\n';

/** The names of New York's time zone on the day of the trials, where the trials of these texts run. */
const ZONE = { short: 'EDT', long: 'Eastern Daylight Time' };

/** The usual items of a trial, which each file type writes. */
const USUAL_ITEMS = '# Part\n\n## First\n\none two three\n\n## Second\n\nfour\n\n# Third\n\nfive';

/** What the manual says, by the ID of the setting: the text after the metadata block. */
const BY_THE_MANUAL: Readonly<Record<string, string>> = {
  'contents/include-in-compile': '# First\n\none',
  'contents/filter-status': '# Part\n\n## First\n\none two three\n\n# Third\n\nfive',
  'contents/back-matter':
    '# Part\n\n## First\n\none two three\n\n## Second\n\nfour\n\n# Third\n\nfive\n\n# Cover\n\nhello',
  'contents/lock-front-matter':
    '# Cover\n\nhello\n\n# Part\n\n## First\n\none two three\n\n## Second\n\nfour\n\n# Third\n\nfive',
  'contents/matter-of-group': '## Dear\n\nreader\n\n# First\n\none two three\n\n# Second\n\nfour',
  'section-layouts/suffix-style': USUAL_ITEMS,
  'general-options/remove-footnotes': '# First\n\na',
  'general-options/remove-comments': '# First\n\nword',
  'general-options/remove-trailing-whitespace': '# First\n\na\n\nb',
  'markdown-options/image-caption-style':
    '# First\n\n![| Caption][shot]\n\n[shot]: shot.png width=8px height=8px',
  'metadata/forename': '# First\n\nBo',
  'metadata/surname': '# First\n\nReed',
  'placeholders-items/nested': '# First\n\n11',
  'placeholders-items/custom-list': '# First\n\nRenderer',
  'placeholders-pages/image-in-binder': '# First\n\n![Pic.png](Pic.png)',
  'placeholders-pages/image-on-disk': '# First\n\n![own.png](own.png)',
  'placeholders-pages/include-file': '# First\n\nfrom a file',
  'placeholders-project/surname': '# First\n\nQuill',
  'placeholders-project/forename': '# First\n\nAda',
  'section-layouts/suffix-style-options':
    '# Part \n\n## First \n\none two three\n\n## Second \n\nfour\n\n# Third \n\nfive',
  'section-types/as-is': '# Part\n\none two three\n\nfour\n\nfive',
  'section-types/no-layout': '# Part\n\none two three\n\nfour\n\nfive',
  'section-types/subdocument-type': 'one',
  'separators/folder-after': '# P\n***\n# Q',
  'separators/ignore-styled-blank-lines': '# First\n\n> a\n\n> b',
  'statistics/exclude-front-matter': '# Cover\n\nhello\n\n# First\n\n2',
  'statistics/exclude-back-matter': '# First\n\n2\n\n# Cover\n\nhello',
  'statistics/notes': '# First\n\nthe short synopsis\n\n3\n\ntwo notes',
  'statistics/synopses': '# First\n\nthe short synopsis\n\n4\n\ntwo notes',
  'statistics/no-spaces': '# First\n\n13 two words',
  'styles/header-level': '# First\n\n## said',
  'styles/paragraph-suffix': '# First\n\nsaid!',
  'text-to-markdown/header-level': '# First\n\n## A heading',
  'text-to-markdown/tables-unconverted': '# First\n\na\nb\nc\nd',
  'text-to-markdown/binder-image': '# First\n\na ![Pic.png](Pic.png)',
  'text-to-markdown/image-link-in-syntax': '# First\n\n![alt](Pic.png)',
  'text-to-markdown/image-caption':
    '# First\n\n![A caption][shot]\n\n[shot]: shot.png width=8px height=8px',
  'text-to-markdown/linked-footnotes': '# First\n\nword*[^fn1]\n\n[^fn1]: note',
  'text-to-markdown/referenced-footnotes': '# First\n\na[^cf1] b\n\n[^cf1]: other',
  'text-to-markdown/footnote-marker': '# First\n\nword[^fn1]\n\n[^fn1]: note',
  'text-to-markdown/remove-links': '# First\n\nsite',
  'title-links/link-left-out': '# Nr A\n\nsee B',
};

/** What Scrivener's program says, in its Help of placeholders or in a text that it holds. */
const BY_THE_PROGRAM: Readonly<Record<string, string>> = {
  'placeholders-items/level-title-no-spaces': '# First\n\nFirst',
  'placeholders-items/level-title-in-group': '## Own\n\nOwn',
  'placeholders-items/keywords': '# First\n\nharbour',
  'placeholders-items/revision': '# First\n\n1',
  'placeholders-items/created-time-long': `# First\n\n1:13:04\u202fAM ${ZONE.short}`,
  'placeholders-items/created-time-full': `# First\n\n1:13:04\u202fAM ${ZONE.long}`,
  'placeholders-items/modified-date-medium': '# First\n\nOct 31, 2026',
  'placeholders-items/modified-date-long': '# First\n\nOctober 31, 2026',
  'placeholders-items/modified-date-full': '# First\n\nSaturday, October 31, 2026',
  'placeholders-items/modified-time': '# First\n\n1:13\u202fAM 1:13\u202fAM',
  'placeholders-items/modified-time-medium': '# First\n\n1:13:04\u202fAM',
  'placeholders-items/modified-time-long': `# First\n\n1:13:04\u202fAM ${ZONE.short}`,
  'placeholders-items/modified-time-full': `# First\n\n1:13:04\u202fAM ${ZONE.long}`,
  'placeholders-numbers/upper-ahn': '# First\n\nA',
  'placeholders-numbers/restart-stream': '# First\n\n1 1',
  'placeholders-numbers/linked-number': '# First\n\n11',
  'placeholders-numbers/number-reference': '# First\n\n121',
  'placeholders-pages/unlisted': '# First\n\nDraft Fix Fix Fix',
  'placeholders-project/today': '# First\n\n10/31/26',
  'placeholders-project/longmonth': '# First\n\nOctober',
  'placeholders-project/shortday': '# First\n\n31',
  'placeholders-project/longweekday': '# First\n\nSaturday',
  'placeholders-project/time': '# First\n\n1:04\u202fPM',
  'placeholders-project/shorttime': '# First\n\n1:04\u202fPM',
  'placeholders-project/mediumtime': '# First\n\n1:04:05\u202fPM',
  'placeholders-project/longtime': `# First\n\n1:04:05\u202fPM ${ZONE.short}`,
  'placeholders-project/fulltime': `# First\n\n1:04:05\u202fPM ${ZONE.long}`,
  'placeholders-project/compile-group-other': '## A\n\nPart',
  'placeholders-project/wc50': `# First\n\n${'word '.repeat(80)}100`,
  'placeholders-project/wc500': `# First\n\n${'word '.repeat(300)}500`,
  'placeholders-project/wc1000': `# First\n\n${'word '.repeat(600)}1,000`,
  'placeholders-project/cc50': `# First\n\n${'word '.repeat(26)}150`,
  'placeholders-project/cc500': `# First\n\n${'word '.repeat(60)}500`,
  'placeholders-project/cc1000': `# First\n\n${'word '.repeat(120)}1,000`,
  'placeholders-project/document-count-in-group': '## A\n\n1',
  'placeholders-project/draft-target': '# First\n\n50,000',
  'placeholders-project/session-target': '# First\n\n750',
  'separators/page-break-elsewhere':
    '# Part\n\n## First\n\none two three\n\n`\\newpage`{=latex}\n\n## Second\n\nfour\n\n`\\newpage`{=latex}\n\n# Third\n\nfive',
};

/** What none of them says of Markdown, so that the text is our own choice. */
const OUR_CHOICE: Readonly<Record<string, string>> = {
  'placeholders-project/language':
    '# First\n\n\tCreated:\t31 octobre 2026 à 01:13\n\tModified:\t31 octobre 2026 à 01:13\n\tStatus:\tNo Status\n\tLabel:\tNo Label\n\n31 octobre 2026',
  'section-layouts/hide-in-contents': '# List\n\n* [List][]\n    * [Deep][]\n\n# P\n\n## Deep',
  'styles/look': '# First\n\na **loud\\***',
  'table-of-contents/contents': '# First\n\n* [First][]',
  'table-of-contents/generate': '# List\n\n* [List][]\n* [P][]\n    * [Deep][]\n\n# P\n\n## Deep',
  'table-of-contents/depth': '# List\n\n* [List][]\n* [P][]\n\n# P\n\n## Deep',
  'table-of-contents/flat': '# List\n\n* [List][]\n* [P][]\n* [Deep][]\n\n# P\n\n## Deep',
  'table-of-contents/bold-top-level':
    '# List\n\n* **[List][]**\n* **[P][]**\n    * [Deep][]\n\n# P\n\n## Deep',
  'text-to-markdown/nested-lists-unconverted': '# First\n\n\t-\titem\n',
};

/** The whole text of each setting that changes the metadata block, as the manual says. */
const WHOLE: Readonly<Record<string, string>> = {
  'metadata/markdown-metadata-order': `Author: Ada Quill  \nTitle: Fixture\n\n${USUAL_ITEMS}`,
  ...Object.fromEntries(
    FILE_TYPES.filter((type) => type !== MULTIMARKDOWN).map((type) => [
      `file-types/${type}`,
      forFileType(`${METADATA}${USUAL_ITEMS}`, type),
    ]),
  ),
};

/** A row for each of these texts, by the ID of the setting. */
const rows = (texts: Readonly<Record<string, string>>, proof: Proof, before = METADATA) =>
  Object.entries(texts).map(([id, text]) => ({ id, proof, text: `${before}${text}` }));

/** The whole text of each trial, with the ID of its setting and what the text rests on. */
export const UNPROVEN_TEXTS: readonly { id: string; proof: Proof; text: string }[] = [
  ...rows(BY_THE_MANUAL, 'the manual'),
  ...rows(WHOLE, 'the manual', ''),
  ...rows(BY_THE_PROGRAM, "Scrivener's program"),
  ...rows(OUR_CHOICE, 'our own choice'),
];

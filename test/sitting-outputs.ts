/**
 * What a Scrivener sitting leaves behind: each output by its place in the folder `outputs`, with the
 * compile options that it settles, by their IDs in the register. In a sitting, a person makes these
 * outputs with Scrivener itself. It has parts, one after another, and each part has a letter.
 */
import type { SettingId } from '../src/compile/register/setting-id.ts';

/** An output of the sitting. */
export interface SittingOutput {
  /**
   * Its path in the folder `outputs`. A compile's has no extension, since Scrivener adds the one of
   * the file type. A copy of a project ends in `.scriv`.
   */
  file: string;
  /**
   * The extension that Scrivener adds, for a file type that can leave another file of the same name
   * beside the output, such as the Markdown beside a PDF. A picture has one too.
   */
  extension?: string;
  /** The compile options whose effect it settles, by their IDs in the register. */
  settles?: readonly SettingId[];
  /**
   * The compile options whose saved form it shows, by their IDs in the register. Only a copy of a
   * project does, taken while the option is on.
   */
  shows?: readonly SettingId[];
  /** Why a sitting can end without it, where one can. */
  mayMiss?: string;
  /**
   * Whether Scrivener says "There is nothing to compile" and makes no file. That message is the
   * result, so no file has to be there.
   */
  nothingToCompile?: boolean;
  /**
   * Texts that it holds where it is whole, such as the last line of what the compile takes. For a copy
   * of a project, any of its files can hold each one.
   */
  holds?: readonly string[];
}

/** A part of the sitting: one stretch of work in one project. */
export interface SittingPart {
  /** Its letter: A for the first part, B for the second, and so on. */
  part: string;
  /** The project that it opens: a folder of the sitting's own, or one that the part makes. */
  project: string;
  /** Its outputs, in the order that the person makes them. */
  outputs: readonly SittingOutput[];
}

/** Why a sitting can end without the output of a type that Scrivener makes with another tool. */
const NEEDS_TOOL = 'needs LaTeX or Pandoc on the machine';

/**
 * The parts of the first sitting, of 26 December 2026, in their order. Scrivener made these outputs,
 * and the fixtures hold what the tests need of them.
 */
export const SITTING_PARTS: readonly SittingPart[] = [
  {
    part: 'A',
    project: 'sitting-1',
    outputs: [
      {
        file: 'main/setup.scriv',
        settles: [
          'text-to-markdown/linked-image',
          'text-to-markdown/binder-image',
          'text-to-markdown/image-link-in-syntax',
        ],
      },
      {
        file: 'main/1-multimarkdown',
        settles: [
          'footnotes-comments/annotation-markers',
          'footnotes-comments/endnotes-marker',
          'metadata/forename',
          'metadata/surname',
          'metadata/markdown-metadata-order',
          'placeholders-items/nested',
          'placeholders-items/other-capitals',
          'placeholders-items/level-title-no-spaces',
          'placeholders-items/keywords',
          'placeholders-items/line-count',
          'placeholders-items/document-target',
          'placeholders-items/revision',
          'placeholders-items/created-time-long',
          'placeholders-items/created-time-full',
          'placeholders-items/modified-date-medium',
          'placeholders-items/modified-date-long',
          'placeholders-items/modified-date-full',
          'placeholders-items/modified-time',
          'placeholders-items/modified-time-medium',
          'placeholders-items/modified-time-long',
          'placeholders-items/modified-time-full',
          'placeholders-items/custom-list',
          'placeholders-items/custom-checkbox',
          'placeholders-items/custom-date',
          'placeholders-numbers/upper-ahn',
          'placeholders-numbers/restart-stream',
          'placeholders-numbers/restart-hn',
          'placeholders-numbers/linked-number',
          'placeholders-numbers/number-reference',
          'placeholders-pages/image-in-binder',
          'placeholders-pages/image-on-disk',
          'placeholders-pages/image-size',
          'placeholders-pages/include-outside-text',
          'placeholders-pages/include-placeholder-name',
          'placeholders-pages/include-table-row',
          'placeholders-pages/include-file',
          'placeholders-pages/include-linked-file',
          'placeholders-pages/blank-page',
          'placeholders-pages/unlisted',
          'placeholders-project/today',
          'placeholders-project/longmonth',
          'placeholders-project/shortday',
          'placeholders-project/longweekday',
          'placeholders-project/time',
          'placeholders-project/shorttime',
          'placeholders-project/mediumtime',
          'placeholders-project/longtime',
          'placeholders-project/fulltime',
          'placeholders-project/surname',
          'placeholders-project/forename',
          'placeholders-project/wc50',
          'placeholders-project/wc500',
          'placeholders-project/wc1000',
          'placeholders-project/cc50',
          'placeholders-project/cc500',
          'placeholders-project/cc1000',
          'placeholders-project/draft-target',
          'placeholders-project/session-target',
          'replacements/project-regex',
          'replacements/project-whole-word',
          'replacements/project-whole-word-pattern',
          'replacements/project-order',
          'replacements/format-on',
          'replacements/format-wildcard',
          'replacements/format-case-sensitive',
          'replacements/format-whole-word',
          'replacements/format-whole-word-pattern',
          'replacements/format-order',
          'section-layouts/placeholder-titles',
          'section-layouts/title-style',
          'section-layouts/title-prefix-style',
          'section-layouts/title-suffix-style',
          'section-layouts/text-style',
          'section-layouts/part-look',
          'styles/same-name',
          'section-layouts/override-formatting',
          'section-layouts/prefix-inside-hashes',
          'section-layouts/page-padding',
          'section-layouts/prefix-style',
          'section-layouts/prefix-look',
          'section-layouts/prefix-blocks',
          'section-layouts/suffix-style',
          'section-layouts/suffix-look',
          'section-layouts/suffix-blocks',
          'section-types/as-is',
          'section-types/no-layout',
          'separators/placeholders',
          'separators/ignore-styled-blank-lines',
          'statistics/all-text',
          'statistics/footnotes',
          'styles/type',
          'styles/raw-markup',
          'styles/paragraph-prefix',
          'styles/paragraph-suffix',
          'styles/look',
          'text-to-markdown/linked-footnotes',
          'title-links/link-left-out',
        ],
      },
      {
        file: 'main/1b-odd-replacements',
        settles: [
          'replacements/project-replace-empty',
          'replacements/project-wildcard-alone',
          'replacements/format-replace-empty',
          'replacements/format-wildcard-alone',
        ],
      },
      {
        file: 'main/2-rich-text',
        settles: [
          'markdown-options/image-caption-style',
          'statistics/main-text',
          'section-layouts/part-header-level',
          'styles/header-level',
          'styles/look-unplaced',
          'text-to-markdown/strikethrough',
          'text-to-markdown/underline',
          'text-to-markdown/header-level',
          'text-to-markdown/image-caption-as-text',
          'text-to-markdown/repeated-reference',
          'transformations/other-quotes',
          'text-to-markdown/superscript-subscript',
          'text-to-markdown/escape',
          'text-to-markdown/escape-line-start',
          'text-to-markdown/preserve-as-raw',
          'text-to-markdown/other-scripts',
          'text-to-markdown/split-markup',
          'text-to-markdown/nested-tables',
          'text-to-markdown/cell-styles',
          'text-to-markdown/image-caption',
          'text-to-markdown/referenced-footnotes',
          'text-to-markdown/footnote-marker',
          'title-links/prefix-only',
        ],
      },
      { file: 'main/2-rich-text.scriv', shows: ['text-to-markdown/preserve-as-raw'] },
      {
        file: 'main/3-links-back',
        settles: [
          'general-options/remove-trailing-whitespace',
          'general-options/back-links',
          'section-layouts/placeholder-titles-plain',
          'section-layouts/suffix-style-options',
          'separators/folder-after',
          'separators/file-after',
          'statistics/notes',
          'text-to-markdown/tables-unconverted',
          'text-to-markdown/nested-lists-unconverted',
          'title-links/override-separator',
          'title-links/suffix-markers',
        ],
      },
      {
        file: 'main/3-links-back.scriv',
        shows: ['general-options/remove-trailing-whitespace', 'general-options/back-links'],
      },
      {
        file: 'main/4-pandoc',
        settles: [
          'footnotes-comments/html-annotations',
          'markdown-options/html-compatible',
          'text-to-markdown/cell-bar',
          'section-layouts/uppercase-after-page-breaks',
          'statistics/synopses',
          'tables/stitch',
          'tables/stitch-blank-row',
          'title-links/newlines-only',
        ],
      },
      {
        file: 'main/5-paragraph-spacing',
        settles: [
          'general-options/plain-back-links',
          'section-layouts/text-spacing',
          'section-layouts/part-spacing',
          'statistics/annotations',
          'styles/paragraph-spacing',
          'title-links/exclude-suffix',
          'transformations/superscript-ordinals',
        ],
      },
      { file: 'main/5-paragraph-spacing.scriv', shows: ['general-options/plain-back-links'] },
      {
        file: 'main/6-plain-text-markup',
        settles: [
          'file-types/plain-text',
          'footnotes-comments/comment-format',
          'footnotes-comments/comments-as-annotations',
          'statistics/no-spaces',
        ],
      },
      {
        file: 'main/7-whitespace-margin',
        settles: [
          'text-to-markdown/script-elements',
          'transformations/all-whitespace-margin',
          'transformations/outline-indent',
        ],
      },
      { file: 'main/7b-whitespace', settles: ['transformations/all-whitespace'] },
      { file: 'main/7b-whitespace.scriv', shows: ['transformations/all-whitespace'] },
      { file: 'main/7c-spacing-and-indents', settles: ['transformations/spacing-and-indents'] },
      {
        file: 'main/saved.scriv',
        shows: [
          'footnotes-comments/html-annotations',
          'footnotes-comments/html-annotations-elsewhere',
          'markdown-options/html-compatible',
          'section-layouts/uppercase-after-page-breaks',
          'statistics/synopses',
          'statistics/annotations',
          'statistics/no-spaces',
          'tables/stitch',
          'tables/stitch-blank-row',
          'title-links/suffix-markers',
          'transformations/superscript-ordinals',
        ],
      },
      { file: 'main/settings-off.scriv' },
    ],
  },
  {
    part: 'B',
    project: 'sitting-1',
    outputs: [
      {
        file: 'parts/part-styles',
        settles: [
          'general-options/remove-footnotes',
          'general-options/remove-comments',
          'section-layouts/metadata-style',
          'section-layouts/synopsis-style',
          'section-layouts/subtitles-style',
          'section-layouts/notes-style',
          'text-to-markdown/remove-links',
        ],
      },
      {
        file: 'parts/saved.scriv',
        shows: [
          'section-layouts/metadata-style',
          'section-layouts/synopsis-style',
          'section-layouts/subtitles-style',
          'section-layouts/notes-style',
        ],
      },
    ],
  },
  {
    part: 'C',
    project: 'sitting-3',
    outputs: [
      {
        file: 'levels/1-matter',
        settles: ['contents/back-matter', 'section-types/subdocument-type'],
      },
      {
        file: 'levels/1b-matter-counted',
        settles: ['statistics/exclude-front-matter', 'statistics/exclude-back-matter'],
      },
      {
        file: 'levels/2-group-complete',
        settles: [
          'contents/matter-of-group',
          'placeholders-items/level-title-in-group',
          'placeholders-project/document-count-in-group',
        ],
      },
      { file: 'levels/3-group-loose' },
      { file: 'levels/4-collection', settles: ['placeholders-project/compile-group-other'] },
      { file: 'levels/types-deleted.scriv' },
    ],
  },
  {
    part: 'D',
    project: 'sitting-2',
    outputs: [
      { file: 'groups/00-setup.scriv' },
      { file: 'groups/01-collection-loose' },
      { file: 'groups/02-collection-loose-draft' },
      { file: 'groups/03-search-group', settles: ['contents/group-search'] },
      { file: 'groups/03b-search-group-complete' },
      { file: 'groups/04-selection-outside' },
      { file: 'groups/05-empty-group', nothingToCompile: true },
      { file: 'groups/06-no-label', settles: ['contents/filter-no-label'] },
      {
        file: 'groups/06b-no-status',
        settles: ['contents/filter-status', 'contents/filter-no-status'],
      },
      { file: 'groups/07-filter-selection', settles: ['contents/filter-selection'] },
      { file: 'groups/07-filter-selection.scriv', shows: ['contents/filter-selection'] },
      { file: 'groups/08-filter-search', settles: ['contents/filter-search'] },
      { file: 'groups/09-ready-untouched' },
      { file: 'groups/09-ready-untouched.scriv' },
      { file: 'groups/10-ready-yes', settles: ['contents/filter-checkbox'] },
      { file: 'groups/10b-ready-no' },
      { file: 'groups/10c-checked-yes' },
      { file: 'groups/10d-checked-no' },
      { file: 'groups/12-duplicates' },
      { file: 'groups/12b-changed' },
      { file: 'groups/12d-binder-only', nothingToCompile: true },
      { file: 'groups/12f-quote' },
      { file: 'groups/12g-line', nothingToCompile: true },
      { file: 'groups/13-search-all-words' },
      { file: 'groups/13b-search-exact-phrase' },
      { file: 'groups/13c-search-whole-word' },
      { file: 'groups/14-list-none', settles: ['contents/filter-list'] },
      { file: 'groups/14-list-none.scriv' },
      { file: 'groups/12c-made', settles: ['contents/scope-all'] },
      { file: 'groups/12e-dot', nothingToCompile: true },
      { file: 'groups/13d-search-regex' },
      { file: 'groups/13e-search-included', settles: ['contents/include-in-compile'] },
      { file: 'groups/13f-search-excluded', nothingToCompile: true },
      { file: 'groups/13g-scope-excluded', settles: ['contents/scope-excluded'] },
      { file: 'groups/15-locked-back-mmd', settles: ['contents/lock-back-matter'] },
      { file: 'groups/15b-locked-back-other' },
      { file: 'groups/15-locked-back.scriv', shows: ['contents/lock-back-matter'] },
      { file: 'groups/11-label-gone', nothingToCompile: true },
      { file: 'groups/11-label-gone.scriv' },
      { file: 'groups/11b-no-label-after' },
      { file: 'groups/11c-status-gone', nothingToCompile: true },
      { file: 'groups/11c-status-gone.scriv' },
      {
        file: 'groups/16-group-kept.scriv',
        settles: ['contents/group-kept'],
        shows: ['contents/group-kept'],
      },
      { file: 'groups/16b-group-reopened.scriv' },
    ],
  },
  {
    part: 'E',
    project: 'sitting-1',
    outputs: [
      {
        file: 'ebook/1-contents-untitled',
        extension: 'epub',
        settles: [
          'section-layouts/hide-in-contents',
          'table-of-contents/contents',
          'table-of-contents/flat',
          'table-of-contents/bold-top-level',
        ],
      },
      {
        file: 'ebook/1-contents-untitled.scriv',
        shows: ['table-of-contents/flat', 'table-of-contents/bold-top-level'],
      },
      { file: 'ebook/2-contents-titled', extension: 'epub', settles: ['table-of-contents/title'] },
      { file: 'ebook/3-contents-off', extension: 'epub' },
      { file: 'ebook/3b-contents-off-md', settles: ['table-of-contents/generate'] },
      { file: 'ebook/saved.scriv' },
    ],
  },
  {
    part: 'F',
    project: 'sitting-2',
    outputs: [
      { file: 'types/01-page-break-md' },
      {
        file: 'types/02-page-break-latex',
        extension: 'tex',
        settles: ['file-types/mmd-latex', 'separators/page-break-elsewhere'],
      },
      {
        file: 'types/03-page-break-pdf',
        extension: 'pdf',
        settles: ['file-types/mmd-pdf'],
        mayMiss: NEEDS_TOOL,
      },
      { file: 'types/04-page-break-html', extension: 'html', settles: ['file-types/mmd-html'] },
      { file: 'types/04b-page-break-odt', extension: 'odt', settles: ['file-types/mmd-odt'] },
      { file: 'types/04c-page-break-odf', extension: 'fodt', settles: ['file-types/mmd-odf'] },
      {
        file: 'types/04d-page-break-docx',
        extension: 'docx',
        settles: ['file-types/pandoc-docx'],
        mayMiss: NEEDS_TOOL,
      },
      {
        file: 'types/04e-page-break-docbook',
        extension: 'xml',
        settles: ['file-types/pandoc-docbook'],
        mayMiss: NEEDS_TOOL,
      },
      {
        file: 'types/04f-page-break-epub',
        extension: 'epub',
        settles: ['file-types/pandoc-epub', 'table-of-contents/depth'],
        mayMiss: NEEDS_TOOL,
      },
      { file: 'types/05-latex-class', extension: 'tex', settles: ['markdown-options/latex-class'] },
      { file: 'types/05b-latex-class-pdf', extension: 'pdf', mayMiss: NEEDS_TOOL },
      {
        file: 'types/06-latex-custom',
        extension: 'tex',
        settles: [
          'markdown-options/latex-header',
          'markdown-options/latex-begin',
          'markdown-options/latex-footer',
        ],
      },
      { file: 'types/06b-latex-custom-pdf', extension: 'pdf', mayMiss: NEEDS_TOOL },
      { file: 'types/06-latex-custom.scriv' },
      { file: 'types/08-latex-md' },
      { file: 'types/07-latex-class-header', extension: 'tex' },
      {
        file: 'types/10-pandoc-on-html',
        extension: 'html',
        settles: ['markdown-options/pandoc-syntax-elsewhere'],
      },
      { file: 'types/10b-pandoc-on-latex', extension: 'tex' },
      { file: 'types/11-html-notes-md' },
      { file: 'types/11b-html-notes-html', extension: 'html' },
      { file: 'types/11c-html-notes-epub', extension: 'epub', mayMiss: NEEDS_TOOL },
      {
        file: 'types/11d-html-notes-latex',
        extension: 'tex',
        settles: ['footnotes-comments/html-annotations-elsewhere'],
      },
      { file: 'types/11e-html-notes-odt', extension: 'odt' },
      { file: 'types/11f-html-notes-docx', extension: 'docx', mayMiss: NEEDS_TOOL },
      { file: 'types/12-front-lock', extension: 'tex', settles: ['contents/lock-front-matter'] },
      { file: 'types/12b-front-lock-md' },
      { file: 'types/12c-front-lock-html', extension: 'html' },
      { file: 'types/13-current-type.scriv' },
      { file: 'types/14-latex-only', extension: 'tex' },
      { file: 'types/14-latex-only.scriv' },
    ],
  },
  {
    part: 'G',
    project: 'sitting-1',
    outputs: [
      {
        file: 'edits/every-pane.scriv',
        shows: ['processing/arguments', 'processing/environment'],
      },
      { file: 'edits/table-images' },
      { file: 'edits/ends-in-raw' },
      { file: 'edits/no-statistics' },
      { file: 'edits/no-statistics-notes' },
      { file: 'edits/metadata-document' },
      { file: 'edits/new-format-window', extension: 'png' },
      { file: 'edits/new-format.scriv' },
      { file: 'edits/field-renamed' },
      { file: 'edits/field-renamed.scriv' },
      { file: 'edits/search-index.scriv' },
      { file: 'edits/snapshot-deleted.scriv' },
      { file: 'edits/trash-before.scriv' },
      { file: 'edits/trash-message', extension: 'png' },
      { file: 'edits/trash-after.scriv' },
      { file: 'edits/other-language', settles: ['placeholders-project/language'] },
    ],
  },
  {
    part: 'H',
    project: 'imported-items',
    outputs: [
      {
        file: 'imported/draft-image',
        mayMiss: 'step 3 leaves it out where Scrivener takes no image in the Draft',
      },
      { file: 'imported/imported-items.scriv' },
    ],
  },
];

/** The kinds of text that a compile counts alone, each the title of a folder of `sitting-5`. */
export const COUNTED = [
  'Plain',
  'Footnote',
  'Comment',
  'Annotation',
  'List',
  'Table',
  'Image',
  'Metadata',
  'Placeholder',
] as const;

/** The last line of the Draft of `sitting-4`. */
export const LAST_LINE = 'The end of the samples.';

/** The word that a person types in a new nested table of `sitting-4`, before the first copy. */
const NESTED = 'inner';

/** The words that a person types in the edits of `sitting-4`, each in a document of its own. */
const TYPED = [
  'Added merged',
  'Added quote',
  'Added item',
  'Added heading',
  'Added nested',
  'Added note',
  'Said today',
];

/** What a compile of all the samples holds: a line of its layouts, one of its notes, and its last. */
const SAMPLES = ['Level 7: ', 'A kept comment.', LAST_LINE];

/** What a compile of the rich text holds, from its first document and its last. */
const RICH_TEXT = ['underlined', 'After the emptied one.', 'and text after it.'];

/** The line that a person types in the project that `scriv-tools project new` makes. */
const OWN_LINES = ['The first line.', 'The second line.'];

/** The two compiles of each kind of text: with all text counted, and with the main text alone. */
const COUNTS: readonly SittingOutput[] = COUNTED.flatMap((kind) =>
  ['all', 'main'].map((counts) => ({
    file: `counts/${kind.toLowerCase()}-${counts}`,
    holds: ['Words: ', 'Characters: '],
  })),
);

/**
 * The parts of the second sitting, in their order: the ones that settle the most for their time first.
 * Their letters go on from those of the first sitting.
 */
export const SECOND_SITTING: readonly SittingPart[] = [
  {
    part: 'I',
    project: 'sitting-4',
    outputs: [
      { file: 'samples/1-samples', holds: SAMPLES },
      { file: 'samples/2-bare', holds: SAMPLES },
      { file: 'samples/3-rich-text', holds: RICH_TEXT },
      { file: 'samples/4-rich-text-trimmed', holds: RICH_TEXT },
    ],
  },
  {
    part: 'J',
    project: 'sitting-4',
    outputs: [
      { file: 'edits/before.scriv', holds: [NESTED] },
      { file: 'edits/after.scriv', holds: [NESTED, ...TYPED] },
    ],
  },
  {
    part: 'K',
    project: 'sitting-5',
    outputs: [
      { file: 'contents/1-nested', extension: 'epub' },
      { file: 'contents/2-flat', extension: 'epub' },
    ],
  },
  {
    part: 'L',
    project: 'own-blank',
    outputs: [
      { file: 'own/1-github', holds: OWN_LINES },
      { file: 'own/2-multimarkdown', holds: OWN_LINES },
      { file: 'own/3-default', holds: OWN_LINES },
      { file: 'own/saved.scriv', holds: OWN_LINES },
    ],
  },
  {
    part: 'M',
    project: 'sitting-5',
    outputs: COUNTS.map((output, index) =>
      index === 0 ? { ...output, settles: ['placeholders-project/count-unsettled'] } : output,
    ),
  },
];

/** The unproven options whose effect no output settles, each with the reason. */
export const NOT_IN_SITTING: Partial<Record<SettingId, string>> = {
  'text-to-markdown/inner-list-item':
    'The recorded lists of two levels show what the compile writes.',
  'placeholders-project/dates-language':
    'It is what GrimSpec writes for a language that it does not know, so Scrivener shows nothing.',
  'placeholders-pages/include-file-notes':
    'It is what the compile leaves out of a file of another program.',
  'placeholders-project/number-words-language':
    'It is what the compile writes for a language that Unicode does not know.',
  'processing/old-command': 'Scrivener 3.5.2 has no control that writes it.',
  'processing/run': 'It is a tool that a person adds, which writes what the tool writes.',
  'processing/arguments': 'They change what that tool does. The sitting shows their form alone.',
  'processing/environment': 'It changes what that tool does. The sitting shows its form alone.',
  'processing/script-or-path':
    "The formats of the Scrivener manual's project, saved on the Mac, show its form.",
  'processing/shell':
    "The formats of the Scrivener manual's project, saved on the Mac, show its form.",
  'separators/custom-after-run-on':
    'The second sitting shows * * * alone after a list that a suffix runs on into, and no other text.',
  'section-layouts/title-spacing-no-link':
    'Each title of the sitting with paragraph spacing of its own has the ID of its document after it.',
};

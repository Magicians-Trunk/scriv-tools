/** The trials of the file types. */
import type { PaneTrials, Trial } from '../setting-trial.ts';
import { RICH } from './rich-project.ts';

const TYPE = 'CompileFormat/SupportedTypes/Type';

/** A format that compiles to one other file type. */
const only = (type: string) => ({ set: { [TYPE]: type } });

/** A format that compiles to one type of Markdown, and stops with plain text in its place. */
const markdown = (type: string): Trial => ({ base: only('txt'), stopsOff: true, ...only(type) });

/** Another name and ID of the format, in the format and in the settings that name it. */
const renamed: Trial = {
  base: RICH,
  format: (format) => void Object.assign(format, { name: 'Other', id: 'OTHER' }),
  compile: (settings) => {
    settings.formats = settings.formats.map((choices) => ({ ...choices, id: 'OTHER' }));
    settings.lastUsedFormats = { mmd: 'OTHER' };
  },
};

export const fileTypesTrials = {
  'format-name': renamed,
  markdown: markdown('mmd'),
  'plain-text': only('txt'),
  'mmd-latex': markdown('mmd-latex'),
  'mmd-html': markdown('mmd-html'),
  'mmd-odt': markdown('mmd-odt'),
  'mmd-odf': markdown('mmd-odf'),
  'mmd-pdf': markdown('mmd-pdf'),
  'pandoc-docx': markdown('pandoc-docx'),
  'pandoc-docbook': markdown('pandoc-docbook'),
  'pandoc-epub': markdown('pandoc-epub'),
} satisfies PaneTrials;

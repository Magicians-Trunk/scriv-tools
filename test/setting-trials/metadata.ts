/** The trials of the Metadata tab. */
import type { PaneTrials } from '../setting-trial.ts';

const METADATA = 'CompileSettings/ProjectSettings/MetaData';

export const metadataTrials = {
  title: { set: { [`${METADATA}/ProjectTitle`]: 'Other' } },
  'abbreviated-title': {
    base: { text: '<$abbr_title>' },
    set: { [`${METADATA}/ProjectAbbreviatedTitle`]: 'Oth' },
  },
  authors: { set: { [`${METADATA}/Authors/Author`]: 'Bo Reed' } },
  forename: { base: { text: '<$forename>' }, set: { [`${METADATA}/Forename`]: 'Bo' } },
  surname: { base: { text: '<$surname>' }, set: { [`${METADATA}/Surname`]: 'Reed' } },
  'markdown-metadata': {
    compile: ({ projectSettings }) =>
      void projectSettings.metadata!.mmd.push({ key: 'K', value: 'v' }),
  },
  'markdown-metadata-order': {
    compile: ({ projectSettings }) =>
      void (projectSettings.metadata!.mmd = projectSettings.metadata!.mmd.toReversed()),
  },
  'metadata-document': { base: { text: 'Key: value' }, item: { title: 'Metadata' } },
} satisfies PaneTrials;

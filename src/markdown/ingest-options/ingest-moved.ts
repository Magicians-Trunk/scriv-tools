/** The ingest's options that say how it pairs a file that moved with the items it came from. */
import {
  COMPARED_WITH,
  FULL_LIKENESS,
  LIKENESS,
  RENAME_LIMIT,
} from '../../git/moved-files-settings.ts';
import { taken } from './ingest-option.ts';
import type { IngestOptionEntries } from './ingest-option.ts';

/** Where the list found the settings of the pairing of moved files. */
const MOVED = 'scriv-tools: the Source step, movedFilesSettings';

export const movedFiles = {
  'moved-compare-with': {
    name: 'Compare the last commit with',
    place: 'source-step',
    group: 'Moved files',
    values: { kind: 'choice', choices: [COMPARED_WITH.index, COMPARED_WITH.workingTree] },
    default: COMPARED_WITH.index,
    changes:
      'Where a moved file counts: once git has it in the index, or at once in the working tree.',
    sources: [MOVED],
    state: taken('source/movedFiles/compareWith'),
  },
  'moved-likeness': {
    name: 'Likeness of a moved file',
    place: 'source-step',
    group: 'Moved files',
    values: { kind: 'number', min: 1, max: FULL_LIKENESS },
    default: `${LIKENESS}`,
    changes:
      'How alike two files must be, in percent, to pair as one file that moved. The ingest asks about a pair whose bytes differ.',
    sources: [MOVED],
    state: taken('source/movedFiles/likeness'),
  },
  'moved-limit': {
    name: 'Rename limit',
    place: 'source-step',
    group: 'Moved files',
    values: { kind: 'number', min: 0 },
    default: `The repository's status.renameLimit, else its diff.renameLimit, else ${RENAME_LIMIT}.`,
    changes:
      'When more pairs of files are left than its square, only files with the same bytes or the same name pair. 0 is no limit.',
    sources: [MOVED],
    state: taken('source/movedFiles/limit'),
  },
} as const satisfies IngestOptionEntries;

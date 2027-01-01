/** The trials of the placeholders that count. */
import { link } from '../rtf-builder.ts';
import type { PaneTrials } from '../setting-trial.ts';

export const placeholdersNumbersTrials = {
  aon: {
    items: [
      {
        id: 'P',
        type: 'Folder',
        title: 'P',
        children: [{ id: 'A', title: 'A', text: '<$aon>' }],
      },
    ],
  },
  'hn-level': { text: '<$hn_level1>' },
  'upper-ahn': { text: '<$AHN>' },
  restart: { base: { text: '<$n> <$n>' }, text: '<$n> <$rst><$n>' },
  'restart-counter': { base: { text: '<$n> <$n>' }, text: '<$n> <$rst_n><$n>' },
  'restart-stream': { base: { text: '<$n:fig> <$n:fig>' }, text: '<$n:fig> <$rst_fig><$n:fig>' },
  'restart-hn': {
    base: {
      items: [
        { id: 'A', title: 'A', text: '<$hn>' },
        { id: 'B', title: 'B', text: '<$hn>' },
      ],
    },
    items: [
      { id: 'A', title: 'A', text: '<$hn>' },
      { id: 'B', title: 'B', text: '<$rst_hn><$hn>' },
    ],
  },
  stream: { text: '<$n:fig>' },
  'stream-current': { base: { text: '<$n:fig>' }, text: '<$n:fig><$n#fig>' },
  'linked-number': {
    base: { text: '<$n:fig>' },
    text: `<$n:fig>${link('scrivlnk://A', '<$n#fig>')}`,
  },
  'keyed-number': { base: { text: '<$n:fig><$n:fig>' }, text: '<$n:fig:a><$n:fig:a>' },
  'number-reference': {
    base: { text: '<$n:fig:a><$n:fig:b>' },
    text: '<$n:fig:a><$n:fig:b><$n#fig:a>',
  },
} satisfies PaneTrials;

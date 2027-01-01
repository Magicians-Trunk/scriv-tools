import { describe, expect, it } from 'vite-plus/test';
import { alertTrip, wordsGone } from '../../test/random-alerts.ts';
import type { AlertTrip } from '../../test/random-alerts.ts';

/** The made-up documents that go through each intake and format, by their seeds, some to a test. */
const SEEDS = Array.from({ length: 15 }, (_, at) => [2 * at + 1, 2 * at + 2]);

describe.each(['GitHub', 'MultiMarkdown'])(
  'made-up alerts, quotes, footnotes, links and struck text, in the %s format',
  (format) => {
    describe.each(['plain', 'rules'] as const)('taken in by the %s intake', (intake) => {
      it.each(SEEDS.map((seeds) => ({ seeds })))(
        'come back the same, or with each change named, and settle: seeds $seeds',
        async ({ seeds }) => {
          const trips: AlertTrip[] = [];
          for (const seed of seeds) {
            trips.push(await alertTrip(seed, intake, format));
          }
          const came = trips.filter(({ stops }) => stops.length === 0);
          expect(came.length).toBeGreaterThan(0);
          expect(came.filter(({ isSame, said }) => !isSame && said.length === 0)).toEqual([]);
          const gone = came.filter((trip) => wordsGone(trip).length > 0);
          expect(gone.filter(({ said }) => !said.join().includes('does not come in'))).toEqual([]);
          expect(came.filter(({ again }) => again.length > 0)).toEqual([]);
        },
      );
    });
  },
);

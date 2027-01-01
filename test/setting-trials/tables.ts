/** The trials of the Tables pane. */
import { PARA, PLAIN, table } from '../rtf-builder.ts';
import type { PaneTrials } from '../setting-trial.ts';

const TABLES = 'CompileFormat/Tables';

/** Two tables of one column, with an empty line between them. */
const ONE = `${table([[{ text: 'a' }], [{ text: 'b' }]])}${PLAIN}`;
const TWO = `${ONE}${PARA}${ONE}`;

export const tablesTrials = {
  stitch: {
    base: { text: TWO },
    set: { [`${TABLES}/StitchTables`]: 'Yes' },
  },
  'stitch-blank-row': {
    base: { text: TWO, set: { [`${TABLES}/StitchTables`]: 'Yes' } },
    set: { [`${TABLES}/StitchTables@BlankRowBetween`]: 'Yes' },
  },
} satisfies PaneTrials;

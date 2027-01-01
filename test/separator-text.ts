/** A format with a custom separator between its texts, for tests. */
import type { Scrformat } from '../src/compile/scrformat.ts';
import { layouts } from './compile-project.ts';
import { separators } from './fixture.ts';
import { bare } from './round-trip.ts';

/** A format of bare sections with a custom separator between texts, of the format or of their layout. */
export const separatedBy =
  (text: string, of: 'format' | 'layout' = 'format') =>
  (format: Scrformat): void => {
    bare(format);
    const custom = { ...separators('Single'), between: { type: 'Custom', text } };
    if (of === 'layout') {
      layouts(format).textSection.separators = { useDefault: false, ...custom };
    } else {
      format.separatorSettings.textSeparators = custom;
    }
  };

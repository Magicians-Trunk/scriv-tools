import { field } from './fixture.ts';

/** A raw markup style of a compile format, with a space of its own after each paragraph. */
export const SPACED_RAW = {
  name: 'Raw',
  id: 'F-RAW',
  type: 'Para',
  rawMarkup: true,
  format: field('\\pard\\sa240 x'),
} as const;

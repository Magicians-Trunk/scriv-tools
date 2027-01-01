/** The Short format, which a new Date field takes. */
export const SHORT_DATE = 'Short';
/** The format of a medium date with a time. */
export const MEDIUM_DATE_TIME = 'Medium+Time';
/** The Custom format, which `dateFormat` spells out. */
export const CUSTOM_DATE = 'Custom';
/** The formats a change gives a Date field, in the order of Scrivener's menu. */
export const DATE_TYPES = [
  SHORT_DATE,
  'Medium',
  'Long',
  'Full',
  'Short+Time',
  MEDIUM_DATE_TIME,
  'Long+Time',
  'Full+Time',
  'TimeOnly',
  CUSTOM_DATE,
] as const;
/** A format of a Date field. */
export type DateType = (typeof DATE_TYPES)[number];

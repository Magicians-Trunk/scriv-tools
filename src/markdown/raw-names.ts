/** The names of the raw markup styles that an ingest and an uncompile make. */

/** The name of the style, which a number follows where another style has the name. */
export const RAW_STYLE = 'Raw Markup';

/** The style's name, with the number that can follow it. */
const RAW_NAME = new RegExp(`^${RAW_STYLE}(?: \\d+)?$`);

/** Whether a style that a project lacks has the name of a raw markup style to make. */
export const isRawName = (name: string): boolean => RAW_NAME.test(name);

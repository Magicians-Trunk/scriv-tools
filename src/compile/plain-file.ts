/** A compiled file's text, with what an editor or git changes on its own taken out. */

/** A line end as Windows or an old Mac writes it. */
const OTHER_LINE_END = /\r\n?/g;

/** The byte order mark that some editors put at the start of a file. */
const BYTE_ORDER_MARK = /^\uFEFF/;

/**
 * A file's text with the line ends that the compile writes, and no byte order mark. An editor or
 * git can change those, which changes nothing that the file says.
 */
export const plainFile = (text: string) =>
  text.replace(BYTE_ORDER_MARK, '').replace(OTHER_LINE_END, '\n');

/** The line ends at the end of a file. */
const LAST_LINE_ENDS = /\n+$/;

/**
 * A file's text as `plainFile` gives it, without the line ends at its end. An editor adds one there,
 * and an uncompile takes none of them for a change.
 */
export const endedFile = (text: string) => plainFile(text).replace(LAST_LINE_ENDS, '');

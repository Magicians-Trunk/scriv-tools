/**
 * The first line of an alert of GitHub's Markdown, which names its kind, such as `[!NOTE]`, in the text
 * of its quote.
 */
export const ALERT_LINE_START = /^\[!(?<alert>[a-z]+)\][ \t]*\n/i;

/** The same line where the text under it is on a line of its own, and stands after no hard line break. */
export const ALERT_OVER_TEXT = /^\[!(?<alert>[a-z]+)\][ \t]?\n/i;

/** The same line in the Markdown of a file, with its quote mark. */
export const ALERT_LINE = /^> ?\[![a-z]+\][ \t]*(?:\n|$)/i;

/** Whether the text of a block is an alert: a quote whose first line names its kind, and nothing else. */
export const isAlertText = (text: string): boolean => ALERT_LINE.test(text);

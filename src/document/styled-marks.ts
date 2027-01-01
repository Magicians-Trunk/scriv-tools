/** What a Markdown style changes in a finished compile. */
import type { BoundText } from '../rtf/bound-text.ts';
import { keptDashItems } from './dash-items.ts';
import type { MarkdownStyle } from './markdown-style.ts';
import { measuredTables } from './measured-tables.ts';

/** A finished compile with the items and the tables that a style can write only by the final text. */
export const inMarkdownStyle = (text: BoundText, style?: MarkdownStyle): BoundText =>
  measuredTables(keptDashItems(text, style), style);

/** The words and groups of an RTF document's header: its settings, and the groups of its tables. */
import type { RtfToken } from './rtf-syntax.ts';
import { TABLE_GROUPS } from './rich-text-tables.ts';

/** Words that set document settings, wherever they are. */
export const DOCUMENT_WORDS = new Set([
  'rtf',
  'ansi',
  'mac',
  'pc',
  'pca',
  'ansicpg',
  'cocoartf',
  'cocoasubrtf',
  'cocoatextscaling',
  'cocoaplatform',
  'deff',
  'deftab',
  'paperw',
  'paperh',
  'margl',
  'margr',
  'margt',
  'margb',
  'vieww',
  'viewh',
  'viewkind',
  'viewscale',
  'readonlydoc',
]);

/** Whether the token belongs in a document's header: a setting, a table, or a new line. */
export function inHeader(token: RtfToken): boolean {
  if (token.kind === 'text') {
    return /^[\r\n]*$/.test(token.text);
  }
  if (token.kind === 'control') {
    return DOCUMENT_WORDS.has(token.word) || token.word === 'uc';
  }
  if (token.kind !== 'group') {
    return false;
  }
  const [first] = token.tokens;
  return first?.kind === 'control' && TABLE_GROUPS.has(first.word);
}

/**
 * The header of a rewritten document, kept as its source wrote it: its tables with the entries
 * the new text needs added at their ends, so every entry already there keeps its number.
 */
import { addedEntries } from './rich-text-header.ts';
import type { Tables } from './rich-text-header.ts';
import { same } from './rich-text.ts';
import type { ListDefinition, RichDocument } from './rich-text.ts';
import type { RtfToken } from './rtf-syntax.ts';
import { firstWord } from './rtf-text.ts';

/**
 * The source's header, its font and colour tables with what the document's text adds at their
 * ends, and its lists likewise, so every entry already there keeps its number. Nothing when the
 * document's settings changed, its own tables are not the source's with entries added, or a table
 * that needs an entry is not there.
 */
export function keptHeader(
  original: RichDocument,
  document: RichDocument,
  tables: Tables,
  header: RtfToken[],
): RtfToken[] | undefined {
  const { paragraphs: _, fonts, colors, lists, listOverrides, ...settings } = original;
  const { paragraphs: __, fonts: newFonts, colors: newColors, ...rest } = document;
  const { lists: newLists, listOverrides: newOverrides, ...wanted } = rest;
  const extended = extendsList(fonts, newFonts) && extendsList(colors, newColors);
  if (!same(settings, wanted) || !extended) {
    return undefined;
  }
  // The rewrite writes a document with no colour table as though it listed only the automatic
  // colour.
  const listsChanged = !same(lists, newLists) || !same(listOverrides, newOverrides);
  const missing = addedEntries(
    tables,
    fonts.length,
    Math.max(colors.length, 1),
    listsChanged
      ? { lists: newLists, listOverrides: newOverrides, kept: keptList(lists, header) }
      : undefined,
  );
  const kept = header.map((token) => {
    if (token.kind !== 'group') {
      return token;
    }
    const table = firstWord(token);
    for (const [name, entries] of missing) {
      if (name !== table) {
        continue;
      }
      missing.delete(name);
      if (entries.table) {
        return { ...token, tokens: [token.tokens[0]!, ...entries.tokens] };
      }
      return { ...token, tokens: [...token.tokens, ...entries.tokens] };
    }
    return token;
  });
  // A table the source does not have goes after the ones it does.
  for (const [name, { table }] of missing) {
    if (!table) {
      continue;
    }
    missing.delete(name);
    kept.push(...table);
  }
  return [...missing.values()].some((entries) => entries.needed) ? undefined : kept;
}

/**
 * The source's own entry for a list the document has as the source read it, so that an edit
 * leaves the bytes of the lists it does not change as they were.
 */
function keptList(lists: ListDefinition[], header: RtfToken[]) {
  const table = header.find((token) => token.kind === 'group' && firstWord(token) === 'listtable');
  const entries = table?.kind === 'group' ? table.tokens : [];
  return (list: ListDefinition) => {
    const was = lists.find(({ id }) => id === list.id);
    if (!was || !same(was, list)) {
      return undefined;
    }
    return entries.find(
      (entry) =>
        entry.kind === 'group' &&
        firstWord(entry) === 'list' &&
        entry.tokens.some(
          (word) => word.kind === 'control' && word.word === 'listid' && word.parameter === list.id,
        ),
    );
  };
}

/** Whether `after` is `before` with entries added at its end. */
export function extendsList<T>(before: T[], after: T[]): boolean {
  return same(before, after.slice(0, before.length));
}

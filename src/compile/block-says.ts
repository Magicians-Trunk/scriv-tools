/** What the blocks of Markdown say, so that a file and a compile compare by it, whatever their form. */
import type { Root } from 'mdast';
import { evenTables } from '../markdown/even-tables.ts';
import { markdownTree } from '../markdown/markdown-tree.ts';
import type { CompiledChange } from './compiled-changes.ts';
import type { FileLinks } from './page-links.ts';
import { listStand, standsAlone, withoutNumber } from './list-stands.ts';
import type { ListStand } from './list-stands.ts';
import type { ReadFile } from './recompile.ts';
import type { StylesBack } from './styles-back.ts';
import { bringsHeadingAlone } from './table-reasons.ts';

/** What a tree of Markdown says, whatever its places. */
const treeSays = (tree: Root, links?: FileLinks): string =>
  JSON.stringify(evenTables(tree), (key, value) => {
    if (key === 'url' && links !== undefined) {
      return links.read(value);
    }
    return key === 'position' || key === 'data' ? undefined : value;
  });

/** What each block of a whole text says, with how a list holds it. */
export function wholeSays(markdown: string, { asTyped }: StylesBack, links?: FileLinks): string {
  const tree = markdownTree(markdown, asTyped);
  const says = tree.children.map((node) => {
    const stand = listStand(node);
    return [stand?.level, treeSays(withoutNumber({ ...tree, children: [node] }, stand), links)];
  });
  return JSON.stringify(says);
}

/**
 * A Markdown text as its tree, with no places, to compare what two texts say. Read as typed, where
 * the compile writes the text as it stands, an escape or a character reference says itself, so
 * `&amp;` and `&` say two things. Two addresses that `links` takes as one say one thing.
 */
export function said(
  markdown: string,
  { asTyped }: StylesBack,
  links?: FileLinks,
  stand?: ListStand,
): string {
  const tree = markdownTree(standsAlone(markdown, stand), asTyped);
  const says = treeSays(withoutNumber(tree, stand), links);
  return stand === undefined ? says : `${stand.level} ${says}`;
}

/** What a change's block now says, or none for a block that went. */
export const blockOf = (
  source: string,
  { now, stands }: CompiledChange,
  styles: StylesBack,
  links?: FileLinks,
) =>
  now === undefined
    ? undefined
    : said(source.slice(now.start, now.end), styles, links, stands?.now);

/**
 * Whether a change brings a table of a heading row alone, which the compile writes as another table. One in
 * a list item is raw markup, which the compile writes as it stands.
 */
export const bringsAlone = (was: string, markdown: string, change: CompiledChange): boolean =>
  change.stands?.now === undefined && bringsHeadingAlone(was, markdown, change);

/**
 * Whether a change's block says what it said, at the same depth of a list. A list that went on after a
 * block says the same as one of its own with that number.
 */
export function saysTheSame(
  { marked, links }: Pick<ReadFile, 'marked' | 'links'>,
  markdown: string,
  { was, now, stands }: CompiledChange,
  styles: StylesBack,
): boolean {
  if (was === undefined || now === undefined) {
    return false;
  }
  const [old, own] = [marked.text.slice(was.start, was.end), markdown.slice(now.start, now.end)];
  const level = stands?.now?.level ?? 0;
  const isSame = (one?: ListStand, other?: ListStand) =>
    said(old, styles, links, one) === said(own, styles, links, other);
  return (
    isSame(stands?.was, stands?.now) ||
    (level === (stands?.was?.level ?? 0) && isSame({ level }, { level }))
  );
}

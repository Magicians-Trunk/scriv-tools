/** Compiled text without what the character styles write around their runs, and that text put back. */
import type { InlineCode, Nodes } from 'mdast';
import { characterRuns, withoutKeysBeside } from '../markdown/character-runs.ts';
import type { ListLines } from '../markdown/character-runs.ts';
import type { Opening } from '../markdown/classify-steps.ts';
import { markdownTree } from '../markdown/markdown-tree.ts';
import type { StyleRun } from '../markdown/styled-text.ts';
import { tagsIn } from '../markdown/tag-places.ts';
import { spanOf } from '../markdown/typed-places.ts';
import type { BlockPlace } from './compiled-changes.ts';
import type { StylesBack } from './styles-back.ts';
import { edited } from './text-steps-back.ts';

/** The marks of a fence, which a text with a fenced code block holds. */
const FENCE_MARKS = /`{3}|~{3}/;

/** The places of the text outside its blocks of code, whose marks are the code's own. */
function outsideCode(text: string): BlockPlace[] {
  const code = FENCE_MARKS.test(text)
    ? markdownTree(text).children.filter(({ type }) => type === 'code')
    : [];
  const places = code.map(spanOf);
  return [...places, { start: text.length, end: text.length }].map(({ start }, at) => ({
    start: places[at - 1]?.end ?? 0,
    end: start,
  }));
}

/** The marks that start a tag or code in a sentence. */
const OWN_TEXT = /[<`]/;

/** The inline code among some nodes and the nodes in them. */
const codeIn = (nodes: readonly Nodes[]): InlineCode[] =>
  nodes.flatMap((node) =>
    node.type === 'inlineCode' ? [node] : 'children' in node ? codeIn(node.children) : [],
  );

/** The places of the HTML tags and of the code in the sentences of a text. */
function ownTexts(text: string): Record<'tags' | 'code', BlockPlace[]> {
  const nodes = OWN_TEXT.test(text)
    ? markdownTree(text).children.filter(({ type }) => type !== 'html')
    : [];
  return { tags: tagsIn(nodes).map(spanOf), code: codeIn(nodes).map(spanOf) };
}

/** Text without the text that the character styles write around their runs, and those runs. */
export function withoutCharacters(
  text: string,
  { characters, tagStyle }: Pick<StylesBack, 'characters' | 'tagStyle'>,
  listed?: ListLines,
) {
  const runs: StyleRun[] = [];
  let cut = '';
  let from = 0;
  const places = ownTexts(text);
  const all = outsideCode(text).flatMap((part) =>
    characterRuns(characters, text, { listed, ...places, part }),
  );
  const found = tagStyle === undefined ? all : withoutKeysBeside(all, characters);
  for (const { style, start, end } of found) {
    const { text: open, closing } = characters.find((opening) => opening.style === style)!;
    cut += text.slice(from, start);
    const own = text.slice(start + open.length, end - closing.length);
    runs.push({ style, start: cut.length, end: cut.length + own.length });
    cut += own;
    from = end;
  }
  return { text: cut + text.slice(from), runs };
}

/** The text of a place in text that `withoutCharacters` cut, with what the character styles wrote. */
export function textWithCharacters(
  cut: string,
  { start, end }: BlockPlace,
  runs: readonly StyleRun[],
  characters: readonly Opening[],
): string {
  const marks = runs
    .filter((run) => start <= run.start && run.end <= end)
    .flatMap((run) => {
      const { text, closing } = characters.find(({ style }) => style === run.style)!;
      return [
        { start: run.start - start, end: run.start - start, text },
        { start: run.end - start, end: run.end - start, text: closing },
      ];
    });
  return edited(cut.slice(start, end), marks);
}

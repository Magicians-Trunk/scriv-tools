/** Why the compile can't write the text of a change as a file has it, and what to change in the file. */
import type { Nodes, RootContent } from 'mdast';
import { markdownTree } from '../markdown/markdown-tree.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import type { StepToRunBack } from '../steps/runs-back.ts';
import { SMART_PUNCTUATION } from './compile-format.ts';
import type { BlockPlace, CompiledChange } from './compiled-changes.ts';
import { overlap } from './list-numbers.ts';
import type { NoMapBack } from './no-map-back.ts';
import { titledLinks } from './uncompile-links.ts';

/** Why bold or italic marks around a link stay out. */
const MARKS_AROUND: NoMapBack = {
  reason: 'refused',
  why: 'The compile writes the bold and italic marks of a link inside its brackets, so marks around a link have no place. To bring the text in, put the marks inside the brackets, as in [**word**](address).',
};

/** Why bold or italic marks inside a whole link stay out, where the marks of a look go around code and links. */
const MARKS_INSIDE: NoMapBack = {
  reason: 'refused',
  why: 'The compile writes the bold and italic marks of a whole link around it, so marks inside its brackets have no place. To bring the text in, put the marks around the link, as in **[word](address)**.',
};

/** What a read of some Markdown needs of the compile. */
interface WrittenForms {
  /** Whether the compile makes curly punctuation plain. */
  isPlain: boolean;
  /** Whether the compile writes the marks of a look around the code and the links in it. */
  isAround: boolean;
}

/** Whether a node is a link, or holds one. */
const holdsLink = (node: Nodes): boolean =>
  node.type === 'link' || ('children' in node && node.children.some(holdsLink));

/** Why each part of a node that no compile writes stays out. */
function formsIn(node: Nodes, compile: WrittenForms): NoMapBack[] {
  const { isPlain, isAround } = compile;
  if (!isAround && (node.type === 'strong' || node.type === 'emphasis') && holdsLink(node)) {
    return [MARKS_AROUND, ...titledLinks(node)];
  }
  if (node.type === 'link') {
    const [only, ...others] = node.children;
    const isInside =
      isAround && others.length === 0 && (only?.type === 'strong' || only?.type === 'emphasis');
    return [...(isInside ? [MARKS_INSIDE] : []), ...titledLinks(node)];
  }
  if (node.type === 'text') {
    const isSmart = isPlain && SMART_PUNCTUATION.some(([curly]) => node.value.search(curly) >= 0);
    return isSmart ? [{ reason: 'smart-punctuation' }] : [];
  }
  return 'children' in node ? node.children.flatMap((child) => formsIn(child, compile)) : [];
}

/** The blocks of some Markdown that places in it touch. */
const blocksAt = (markdown: string, places: readonly BlockPlace[]): RootContent[] =>
  markdownTree(markdown).children.filter(({ position }) =>
    places.some((place) =>
      overlap(place, { start: position!.start.offset!, end: position!.end.offset! }),
    ),
  );

/**
 * Why the compile can't write the text that some changes bring, each reason once. None where it
 * writes it. A form that the text had at the last commit is none of them, and the metadata holds no
 * Markdown.
 *
 * @param steps - The steps of the compile.
 * @param marked - The compile at the last commit.
 * @param markdown - The file now.
 * @param changes - The changes that compile otherwise.
 * @param isAround - Whether the compile writes the marks of a look around the code and links in it.
 */
export function wordReasons(
  steps: readonly StepToRunBack[],
  marked: BoundText,
  markdown: string,
  changes: readonly CompiledChange[],
  isAround: boolean,
): NoMapBack[] {
  const isPlain = steps.some(
    ({ type, bypassed, settings }) =>
      type === 'punctuation' && !bypassed && settings?.removeSmartPunctuation === true,
  );
  const forms = (text: string, places: readonly (BlockPlace | undefined)[]) =>
    blocksAt(
      text,
      places.flatMap((place) => place ?? []),
    )
      .flatMap((block) => formsIn(block, { isPlain, isAround }))
      .map((each) => [JSON.stringify(each), each] as const);
  const texts = changes.filter(({ part }) => part.kind !== 'metadata');
  const held = new Map(
    forms(
      marked.text,
      texts.map(({ was }) => was),
    ),
  );
  const came = new Map(
    forms(
      markdown,
      texts.map(({ now }) => now),
    ),
  );
  return [...came].flatMap(([key, each]) => (held.has(key) ? [] : [each]));
}

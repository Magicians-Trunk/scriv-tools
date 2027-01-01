/** What a Markdown file means to a reader, whatever the form that it is written in. */
import type { Nodes, PhrasingContent } from 'mdast';
import { parsedFile } from './file-tree.ts';
import { frontMatter } from './front-matter.ts';
import { parsedTree } from './markdown-tree.ts';

/** A run of text that a reader sees, with the marks around it. */
type Run = Record<string, unknown>;

/** The runs of text of a paragraph, each with its marks, joined where the marks are the same. */
function runsOf(nodes: readonly PhrasingContent[], marks: Run = {}): Run[] {
  const runs = nodes.flatMap((node): Run[] => {
    if ('children' in node) {
      const link = node.type === 'link' ? { url: node.url, title: node.title ?? null } : {};
      return runsOf(node.children, { ...marks, ...link, [node.type]: true });
    }
    if (node.type === 'footnoteReference') {
      return [{ ...marks, type: node.type }];
    }
    const { position: _, data: __, ...own } = node as Nodes & { data?: unknown };
    return [{ ...marks, ...own }];
  });
  const joined: Run[] = [];
  for (const run of runs) {
    const last = joined.at(-1);
    const { value: _, ...look } = run;
    const { value: __, ...before } = last ?? {};
    if (last && run['type'] === 'text' && sorted(look) === sorted(before)) {
      last['value'] = `${String(last['value'])}${String(run['value'])}`;
    } else {
      joined.push({ ...run });
    }
  }
  return joined;
}

/** A run's marks as text, in one order. */
const sorted = (run: Run) =>
  JSON.stringify(Object.entries(run).toSorted(([a], [b]) => a.localeCompare(b)));

/** What a block means, without the form that it is written in, such as the spacing of a list. */
function meaningOf(node: Nodes): unknown {
  if (node.type === 'paragraph' || node.type === 'heading' || node.type === 'tableCell') {
    const depth = node.type === 'heading' ? { depth: node.depth } : {};
    return { type: node.type, ...depth, runs: runsOf(node.children).map(sorted) };
  }
  const {
    position: _,
    spread: __,
    align,
    children,
    identifier: ___,
    label: ____,
    ...own
  } = {
    spread: undefined,
    align: undefined,
    identifier: undefined,
    label: undefined,
    ...node,
  } as Record<string, unknown>;
  return {
    ...own,
    ...(Array.isArray(align) ? { align: align.map((side) => side ?? 'left') } : {}),
    ...(Array.isArray(children) ? { children: children.map(meaningOf) } : {}),
  };
}

/** What a Markdown file means, as its parsed blocks say. */
export const markdownMeaning = (markdown: string) =>
  meaningOf(parsedTree(markdown.replaceAll('\r\n', '\n')));

/** What a file means below its front matter, by the kind of file that it is, with the front matter. */
export function fileMeaning(file: string, text: string): unknown {
  const { end } = frontMatter(text);
  return [text.slice(0, end), meaningOf(parsedFile(file, text.slice(end)))];
}

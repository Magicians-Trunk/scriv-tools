/** The output nodes of a document's typed text. */
import { text } from '../compile/output.ts';
import type { OutputNode } from '../compile/output.ts';
import { escapedMarks } from './resolve-markup.ts';
import type { ResolvedNode } from './resolve-markup.ts';

/** Typed text, with the marks that the compile escapes in it. */
export function typedOutput(
  richText: Parameters<typeof escapedMarks>[0],
  value: string,
): OutputNode {
  const typed = escapedMarks(richText);
  return typed === undefined ? text(value) : { kind: 'text', text: value, typed };
}

/** Adds what a node writes to `children`, between the ends of struck-through text where it is so. */
export function addStruck(children: OutputNode[], node: ResolvedNode, add: () => void): void {
  const before = children.length;
  add();
  if ('struck' in node && node.struck && children.length > before) {
    children.splice(before, 0, { kind: 'struck-edge', text: '', edge: 'open' });
    children.push({ kind: 'struck-edge', text: '', edge: 'close' });
  }
}

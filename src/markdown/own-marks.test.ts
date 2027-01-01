import { describe, expect, it } from 'vite-plus/test';
import { markdownTree } from './markdown-tree.ts';
import { inOwnMarks } from './own-marks.ts';

/** The first block of a text, in the marks and columns that Scrivener's compile writes. */
function firstOf(text: string): string {
  const [node, next] = markdownTree(text).children;
  return inOwnMarks(node!, next, text.slice(0, node!.position!.end.offset));
}

describe('inOwnMarks', () => {
  it('gives a part of a list the marks and the columns of the compile', () => {
    expect(firstOf('- a\n  - b\n\n    > q\n')).toBe('* a\n    * b');
  });
});

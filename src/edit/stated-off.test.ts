import { describe, expect, it } from 'vite-plus/test';
import type { MarkupNode } from '../rtf/markup.ts';
import { formatAfter, nodesOff } from './stated-off.ts';

const BOLD = { bold: true };

describe('new text with its looks stated off, as RTF read after them states them', () => {
  it('turns off what the text before set, part by part, and leaves unset what it never set', () => {
    const nodes: MarkupNode[] = [
      { kind: 'text', text: 'ab', format: {}, mixed: [{ length: 1, format: {} }] },
    ];
    expect(nodesOff(nodes, BOLD).nodes).toEqual([
      {
        kind: 'text',
        text: 'ab',
        format: { bold: false },
        mixed: [{ length: 1, format: { bold: false } }],
      },
    ]);
    expect(nodesOff(nodes, {}).nodes).toEqual(nodes);
  });

  it('goes through a note’s ends and text, and restores the look after a link', () => {
    const nodes: MarkupNode[] = [
      {
        kind: 'link',
        target: { kind: 'document', id: 'x' },
        content: [{ kind: 'text', text: 'l', format: { italic: true } }],
      },
      {
        kind: 'footnote',
        open: { format: {} },
        content: [{ kind: 'text', text: 'n', format: { italic: true } }],
        close: { format: {} },
      },
      { kind: 'preserved', content: [{ kind: 'text', text: 'p', format: {} }] },
    ];
    const { nodes: stated, after } = nodesOff(nodes, BOLD);
    expect(stated).toEqual([
      {
        ...nodes[0],
        content: [{ kind: 'text', text: 'l', format: { italic: true, bold: false } }],
      },
      {
        kind: 'footnote',
        open: { format: { bold: false } },
        content: [{ kind: 'text', text: 'n', format: { italic: true, bold: false } }],
        close: { format: { bold: false, italic: false } },
      },
      {
        kind: 'preserved',
        content: [{ kind: 'text', text: 'p', format: { bold: false, italic: false } }],
      },
    ]);
    expect(after).toEqual({ bold: false, italic: false });
    expect(formatAfter(nodes, BOLD)).toEqual({});
    expect(formatAfter(nodes.slice(0, 1), BOLD)).toEqual(BOLD);
    expect(
      formatAfter(
        [
          {
            kind: 'text',
            text: 'ab',
            format: {},
            mixed: [{ length: 1, format: { italic: true } }],
          },
        ],
        {},
      ),
    ).toEqual({ italic: true });
  });
});

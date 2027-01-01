import { describe, expect, it } from 'vite-plus/test';
import type { MarkupNode } from '../rtf/markup.ts';
import { relinked } from './relink.ts';

/** Names the item OLD by its copy, NEW. */
const oldToNew = (id: string) => (id === 'OLD' ? 'NEW' : id);

describe('a link to a copied item', () => {
  it("writes a link's new target into every run of its text, a note's ends and mixed formatting too", () => {
    const format = { field: 'HYPERLINK "scrivlnk://OLD"' };
    const text: MarkupNode = { kind: 'text', text: 'ab', format, mixed: [{ length: 2, format }] };
    const note: MarkupNode = { kind: 'footnote', content: [], open: { format }, close: { format } };
    const half: MarkupNode = { kind: 'footnote', content: [], open: { format } };
    const end: MarkupNode = { kind: 'footnote', content: [], close: { format } };
    const inner: MarkupNode = {
      kind: 'link',
      target: { kind: 'address', address: 'x' },
      content: [],
    };
    const content: MarkupNode[] = [text, note, half, end, inner];
    const target = { kind: 'document', id: 'OLD' } as const;
    const link: Extract<MarkupNode, { kind: 'link' }> = { kind: 'link', target, content };
    const field = 'HYPERLINK "scrivlnk://NEW"';
    const changed = relinked(link, oldToNew);
    if (changed?.kind !== 'link') {
      throw new Error('The link was not changed.');
    }
    expect(changed.target).toEqual({ kind: 'document', id: 'NEW' });
    const fields: unknown[] = [];
    JSON.stringify(changed.content, (key, value: unknown) => {
      if (key === 'field') {
        fields.push(value);
      }
      return value;
    });
    expect(fields).toEqual(Array.from({ length: 6 }, () => field));
    const away: MarkupNode = { ...link, target: { kind: 'address', address: 'https://a.b' } };
    expect([relinked(away, oldToNew), relinked(text, oldToNew)]).toEqual([undefined, undefined]);
    expect(
      relinked({ ...link, target: { kind: 'document', id: 'ELSE' } }, oldToNew),
    ).toBeUndefined();
  });
});

import { describe, expect, it } from 'vite-plus/test';
import type { ResolvedNode } from './resolve-markup.ts';
import { hasCellBar, typedText } from './unwritten-text.ts';

describe('the text of a document that the compile writes as typed', () => {
  it('reads the typed text, an included document too, without what the compile wrote', () => {
    const nodes: ResolvedNode[] = [
      { kind: 'text', text: 'a ' },
      { kind: 'text', text: '![][x]', written: true },
      { kind: 'included', content: [{ kind: 'text', text: 'b' }] },
      { kind: 'bound', text: 'c', item: 'I' },
    ];
    expect(typedText(nodes)).toBe('a b');
  });

  it('finds a | in a cell, and no \\|', () => {
    expect(hasCellBar([[{ kind: 'text', text: 'a | b' }]])).toBe(true);
    expect(hasCellBar([[{ kind: 'text', text: String.raw`a \| b` }]])).toBe(false);
  });
});

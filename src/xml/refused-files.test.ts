import { describe, expect, it } from 'vite-plus/test';
import { textBytes } from '../project/files.ts';
import { MOST_NESTED, xmlOf } from './xml.ts';

const nested = (depth: number) => `${'<A>'.repeat(depth)}${'</A>'.repeat(depth)}`;

describe('xmlOf, on a file that the parser refuses', () => {
  it('reads a file at the limit of nested elements, and names one far past it', () => {
    expect(xmlOf('a.xml', textBytes(nested(MOST_NESTED)), 'A')).toBeDefined();
    expect(() => xmlOf('a.xml', textBytes(nested(2 * MOST_NESTED)), 'A')).toThrow(
      `scriv-tools cannot read a.xml: it nests more than ${MOST_NESTED} elements, one in another, such as items under items in the binder.`,
    );
  });

  it('names a file with an entity that the parser refuses', () => {
    const source = '<!DOCTYPE A [<!ENTITY a SYSTEM "file:///secret">]><A>&a;</A>';
    expect(() => xmlOf('a.xml', textBytes(source), 'A')).toThrow('scriv-tools cannot read a.xml: ');
  });
});

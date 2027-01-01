import { describe, expect, it } from 'vite-plus/test';
import { byName, namedChildren } from './named-children.ts';
import { element, newUnread, string, textElement } from './xml-codec.ts';
import type { Codec } from './xml-codec.ts';
import { writeXml } from './xml-write.ts';
import { parseXml } from './xml.ts';

const DECLARATION = '<?xml version="1.0" encoding="UTF-8"?>\n';

/** Reads `xml` with the codec, and returns what it read, what it did not know, and it written. */
function roundTrip<T>(codec: Codec<T>, xml: string) {
  const found = newUnread();
  const value = codec.read(parseXml(xml, codec.name)!, found);
  return { value, unknown: [...found.unknown], written: writeXml(codec.write(value)) };
}

describe('byName', () => {
  it('reads children of any name by name, in order, and writes them back', () => {
    const used = element<{ formats: Record<string, string> }>('LastUsed', {
      formats: byName((name) => textElement(name, string)),
    });
    const { value, unknown, written } = roundTrip(
      used,
      '<LastUsed><mmd>A</mmd><pdf>B</pdf><pdf>C</pdf></LastUsed>',
    );
    expect(value.formats).toEqual({ mmd: 'A', pdf: 'B' });
    expect(unknown).toEqual(['more than one pdf element in LastUsed']);
    expect(written).toBe(
      `${DECLARATION}<LastUsed>\n    <mmd>A</mmd>\n    <pdf>B</pdf>\n</LastUsed>`,
    );
  });
});

describe('namedChildren', () => {
  it('reads an element of children named for what they hold as a record, and writes it back', () => {
    const formats = namedChildren('Formats', (type) => textElement(type, string));
    const { value, written } = roundTrip(formats, '<Formats><mmd>A</mmd></Formats>');
    expect(value).toEqual({ mmd: 'A' });
    expect(written).toBe(`${DECLARATION}<Formats>\n    <mmd>A</mmd>\n</Formats>`);
  });
});

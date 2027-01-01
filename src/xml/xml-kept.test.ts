import { describe, expect, it } from 'vite-plus/test';
import {
  attribute,
  element,
  integer,
  newUnread,
  optionalTextChild,
  string,
  text,
} from './xml-codec.ts';
import { childUnless, yesOnlyChild } from './xml-values.ts';
import { writeXml } from './xml-write.ts';
import { keptField, keptTexts } from './xml-kept.ts';
import type { Kept } from './xml-kept.ts';
import { PARTS, parseXml } from './xml.ts';
import type { XmlElement } from './xml.ts';

interface Note {
  id: string;
  title?: string;
  kept?: Kept;
}

const note = element<Note>('Note', {
  id: attribute('ID', string),
  title: optionalTextChild('Title', string),
  kept: keptField(),
});

const DECLARATION = '<?xml version="1.0" encoding="UTF-8"?>\n';

/** Reads `xml` with the codec, parsed with its order kept unless told not to. */
function readNote(xml: string, order = true) {
  const unread = newUnread();
  const value = note.read(parseXml(xml, 'Note', order)!, unread);
  return { value, unknown: [...unread.unknown] };
}

describe('kept', () => {
  it('keeps every attribute, element and comment its model does not read, where it was', () => {
    const xml = `${DECLARATION}<Note ID="1" Flag="&amp;">
    <!-- first -->
    <Title>T</Title>
    <Odd Kind="k">one &lt; two</Odd>
    <Deep>
        <!-- inside -->
        <Inner/>
    </Deep>
</Note>`;
    const { value, unknown } = readNote(xml);
    expect(unknown).toEqual([]);
    expect(note.ordered).toBe(true);
    expect(writeXml(note.write(value))).toBe(xml);
    const retitled = writeXml(note.write({ ...value, title: 'New' }));
    expect(retitled).toBe(xml.replace('<Title>T</Title>', '<Title>New</Title>'));
  });

  it('gives the text of each attribute and child that it keeps, by its name', () => {
    const { value } = readNote(
      `${DECLARATION}<Note ID="1" Flag="on"><!-- first --><Title>T</Title><Odd>one</Odd><Deep><Inner/></Deep></Note>`,
    );
    expect([...keptTexts(value)]).toEqual([
      ['Flag', 'on'],
      ['Odd', 'one'],
    ]);
    expect(keptTexts(undefined).size).toBe(0);
  });

  it('keeps what was beside a child gone, and puts a new child before what came after it', () => {
    const xml = `${DECLARATION}<Note ID="1"><Odd/><Title>T</Title><!-- last --></Note>`;
    const { value } = readNote(xml);
    const { title: _, ...untitled } = value;
    expect(writeXml(note.write(untitled))).toBe(
      `${DECLARATION}<Note ID="1">\n    <Odd/>\n    <!-- last -->\n</Note>`,
    );
    const late = readNote(`${DECLARATION}<Note ID="1"><Odd/></Note>`).value;
    expect(writeXml(note.write({ ...late, title: 'T' }))).toBe(
      `${DECLARATION}<Note ID="1">\n    <Title>T</Title>\n    <Odd/>\n</Note>`,
    );
  });

  it('writes a child at the value that Scrivener leaves out where the file gave it an attribute', () => {
    const sized = element<{ title: string; width: number; on: boolean; kept?: Kept }>('Sized', {
      title: childUnless('Title', string, '', true),
      width: childUnless('Width', integer, 0),
      on: yesOnlyChild('On'),
      kept: keptField(),
    });
    const saved = (xml: string, change = {}) => {
      const value = sized.read(parseXml(xml, 'Sized', true)!, newUnread());
      return writeXml(sized.write({ ...value, ...change }));
    };
    const marked = `${DECLARATION}<Sized>
    <Title Lang="en"><![CDATA[]]></Title>
    <Width Unit="px">0</Width>
    <On By="me">No</On>
</Sized>`;
    expect(saved(marked)).toBe(marked);
    expect(saved(marked.replace('>0<', '>40<'), { width: 0 })).toBe(marked);
    expect(saved('<Sized><Title/><Width>0</Width><On>No</On></Sized>')).toBe(
      `${DECLARATION}<Sized/>`,
    );
  });

  it('holds nothing when the element holds only what its model reads', () => {
    expect(readNote(`<Note ID="1">\n    <Title>T</Title>\n</Note>`).value).toEqual({
      id: '1',
      title: 'T',
    });
    const attributesOnly = readNote('<Note ID="1" Flag="x"/>').value;
    expect(writeXml(note.write(attributesOnly))).toBe(`${DECLARATION}<Note ID="1" Flag="x"/>`);
  });

  it('says what it cannot keep: text beside elements', () => {
    const { unknown } = readNote('<Note ID="1">loose<Odd>words<In/></Odd></Note>');
    expect(unknown).toEqual([
      'text beside the elements of Note',
      'text beside the elements of Odd',
    ]);
  });

  it('keeps nothing from an element not parsed keeping order, and says what that loses', () => {
    const { value, unknown } = readNote(
      '<Note ID="1" Flag="x"><Title>T</Title><Odd/></Note>',
      false,
    );
    expect(value).toEqual({ id: '1', title: 'T' });
    expect(unknown).toEqual(['the Flag attribute of Note', 'a Odd element in Note']);
  });

  it('writes a child kept from an element that holds nothing in order as an empty element', () => {
    const odd: XmlElement = {};
    const found: XmlElement = { ID: '1', Odd: [odd], [PARTS]: [{ name: 'Odd', element: odd }] };
    const value = note.read(found, newUnread());
    expect(writeXml(note.write(value))).toBe(`${DECLARATION}<Note ID="1">\n    <Odd/>\n</Note>`);
  });

  const titled = element<{ value: string; kept?: Kept }>('Title', {
    value: text(string),
    kept: keptField({ text: true }),
  });

  it('keeps attributes on an element whose model reads its text', () => {
    const unread = newUnread();
    const value = titled.read(parseXml('<Title Lang="en">T</Title>', 'Title', true)!, unread);
    expect([...unread.unknown]).toEqual([]);
    expect(writeXml(titled.write(value))).toBe(`${DECLARATION}<Title Lang="en">T</Title>`);
  });

  it('says what it cannot keep beside the text an element is written with', () => {
    const unread = newUnread();
    titled.read(parseXml('<Title>T<!-- why --><Odd/></Title>', 'Title', true)!, unread);
    expect([...unread.unknown]).toEqual(['a comment in Title', 'a Odd element in Title']);
  });

  it('lays what it keeps among the comments another field writes, after them', () => {
    const noted = element<{ note: string; kept?: Kept }>('Noted', {
      note: {
        attributes: [],
        children: [],
        read: () => 'said',
        write: (comment, node) => void (node.content = [{ comment }]),
      },
      kept: keptField(),
    });
    const value = noted.read(parseXml('<Noted><Odd/></Noted>', 'Noted', true)!, newUnread());
    expect(writeXml(noted.write(value))).toBe(
      `${DECLARATION}<Noted>\n    <!--said-->\n    <Odd/>\n</Noted>`,
    );
  });
});

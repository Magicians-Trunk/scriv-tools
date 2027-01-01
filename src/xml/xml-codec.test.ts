import { describe, expect, it } from 'vite-plus/test';
import {
  attribute,
  child,
  closedWhenEmpty,
  decimal,
  element,
  integer,
  list,
  string,
  text,
  newUnread,
  yesNo,
} from './xml-codec.ts';
import { listOf, oneOf, yesOnlyChild } from './xml-values.ts';
import { writeXml } from './xml-write.ts';
import { parseXml, XmlFormatError } from './xml.ts';

/** Reads `xml` with the codec, and returns what it read, what it did not know, and it written. */
function roundTrip<T>(codec: ReturnType<typeof element<T>>, xml: string) {
  const found = newUnread();
  const value = codec.read(parseXml(xml, codec.name)!, found);
  return {
    value,
    unknown: [...found.unknown],
    missing: [...found.missing],
    written: writeXml(codec.write(value)),
  };
}

const DECLARATION = '<?xml version="1.0" encoding="UTF-8"?>\n';

describe('element codecs', () => {
  const note = element<{ size: number; title: string }>('Note', {
    size: attribute('Size', decimal),
    title: closedWhenEmpty(string),
  });
  const notes = element<{ count: number; notes: { size: number; title: string }[] }>('Notes', {
    count: attribute('Count', integer),
    notes: list('List', note),
  });

  it('writes decimals as Cocoa does, empty text closed, and attributes escaped', () => {
    const { value, written } = roundTrip(
      notes,
      '<Notes Count="2"><List><Note Size="1.50"/><Note Size="72">a &amp; "b"</Note></List></Notes>',
    );
    expect(value.notes).toEqual([
      { size: 1.5, title: '' },
      { size: 72, title: 'a & "b"' },
    ]);
    expect(written).toBe(
      `${DECLARATION}<Notes Count="2">\n    <List>\n        <Note Size="1.5"/>\n` +
        '        <Note Size="72.0">a &amp; "b"</Note>\n    </List>\n</Notes>',
    );
    expect(writeXml(note.write({ size: 0.1234567, title: '<"x">' }))).toBe(
      `${DECLARATION}<Note Size="0.123457">&lt;"x"&gt;</Note>`,
    );
  });

  it('lists what it does not know or cannot find, naming where', () => {
    const { value, unknown, missing } = roundTrip(
      notes,
      '<Notes Extra="1"><Other/><List><Note Size="1">a</Note></List><List/></Notes>',
    );
    expect(unknown).toEqual([
      'the Extra attribute of Notes',
      'a Other element in Notes',
      'more than one List element in Notes',
    ]);
    expect(missing).toEqual(['a missing Count attribute of Notes']);
    expect(value.notes).toEqual([{ size: 1, title: 'a' }]);
    const wrapped = element<{ note: { size: number; title: string } }>('Wrap', {
      note: child(note),
    });
    expect(roundTrip(wrapped, '<Wrap/>').missing).toEqual([
      'a missing Note element in Wrap',
      'a missing Size attribute of Note',
    ]);
  });

  it('stops when a field that must have a value reads none, as a file that does not read', () => {
    const lost = element<{ value?: string }>('Lost', {
      value: { attributes: [], children: [], read: () => undefined, write: () => undefined },
    });
    expect(() => roundTrip(lost, '<Lost/>')).toThrow(
      new XmlFormatError('Lost has no value that it needs.'),
    );
    expect(() => roundTrip(lost, '<Lost/>')).toThrow(XmlFormatError);
  });

  it('writes text as CDATA where Scrivener does, and an element with no children open and closed', () => {
    const held = element<{ rtf: string }>('Held', { rtf: text(string, true) });
    expect(writeXml(held.write({ rtf: '{\\rtf1 <a>}' }))).toBe(
      `${DECLARATION}<Held><![CDATA[{\\rtf1 <a>}]]></Held>`,
    );
    const ids = element<{ ids: string[] }>('Ids', { ids: text(listOf(string, ',')) });
    expect(roundTrip(ids, '<Ids></Ids>').value).toEqual({ ids: [] });
    expect(writeXml({ name: 'Empty', attributes: [], content: [] })).toBe(
      `${DECLARATION}<Empty></Empty>`,
    );
  });
  it('reads no Yes-only element as No, and writes one only for Yes, as Scrivener saves it', () => {
    // A project that Scrivener 3.1.6 saved has 2484 <IncludeInCompile>Yes and no No.
    const meta = element<{ included: boolean }>('MetaData', {
      included: yesOnlyChild('IncludeInCompile'),
    });
    const yes = roundTrip(meta, '<MetaData><IncludeInCompile>Yes</IncludeInCompile></MetaData>');
    expect(yes.value).toEqual({ included: true });
    expect(yes.written).toBe(
      `${DECLARATION}<MetaData>\n    <IncludeInCompile>Yes</IncludeInCompile>\n</MetaData>`,
    );
    expect(roundTrip(meta, '<MetaData></MetaData>').value).toEqual({ included: false });
    const no = roundTrip(meta, '<MetaData><IncludeInCompile>No</IncludeInCompile></MetaData>');
    expect(no.value).toEqual({ included: false });
    expect(no.written).toBe(`${DECLARATION}<MetaData/>`);
  });

  it('reads a value that it does not know as the fallback, and lists it as unknown', () => {
    const shape = element<{ kind: 'Round' | 'Square' }>('Shape', {
      kind: attribute('Kind', oneOf('shape', ['Round', 'Square'], 'Round')),
    });
    const known = roundTrip(shape, '<Shape Kind="Square"/>');
    expect(known.value).toEqual({ kind: 'Square' });
    expect(known.unknown).toEqual([]);
    const odd = roundTrip(shape, '<Shape Kind="Star"/>');
    expect(odd.value).toEqual({ kind: 'Round' });
    expect(odd.unknown).toEqual(['the shape Star']);
  });

  it('reads Yes and No, and lists each other value of a Yes or No setting as unknown', () => {
    const switches = element<{ on: boolean; shown: boolean }>('Switches', {
      on: attribute('On', yesNo),
      shown: text(yesNo),
    });
    const known = roundTrip(switches, '<Switches On="Yes">No</Switches>');
    expect(known.value).toEqual({ on: true, shown: false });
    expect(known.unknown).toEqual([]);
    for (const raw of ['yes', '1', '']) {
      const odd = roundTrip(switches, `<Switches On="${raw}">${raw}</Switches>`);
      expect(odd.value).toEqual({ on: false, shown: false });
      expect(odd.unknown).toEqual([
        `the Yes or No value "${raw}" of the On attribute of Switches`,
        `the Yes or No value "${raw}" of the Switches element`,
      ]);
    }
    // A missing attribute is missing, and no value of the file.
    const missing = roundTrip(switches, '<Switches>Yes</Switches>');
    expect(missing.unknown).toEqual([]);
    expect(missing.missing).toEqual(['a missing On attribute of Switches']);
    const panel = element<{ switches: { on: boolean; shown: boolean } }>('Panel', {
      switches: child(switches),
    });
    expect(roundTrip(panel, '<Panel><Switches On="Yes">1</Switches></Panel>').unknown).toEqual([
      'the Yes or No value "1" of the Switches element in Panel',
    ]);
  });
});

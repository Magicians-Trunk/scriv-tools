import { describe, expect, it } from 'vite-plus/test';
import type { XmlComment, XmlNode } from './xml-codec.ts';
import { writeXmlOver } from './xml-respelled.ts';

/** An element with attributes, and its text or its children. */
const node = (
  name: string,
  attributes: Record<string, string>,
  content?: XmlNode['content'],
): XmlNode => ({ name, attributes: Object.entries(attributes), ...(content && { content }) });

const item = (id: string, text: string) => node('Item', { ID: id }, text);

const root = (...content: (XmlNode | XmlComment)[]) => node('Root', { Name: 'R' }, content);

/** A file whose every element has a spelling that the library does not write. */
const TEXT = [
  '<?xml version="1.0" encoding="UTF-8" standalone="no"?>',
  "<Root Name='R'>",
  "  <Item ID='a'><![CDATA[one]]></Item>",
  '',
  '  <!-- kept -->',
  "  <Item ID='b' >two</Item>",
  '  <Empty></Empty>',
  '</Root>',
  '',
].join('\n');

const A = item('a', 'one');
const B = item('b', 'two');
const NOTE = { comment: ' kept ' };
const EMPTY = node('Empty', {});
const WAS = root(A, NOTE, B, EMPTY);

/** The lines of the file, with those at some places in place of its own. */
function lines(changes: Record<number, string | string[]>): string {
  return TEXT.split('\n')
    .flatMap((line, at) => changes[at] ?? line)
    .join('\n');
}

describe('writeXmlOver', () => {
  it('gives the same text when nothing differs', () => {
    expect(writeXmlOver(TEXT, WAS, structuredClone(WAS))).toBe(TEXT);
  });

  it('changes the text of one element, and keeps its tag', () => {
    expect(writeXmlOver(TEXT, WAS, root(A, NOTE, item('b', 'a < b'), EMPTY))).toBe(
      lines({ 5: "  <Item ID='b'>a &lt; b</Item>" }),
    );
  });

  it('changes the attributes of one element, and keeps what it holds', () => {
    expect(writeXmlOver(TEXT, WAS, root(item('c', 'one'), NOTE, B, EMPTY))).toBe(
      lines({ 2: '  <Item ID="c"><![CDATA[one]]></Item>' }),
    );
    const full = node('Empty', { On: 'Yes' });
    expect(writeXmlOver(TEXT, WAS, root(A, NOTE, B, full))).toBe(
      lines({ 6: '  <Empty On="Yes"></Empty>' }),
    );
  });

  it('changes the attributes of the root alone', () => {
    expect(writeXmlOver(TEXT, WAS, { ...WAS, attributes: [['Name', 'S']] })).toBe(
      lines({ 1: '<Root Name="S">' }),
    );
  });

  it('takes out an element with its line, and keeps the others', () => {
    expect(writeXmlOver(TEXT, WAS, root(A, NOTE, EMPTY))).toBe(lines({ 5: [] }));
  });

  it('adds an element after the one that it follows, or before them all', () => {
    const added = item('n', 'new');
    const line = '    <Item ID="n">new</Item>';
    expect(writeXmlOver(TEXT, WAS, root(A, NOTE, B, added, EMPTY))).toBe(
      lines({ 5: ["  <Item ID='b' >two</Item>", line] }),
    );
    expect(writeXmlOver(TEXT, WAS, root(added, A, NOTE, B, EMPTY))).toBe(
      lines({ 1: ["<Root Name='R'>", line] }),
    );
  });

  it('moves an element with its own spelling', () => {
    expect(writeXmlOver(TEXT, WAS, root(NOTE, B, A, EMPTY))).toBe(
      lines({
        2: [],
        5: ["  <Item ID='b' >two</Item>", "    <Item ID='a'><![CDATA[one]]></Item>"],
      }),
    );
  });

  it('finds an element that changed by its ID when the one before it goes', () => {
    expect(writeXmlOver(TEXT, WAS, root(NOTE, item('b', 'three'), EMPTY))).toBe(
      lines({ 2: [], 5: "  <Item ID='b'>three</Item>" }),
    );
  });

  it('writes a comment that changed', () => {
    expect(writeXmlOver(TEXT, WAS, root(A, { comment: 'new' }, B, EMPTY))).toBe(
      lines({ 4: '  <!--new-->' }),
    );
  });

  it('writes what an empty element comes to hold, and what a full one no longer holds', () => {
    const held = node('Empty', {}, [item('n', 'new')]);
    expect(writeXmlOver(TEXT, WAS, root(A, NOTE, B, held))).toBe(
      lines({ 6: ['  <Empty>', '        <Item ID="n">new</Item>', '    </Empty>'] }),
    );
    expect(
      writeXmlOver('<Root><A/></Root>', node('Root', {}, [node('A', {})]), node('Root', {})),
    ).toBe('<Root/>');
  });

  it('keeps an element that the model wrote nothing for, until the model writes it', () => {
    const text = '<Root>\n    <List></List>\n    <A>1</A>\n</Root>';
    const was = node('Root', {}, [node('A', {}, '1')]);
    const now = node('Root', {}, [node('A', {}, '2')]);
    expect(writeXmlOver(text, was, now)).toBe(text.replace('1', '2'));
    const listed = node('Root', {}, [node('List', {}, [node('B', {})]), node('A', {}, '1')]);
    expect(writeXmlOver(text, was, listed)).toBe(
      '<Root>\n    <List>\n        <B/>\n    </List>\n    <A>1</A>\n</Root>',
    );
  });

  it('adds to a file of one line on that line, and to one with Windows line breaks with them', () => {
    const was = node('Root', {}, [node('A', {})]);
    const now = node('Root', {}, [node('A', {}), node('B', {}, [node('C', {})])]);
    expect(
      writeXmlOver('<Root><A></A></Root>', was, node('Root', {}, [node('A', {}), node('B', {})])),
    ).toBe('<Root><A></A><B/></Root>');
    expect(writeXmlOver('<Root>\r\n    <A></A>\r\n</Root>', was, now)).toBe(
      '<Root>\r\n    <A></A>\r\n    <B>\r\n        <C/>\r\n    </B>\r\n</Root>',
    );
  });
});

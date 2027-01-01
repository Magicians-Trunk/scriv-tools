/** XML as Scrivener writes it: four spaces to a level, and its text escaped as Scrivener escapes it. */
import type { XmlComment, XmlNode } from './xml-codec.ts';

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };

/** Text escaped as Scrivener escapes it: quotes only in attributes. */
function escape(value: string, quotes: boolean): string {
  return value.replaceAll(quotes ? /["&<>]/gu : /[&<>]/gu, (found) => ESCAPES[found]!);
}

/** An element's text, escaped as Scrivener escapes it. */
export const escapedText = (value: string): string => escape(value, false);

/** The end of a CDATA section, and how a text that holds one goes over two sections. */
const CDATA_END = ']]>';
const SPLIT_CDATA_END = ']]]]><![CDATA[>';

/** A text as CDATA. */
const cdataOf = (value: string) =>
  `<![CDATA[${value.replaceAll(CDATA_END, SPLIT_CDATA_END)}${CDATA_END}`;

const INDENT = '    ';

/** The indent of a line at a depth: four spaces for each level. */
export const indentOf = (depth: number): string => INDENT.repeat(depth);

/** Adds the lines of an element or comment to those of the elements around it. */
function addLines(lines: string[], node: XmlNode | XmlComment, depth: number): void {
  const indent = indentOf(depth);
  if ('comment' in node) {
    lines.push(`${indent}<!--${node.comment}-->`);
    return;
  }
  if (node.source !== undefined) {
    lines.push(`${indent}${node.source}`);
    return;
  }
  const attributes = node.attributes.map(([key, value]) => ` ${key}="${escape(value, true)}"`);
  const open = `${indent}<${node.name}${attributes.join('')}`;
  const { content } = node;
  if (content === undefined) {
    lines.push(`${open}/>`);
  } else if (typeof content === 'string') {
    const body = node.cdata ? cdataOf(content) : escape(content, false);
    lines.push(`${open}>${body}</${node.name}>`);
  } else if (content.length === 0) {
    lines.push(`${open}></${node.name}>`);
  } else {
    lines.push(`${open}>`);
    for (const inner of content) {
      addLines(lines, inner, depth + 1);
    }
    lines.push(`${indent}</${node.name}>`);
  }
}

/**
 * An element or comment as Scrivener writes it, indented four spaces for each of its `depth`
 * levels, with `lineBreak` between its lines.
 */
export function writeNode(node: XmlNode | XmlComment, depth: number, lineBreak = '\n'): string {
  const lines: string[] = [];
  addLines(lines, node, depth);
  return lines.join(lineBreak);
}

/**
 * An XML document as Scrivener writes one: four spaces to a level, and a newline at the end only
 * in the files that have one.
 */
export function writeXml(root: XmlNode, finalNewline = false): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n${writeNode(root, 0)}${finalNewline ? '\n' : ''}`;
}

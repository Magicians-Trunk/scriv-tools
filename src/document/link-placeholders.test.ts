import { describe, expect, it } from 'vite-plus/test';
import { readPlaceholders } from '../compile/placeholder-syntax.ts';
import { parseMarkup } from '../rtf/markup-reader.ts';
import type { MarkupNode } from '../rtf/markup.ts';
import {
  boundPlaceholders,
  includedTitle,
  isWholeInclude,
  startsWithPlaceholder,
} from './link-placeholders.ts';

/** A link's text as markup, from plain text. */
const markup = (text: string) => parseMarkup([{ text, format: {} }]);

describe('includedTitle', () => {
  it('names the title of a plain <$include:title>', () => {
    const [placeholder] = readPlaceholders('<$include:Notes>');
    expect(includedTitle(placeholder!)).toBe('Notes');
  });

  it('names none for text, another placeholder, an escape or a title with placeholders', () => {
    for (const source of ['plain', '<$title>', '<$include>', '\\<$include:A>', '<$include:<$n>>']) {
      const [part] = readPlaceholders(source);
      expect(includedTitle(part!)).toBeUndefined();
    }
  });
});

describe('startsWithPlaceholder', () => {
  it('finds a placeholder, or the start of one, first in the text', () => {
    expect(startsWithPlaceholder(markup('<$title> on'))).toBe(true);
    expect(startsWithPlaceholder(markup('<$ti'))).toBe(true);
    expect(startsWithPlaceholder(markup('text <$title>'))).toBe(false);
  });
});

describe('isWholeInclude', () => {
  it('finds <$include> and nothing else', () => {
    expect(isWholeInclude(markup('<$include>'))).toBe(true);
    expect(isWholeInclude(markup('<$include> more'))).toBe(false);
    expect(isWholeInclude(markup('<$include:A>'))).toBe(false);
  });
});

/** Resolves a node as text that names its kind. */
const resolve = async (node: MarkupNode) => [{ kind: 'text' as const, text: node.kind }];

describe('boundPlaceholders', () => {
  it('binds the written text to the linked document, and resolves the rest', async () => {
    const content = [...markup('<$title> of '), { kind: 'break' as const, format: {} }];
    expect(await boundPlaceholders(content, 'ID', {}, resolve)).toEqual([
      { kind: 'bound', text: '<$title> of ', item: 'ID' },
      { kind: 'text', text: 'break' },
    ]);
  });

  it('strikes the text through where a part of it is, in a format that writes that', async () => {
    const content: MarkupNode[] = [
      { kind: 'text', text: '<$ti', format: {} },
      { kind: 'text', text: 'tle>', format: { strike: { style: 'strike' } } },
    ];
    const bound = { kind: 'bound', text: '<$title>', item: 'ID' };
    expect(await boundPlaceholders(content, 'ID', { writesStruck: true }, resolve)).toEqual([
      { ...bound, struck: true },
    ]);
    expect(await boundPlaceholders(content, 'ID', {}, resolve)).toEqual([bound]);
  });
});

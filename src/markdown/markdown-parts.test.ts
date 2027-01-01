import { isDeepStrictEqual } from 'node:util';
import { describe, expect, it } from 'vite-plus/test';
import {
  readBlocks,
  readMarkdownParts,
  readParts,
  rereadMarkdown,
  rereadParts,
} from './markdown-parts.ts';
import type { PartReader } from './markdown-parts.ts';
import { readMarkdown } from './read-markdown.ts';
import type { Block } from './markdown-tree.ts';

/** What a read gives, or the message it stops with. */
function outcome(read: () => Block[]) {
  try {
    return read();
  } catch (failed) {
    return String(failed);
  }
}

describe('reading again after a change', () => {
  const SAMPLE = [
    '# Title',
    'one *two* three',
    '* a\n* b\n\n* c',
    '```\ncode\n\nmore\n```',
    '> said\n> more',
    '| a | b |\n| - | - |\n| c | d |',
    '<!-- item A-1 -->',
    'last **words**',
  ].join('\n\n');
  const INSERTS = [
    'x',
    '\n',
    '\n\n',
    '```\n',
    '- ',
    '    ',
    '| ',
    '#',
    '<!--',
    '[^1]',
    '\n[x]: y\n',
  ];

  /** The changes to a text at a place: each insert, and a cut. */
  const CHANGES: [name: string, change: (sample: string, at: number) => string][] = [
    ...INSERTS.map((insert): (typeof CHANGES)[number] => [
      JSON.stringify(insert),
      (sample, at) => sample.slice(0, at) + insert + sample.slice(at),
    ]),
    ['a cut', (sample, at) => sample.slice(0, at) + sample.slice(at + 3)],
  ];

  /** The changes of a kind, two characters apart, that read again otherwise than a whole read. */
  const misread = (sample: string, change: (typeof CHANGES)[number][1]) => {
    const before = readMarkdownParts(sample);
    const places = Array.from({ length: Math.floor(sample.length / 2) + 1 }, (_, at) => 2 * at);
    return places
      .map((at) => change(sample, at))
      .filter(
        (now) =>
          !isDeepStrictEqual(
            outcome(() => readBlocks(rereadMarkdown(before, now))),
            outcome(() => readMarkdown(now)),
          ),
      );
  };

  it.each(CHANGES)('reads what a whole read reads, wherever a change is made: %s', (_, change) => {
    expect(misread(SAMPLE, change)).toEqual([]);
  });

  it.each(CHANGES)(
    'reads by the footnotes, wherever they are and a change is made: %s',
    (_, change) => {
      const noted = '[^2]: first\n\none[^1] and two\n\n* two[^2]\n\n[^1]: said\n\nlast';
      expect(misread(noted, change)).toEqual([]);
    },
  );

  it('parses only the parts a change touches', () => {
    const before = readMarkdownParts(SAMPLE);
    const after = rereadMarkdown(before, SAMPLE.replace('said', 'told'));
    expect(after.parts.slice(0, 3)).toEqual(before.parts.slice(0, 3));
    expect(after.parts[2]).toBe(before.parts[2]);
    expect(after.parts.at(-1)!.read).toBe(before.parts.at(-1)!.read);
    expect(after.parts[4]!.read).not.toBe(before.parts[4]!.read);
  });

  it('parses only the parts a change touches with the definitions, and the whole for one', () => {
    const noted = readMarkdownParts('one[^1]\n\ntwo\n\nmiddle\n\nend\n\n[^1]: said\n');
    const typed = rereadMarkdown(noted, 'one[^1]\n\ntwo\n\nmuddle\n\nend\n\n[^1]: said\n');
    expect(typed.parts[0]!.read).toBe(noted.parts[0]!.read);
    expect(readBlocks(typed)).toEqual(
      readMarkdown('one[^1]\n\ntwo\n\nmuddle\n\nend\n\n[^1]: said\n'),
    );
    const defined = rereadMarkdown(noted, 'one[^1]\n\ntwo\n\nmiddle\n\nend\n\n[^1]: told\n');
    expect(defined.parts[0]!.read).not.toBe(noted.parts[0]!.read);
    expect(readBlocks(defined)[0]).toEqual(readMarkdown('one[^1]\n\n[^1]: told\n')[0]);
    expect(readBlocks(rereadMarkdown(readMarkdownParts('one'), ''))).toEqual([]);
    expect(readBlocks(rereadMarkdown(readMarkdownParts(''), 'one'))).toEqual(readMarkdown('one'));
    const ended = rereadMarkdown(readMarkdownParts('one\n\n'), 'one\n\ntwo');
    expect(readBlocks(ended)).toEqual(readMarkdown('one\n\ntwo'));
  });

  it('gives each line of a table cell a paragraph of its own, as a read of the whole does', () => {
    const table = '| a<br>b | c |\n| --- | --- |\n| d | e |\n';
    const blocks = readBlocks(readMarkdownParts(table));
    expect(blocks).toHaveLength(5);
    expect(blocks).toEqual(readMarkdown(table));
  });
});

describe('reading part by part with a reader of its own', () => {
  /** How long a text the parser read, for each node it handed the reader. */
  let asked: number[] = [];
  /** Where each node starts in the whole, and the column it starts at. */
  const PLACED: PartReader<{ start: number; column: number }> = {
    read: (node, _notes, markdown, offset) => {
      asked.push(markdown.length);
      return { start: node.position!.start.offset! + offset, column: node.position!.start.column };
    },
    move: (read, shift) => ({ ...read, start: read.start + shift }),
  };
  const read = (markdown: string) => {
    const made = readParts(markdown, PLACED);
    asked = [];
    return made;
  };
  const LONG = Array.from({ length: 100 }, (_paragraph, at) => `paragraph ${at}`).join('\n\n');

  it('hands the reader only the node a key changed and one on each side', () => {
    const before = read(LONG);
    const typed = LONG.replace('paragraph 50', 'paragraph 50x');
    const after = rereadParts(before, typed, PLACED);
    expect(asked).toHaveLength(3);
    expect(asked.every((length) => length < 50)).toBe(true);
    expect(after).toEqual(readParts(typed, PLACED));
  });

  it('moves what the parts after a change read, and keeps it where nothing moved', () => {
    const before = read(LONG);
    const longer = rereadParts(before, LONG.replace('paragraph 0', 'paragraph 0x'), PLACED);
    expect(longer.parts.at(-1)!.read.start).toBe(before.parts.at(-1)!.read.start + 1);
    const same = rereadParts(before, LONG.replace('paragraph 0', 'paragraph 9'), PLACED);
    expect(same.parts.at(-1)!.read).toBe(before.parts.at(-1)!.read);
  });

  it('gives back what it read for the same Markdown', () => {
    const before = read(LONG);
    expect(rereadParts(before, LONG, PLACED)).toBe(before);
    expect(asked).toEqual([]);
  });

  it('counts columns as a whole read does, from the start of the first line it reads again', () => {
    const indented = '   one\n\ntwo\n\nthree';
    const typed = '   one\n\ntwox\n\nthree';
    expect(rereadParts(read(indented), typed, PLACED)).toEqual(readParts(typed, PLACED));
  });

  it('reads the footnotes only for a reader that asks for them', () => {
    const coded = 'one[^1]\n\n[^1]: said\n\n    ```\n    code\n    ```';
    expect(read(coded).parts.map((part) => part.type)).toEqual(['paragraph', 'footnoteDefinition']);
    expect(() => readBlocks(readMarkdownParts(coded))).toThrow('A code in a footnote has no place');
  });
});

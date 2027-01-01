import { describe, expect, it } from 'vite-plus/test';
import { definedLabels, markdownHeadings } from './heading-anchors.ts';
import { namesIn } from './named-headings.ts';

/** The names of a text as a read of the Markdown gives them. */
const readOf = (text: string) => ({
  read: markdownHeadings(text, false).map(({ start, end, text: shown, written, writtenEnd }) => ({
    text: shown,
    start,
    end,
    written,
    writtenEnd,
  })),
  defined: definedLabels(text),
});

describe('the names in a text', () => {
  it.each([
    '# Bee\n\ntext\n\n## Alpha *x* ##\n\nmore',
    'text\n# Bee [ref1] #\n####### seven\n#none\n#\n\n# #\n\n## Tail  \n\n# a # b',
    '# Bee\\#\n\n# Bee \\#\n\n#\tTab\t#\t',
    '* a\n# After a list\n> q\n# After a quote\n* * *\n# After a line',
  ])('are those that Markdown reads, from the lines of %j', (text) => {
    const { read, defined } = namesIn(text);
    expect({ read: [...read], defined }).toEqual(readOf(text));
  });

  it.each([
    '```\n# Bee\n```',
    '* ~~~\n  # Bee',
    '<!--\n# Bee\n-->',
    'Bee\n===',
    'Bee\n-',
    'Bee\n---',
    '  # Bee',
    '* # Bee',
    '> # Bee',
    '# Bee\n\n[bee]: x',
    'x\u2028# Bee',
  ])('come from a read of %j', (text) => {
    expect(namesIn(text)).toMatchObject(readOf(text));
  });
});

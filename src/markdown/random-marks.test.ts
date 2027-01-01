import { describe, expect, it } from 'vite-plus/test';
import { randomMarks } from '../../test/random-marks.ts';
import { randomPlaces } from '../../test/random-places.ts';
import { readMarkdown } from './read-markdown.ts';
import type { Atom, Block } from './markdown-tree.ts';
import { writeMarkdown } from './markdown-write.ts';

/** A seed whose first paragraphs hold bold text beside bold italic text. */
const SEED = 91_116;

const PARAGRAPHS = 50;

const paragraph = (atoms: Atom[]): Block[] => [
  { kind: 'text', shape: { kind: 'paragraph' }, atoms },
];

const bold = (value: string): Atom => ({ value, bold: true });
const italic = (value: string): Atom => ({ value, italic: true });
const both = (value: string): Atom => ({ value, bold: true, italic: true });

describe('marks on words that touch', () => {
  it('reads each made-up change back as it was', () => {
    const changes = randomMarks(SEED, PARAGRAPHS);
    expect(changes.map(({ read }) => read)).toEqual(changes.map(({ was }) => was));
  });

  it.each([
    ['bold, then both', [bold('a'), both('b')], '**a*b***\n'],
    ['both, then bold', [both('a'), bold('b')], '***a*b**\n'],
    ['italic, then both', [italic('a'), both('b')], '*a**b***\n'],
    ['both between bold', [bold('a'), both('b'), bold('c')], '**a*b*c**\n'],
  ])('writes %s in shared marks', (_name, atoms, markdown) => {
    expect(writeMarkdown(paragraph(atoms))).toBe(markdown);
    expect(readMarkdown(markdown)).toEqual(paragraph(atoms));
  });

  it.each([
    ['italic, both, bold', [italic('a'), both('b'), bold('`')]],
    ['italic, bold, both, bold', [italic('x-'), bold('a'), both('b'), bold('`')]],
  ])('keeps %s', (_name, atoms) => {
    expect(readMarkdown(writeMarkdown(paragraph(atoms)))).toEqual(paragraph(atoms));
  });
});

/** How many made-up documents change a word of one of their paragraphs. */
const DOCUMENTS = 100;

describe('a changed word in a document of text, table cells and code', () => {
  it('changes nothing else in any made-up document', () => {
    const changes = randomPlaces(SEED, DOCUMENTS);
    expect(changes).toHaveLength(DOCUMENTS);
    for (const { others, text } of changes) {
      expect(others.now).toEqual(others.was);
      expect(text.now).toEqual(text.due);
    }
  });
});

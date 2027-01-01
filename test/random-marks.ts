/** Made-up paragraphs whose words take marks one after another, as Markdown mode puts them on. */
import type { Atom, Block } from '../src/markdown/markdown-tree.ts';
import type { StyleRoles } from '../src/markdown/style-mapping.ts';
import { joined, paragraphBlocks } from '../src/markdown/paragraph-blocks.ts';
import { LINE_BREAK } from '../src/rtf/rich-text.ts';
import { readMarkdown } from '../src/markdown/read-markdown.ts';
import { writeMarkdown } from '../src/markdown/markdown-write.ts';
import { numbers } from './seeded-binders.ts';

/** The marks that a key puts on words. */
const MARKS = ['bold', 'italic', 'strike'] as const;

/** What the words are made of: letters, spaces, and what Markdown marks a look with. */
const PIECES = [
  'a',
  'b',
  'word',
  'é',
  '1',
  ' ',
  ' ',
  '. ',
  '-',
  '*',
  '**',
  '~',
  '~~',
  '`',
  LINE_BREAK,
] as const;

const ROLES: StyleRoles = {
  headings: {},
  quote: 'Quote',
  code: 'Code Block',
  languages: {},
  codeSpan: 'Code',
};

/** How many marks a paragraph takes, one after another. */
const PRESSES = 5;

type Mark = (typeof MARKS)[number];

/** A character of a paragraph, with the marks on it. */
type Marked = { text: string } & Partial<Record<Mark, true>>;

/** Takes a mark off the characters where each of them has it, or puts it on each. */
function press(words: readonly Marked[], from: number, to: number, mark: Mark): Marked[] {
  const isOn = words.slice(from, to).every((each) => each[mark]);
  return words.map((each, at) => {
    if (at < from || at >= to) {
      return each;
    }
    const { [mark]: _old, ...rest } = each;
    return isOn ? rest : { ...rest, [mark]: true };
  });
}

/** The atoms of each block's text, those of one look as one. */
const looksOf = (blocks: readonly Block[]): Atom[][] =>
  blocks.map((block) => (block.kind === 'text' ? joined(block.atoms) : []));

/** A paragraph after a mark went on or came off, as its Markdown says it and reads back. */
export interface MarkChange {
  /** Its text by its looks, as the writer took it. */
  was: Atom[][];
  markdown: string;
  /** The text by its looks that each block of the Markdown reads as. */
  read: Atom[][];
}

/** Makes paragraphs up from a seed, and puts marks on each one after another. */
export function randomMarks(seed: number, paragraphs: number): MarkChange[] {
  const next = numbers(seed);
  const changes: MarkChange[] = [];
  for (let made = 0; made < paragraphs; made += 1) {
    const text = Array.from({ length: 2 + next(7) }, () => PIECES[next(PIECES.length)]!).join('');
    // The letters keep the words a paragraph, whatever stands between them.
    const end = next(2) === 0 ? LINE_BREAK : '';
    let words: Marked[] = Array.from(`x${text}y${end}`, (each) => ({ text: each }));
    for (let pressed = 0; pressed < PRESSES; pressed += 1) {
      const from = next(words.length);
      const to = from + 1 + next(words.length - from);
      words = press(words, from, to, MARKS[next(MARKS.length)]!);
      const blocks = paragraphBlocks([{ text: words }], ROLES);
      const markdown = writeMarkdown(blocks);
      changes.push({ was: looksOf(blocks), markdown, read: looksOf(readMarkdown(markdown)) });
    }
  }
  return changes;
}

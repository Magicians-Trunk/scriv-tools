/** Made-up documents of paragraphs, table cells and code, with looks and line breaks mixed. */
import type { Inline } from '../src/edit/edit-pieces.ts';
import type { WrittenParagraph } from '../src/edit/paragraph-edits.ts';
import { markdownParagraphs } from '../src/markdown/markdown-form.ts';
import { paragraphsMarkdown } from '../src/markdown/paragraph-blocks.ts';
import { readMarkdown } from '../src/markdown/read-markdown.ts';
import type { StyleRoles } from '../src/markdown/style-mapping.ts';
import { LINE_BREAK, same } from '../src/rtf/rich-text.ts';
import { numbers } from './seeded-binders.ts';

const ROLES: StyleRoles = {
  headings: {},
  quote: 'Quote',
  code: 'Code Block',
  languages: {},
  codeSpan: 'Code',
};

/** What the words are made of. */
const PIECES = [
  'a',
  'word',
  'é',
  '1',
  ' ',
  '  ',
  '. ',
  '-',
  '*',
  '~~',
  '|',
  '#',
  LINE_BREAK,
  LINE_BREAK,
] as const;

/** The looks that a stretch of text can have. */
const LOOKS: readonly Omit<Inline, 'text'>[] = [
  {},
  {},
  { bold: true },
  { italic: true },
  { bold: true, italic: true },
  { strike: true },
  { underline: true },
  { style: 'Code' },
  { style: 'Emphasis' },
  { link: { kind: 'address', address: 'https://example.com' } },
];

type Next = ReturnType<typeof numbers>;

/** The start of the word that a paragraph starts with, which no other has. */
const wordOf = (at: number) => `own${String(at).padStart(3, '0')}`;

/** What takes the place of that start in a change to the paragraph. */
const changedWord = (at: number) => `${wordOf(at)}changed`;

const stretch = (next: Next) =>
  Array.from({ length: 1 + next(4) }, () => PIECES[next(PIECES.length)]!).join('');

/** The text of a paragraph, whose own word can have a line break before it. */
function textOf(next: Next, at: number): Inline[] {
  const own = { text: `${next(4) === 0 ? LINE_BREAK : ''}${wordOf(at)}word` };
  const more = Array.from({ length: next(4) }, () => ({
    text: stretch(next),
    ...LOOKS[next(LOOKS.length)]!,
  }));
  return [own, ...more, { text: `end${next(4) === 0 ? LINE_BREAK : ''}` }];
}

/** A document: runs of code, tables and paragraphs, one after another. */
function documentOf(next: Next): WrittenParagraph[] {
  const paragraphs: WrittenParagraph[] = [];
  const text = () => textOf(next, paragraphs.length);
  for (let table = 0; table < 2; table += 1) {
    paragraphs.push({ text: text() });
    for (let line = next(4); line > 0; line -= 1) {
      paragraphs.push({ style: 'Code Block', text: text() });
    }
    paragraphs.push({ text: text() });
    const columns = 1 + next(3);
    for (let cell = 0; cell < columns * 2; cell += 1) {
      const [row, column] = [Math.floor(cell / columns), cell % columns];
      paragraphs.push({ text: text(), cell: { table, row, column, part: 0 } });
    }
  }
  return paragraphs;
}

/** A paragraph's text with its pieces of one look as one. */
function joinedText({ text }: WrittenParagraph): Inline[] {
  const joining: Inline[] = [];
  for (const piece of text) {
    const last = joining.at(-1);
    if (last && same({ ...last, text: '' }, { ...piece, text: '' })) {
      last.text += piece.text;
    } else {
      joining.push({ ...piece });
    }
  }
  return joining;
}

/** A change to the own word of one paragraph of a document, in its Markdown. */
export interface PlaceChange {
  markdown: string;
  /** The paragraphs that the change left alone, before it and after it. */
  others: { was: WrittenParagraph[]; now: (WrittenParagraph | undefined)[] };
  /** The text of the paragraph that it changed, by its looks: as it must be, and as it is. */
  text: { due: Inline[]; now: Inline[] };
}

/** Makes documents up from a seed, and changes a word of a paragraph of each in its Markdown. */
export function randomPlaces(seed: number, documents: number): PlaceChange[] {
  const next = numbers(seed);
  return Array.from({ length: documents }, () => {
    const was = documentOf(next);
    const changed = next(was.length);
    const isOther = (_paragraph: WrittenParagraph, at: number) => at !== changed;
    const markdown = paragraphsMarkdown(was, ROLES);
    const edited = markdown.replace(wordOf(changed), changedWord(changed));
    const now = markdownParagraphs(readMarkdown(edited), was, ROLES);
    const due = joinedText(was[changed]!).map((piece) => ({
      ...piece,
      text: piece.text.replace(wordOf(changed), changedWord(changed)),
    }));
    return {
      markdown,
      others: { was: was.filter(isOther), now: now.filter(isOther) },
      text: { due, now: joinedText(now[changed]!) },
    };
  });
}

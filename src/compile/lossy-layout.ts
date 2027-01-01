/**
 * What a section layout loses of the words that a change brings. A layout can write the title or
 * the first words of the text in capitals, text in place of each empty line, the text in a style
 * of its own, or a heading with no title in it. Two states of the project then compile to the same
 * file, so the change cannot map back, and its reason names the layout's setting. Words that lose
 * nothing come back, such as a number in a title in capitals.
 */
import { alignWords } from '../compare/align.ts';
import { plainText } from '../compare/text-compare.ts';
import type { DocumentText } from '../document/document.ts';
import { makeEdits } from '../edit/document-edits.ts';
import { readParagraphs } from '../edit/edit-pieces.ts';
import type { Styles } from '../edit/edit-pieces.ts';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import type { CompiledChange } from './compiled-changes.ts';
import { hasLetters } from './replacements.ts';
import { inCase } from './section-layout.ts';
import type { SectionLayout } from './section-layout.ts';

/** A setting of a section layout that loses a part of what it compiles. */
export type LayoutLoss =
  | {
      /**
       * `title-case`: the layout named writes titles in capitals or in small letters, so the words
       * that came in a title have lost their letters' case. `titles-off`: the layout writes a title
       * prefix or suffix and no title, so a title typed there has no place.
       */
      reason: 'title-case' | 'titles-off';
      /** The layout's name. */
      layout: string;
    }
  | {
      /** The layout writes the first words of the text in capitals, so they lost their case. */
      reason: 'uppercased-words';
      /** The layout's name. */
      layout: string;
      /** How many words it writes in capitals. */
      words: number;
    }
  | {
      /**
       * The layout writes a text in place of each empty line, so that text can be an empty line or
       * a line that says it.
       */
      reason: 'blank-line-separator';
      /** The layout's name. */
      layout: string;
      /** The text that it writes. */
      separator: string;
    }
  | {
      /**
       * The layout puts text in no style in a style of its own, so which of the two new text is in
       * can't be told.
       */
      reason: 'text-style';
      /** The layout's name. */
      layout: string;
      /** The style's name. */
      style: string;
    };

/** Stops on text that loses a part of itself in the layout, which names the setting. */
export class LayoutLossError extends Error {
  override name = 'LayoutLossError';
  /** What the layout loses. */
  readonly loss: LayoutLoss;

  constructor(loss: LayoutLoss) {
    super(loss.reason);
    this.loss = loss;
  }
}

/** Whether words with letters came in a text, which a letter case can lose. */
const bringsLetters = (was: string, now: string): boolean =>
  alignWords(was, now).some(({ nowStart, nowEnd }) => hasLetters(now.slice(nowStart, nowEnd)));

/**
 * What a layout loses of a title that a change gives, or the title. A title that the project holds
 * now and that the layout writes the same is the one that the change gives.
 *
 * @param layout - The layout that wrote the title.
 * @param held - The item's title as git committed it.
 * @param ours - The item's title now.
 * @param title - The title that the change gives.
 */
export function titleKept(
  { name: layout, includeTitles, titles: { titleCase } }: SectionLayout,
  held: string,
  ours: string,
  title: string,
): string | LayoutLoss[] {
  if (!includeTitles) {
    return [{ reason: 'titles-off', layout }];
  }
  if (titleCase === 'Normal' || !bringsLetters(held, title)) {
    return title;
  }
  return inCase(ours, titleCase) === inCase(title, titleCase)
    ? ours
    : [{ reason: 'title-case', layout }];
}

/** How many lines of a text say one line. */
const linesSaying = (text: string, said: string) =>
  text.split('\n').filter((line) => line.trim() === said).length;

/**
 * The layout's blank line separator, where a change brings a line that says it: whether that line
 * is an empty line can't be told. With `taken`, where a change takes one away too.
 */
export function separatorLoss(
  layoutOfText: SectionLayout | undefined,
  marked: BoundText,
  markdown: string,
  changes: readonly CompiledChange[],
  taken = false,
): LayoutLoss[] {
  if (layoutOfText === undefined) {
    return [];
  }
  const { name: layout, blankLineSeparator } = layoutOfText;
  const separator = blankLineSeparator.trim();
  if (separator === '') {
    return [];
  }
  const by = changes.map(({ was, now }) => {
    const old = was === undefined ? '' : marked.text.slice(was.start, was.end);
    const said = now === undefined ? '' : markdown.slice(now.start, now.end);
    return linesSaying(said, separator) - linesSaying(old, separator);
  });
  return by.some((lines) => lines > 0 || (taken && lines < 0))
    ? [{ reason: 'blank-line-separator', layout, separator }]
    : [];
}

/**
 * A layout's compiled text with each line that its blank line separator wrote as the empty line
 * that it took the place of.
 */
export function withEmptyLines(layout: SectionLayout | undefined, text: string): string {
  const separator = layout?.blankLineSeparator.trim() ?? '';
  return separator === ''
    ? text
    : text
        .split('\n')
        .map((line) => (line.trim() === separator ? '' : line))
        .join('\n');
}

/** An item's paragraphs read back from its compiled text, as it was and with the changes. */
export interface ReadSides {
  was: WrittenParagraph[];
  now: WrittenParagraph[];
}

/** A paragraph in no style. */
const unstyled = ({ style: _style, ...paragraph }: WrittenParagraph): WrittenParagraph => paragraph;

/** A paragraph without a character style on any of its text. */
const withoutCharacterStyle = (paragraph: WrittenParagraph, style: string): WrittenParagraph => ({
  ...paragraph,
  text: paragraph.text.map(({ style: held, ...piece }) =>
    held === undefined || held === style ? piece : { ...piece, style: held },
  ),
});

/** One of a layout's styles for text: whether a paragraph is in it, and the paragraph without it. */
interface TextStyle {
  name: string;
  holds: (paragraph: WrittenParagraph) => boolean;
  without: (paragraph: WrittenParagraph) => WrittenParagraph;
}

/** The styles that a layout puts text in. */
function textStyles(layout: SectionLayout | undefined): TextStyle[] {
  const { paragraph, character } = layout?.styles.text ?? {};
  return [
    ...(paragraph === undefined
      ? []
      : [
          {
            name: paragraph,
            holds: ({ style }: WrittenParagraph) => style === paragraph,
            without: unstyled,
          },
        ]),
    ...(character === undefined
      ? []
      : [
          {
            name: character,
            holds: ({ text }: WrittenParagraph) => text.some(({ style }) => style === character),
            without: (held: WrittenParagraph) => withoutCharacterStyle(held, character),
          },
        ]),
  ];
}

/**
 * Paragraphs read back without the styles that the layout puts text with no style in, where the
 * item's paragraphs there are in no such style.
 *
 * @param layout - The layout that writes the text, if any does.
 * @param held - The item's paragraphs there.
 * @param sides - The paragraphs read back.
 * @throws {@link LayoutLossError} When more paragraphs read in that style than did, since whether
 *   the new text has the style can't be told.
 */
export function withoutTextStyle(
  layout: SectionLayout | undefined,
  held: readonly WrittenParagraph[],
  sides: ReadSides,
): ReadSides {
  let { was, now } = sides;
  for (const { name, holds, without } of textStyles(layout)) {
    if (held.some(holds)) {
      continue;
    }
    if (now.filter(holds).length > was.filter(holds).length) {
      throw new LayoutLossError({ reason: 'text-style', layout: layout!.name, style: name });
    }
    const plain = (paragraph: WrittenParagraph) =>
      holds(paragraph) ? without(paragraph) : paragraph;
    was = was.map(plain);
    now = now.map(plain);
  }
  return { was, now };
}

/** A word of a document, and where it is. */
interface PlacedWord {
  text: string;
  paragraph: number;
  start: number;
}

/** The words of a document, in order, without those of its notes. */
const wordsOf = (project: Styles, document: DocumentText): PlacedWord[] =>
  readParagraphs(project, document).flatMap(({ paragraph, text }) =>
    [...plainText(text).matchAll(/\S+/g)].map((match) => ({
      text: match[0],
      paragraph,
      start: match.index,
    })),
  );

/** The first words of a document, as one line. */
const lineOf = (words: readonly PlacedWord[]) => words.map(({ text }) => text).join(' ');

/** An item's text at each of the versions that a change to it compares. */
export interface TextVersions {
  /** The text as git committed it. None for a new document. */
  base?: DocumentText;
  /** The project's text now. None for a new document. */
  ours?: DocumentText;
  /** The text that the change gives. */
  theirs: DocumentText;
}

/**
 * What a layout loses of the text that a change gives, or the text. Where the project's text now
 * holds the same first words, the text takes their letters.
 *
 * @param project - The project's styles, which name the documents' styles.
 * @param layout - The layout that writes the text, if any does.
 * @param versions - The item's text at each version.
 */
export async function textKept(
  project: Styles,
  layout: SectionLayout | undefined,
  { base, ours, theirs }: TextVersions,
): Promise<DocumentText | LayoutLoss[]> {
  if (layout === undefined) {
    return theirs;
  }
  const { name, uppercasedWords: count } = layout;
  const first = (document: DocumentText | undefined) =>
    document === undefined ? [] : wordsOf(project, document).slice(0, count);
  const words = first(theirs);
  const all = base === undefined ? '' : lineOf(wordsOf(project, base));
  if (words.length === 0 || !bringsLetters(all, lineOf(words))) {
    return theirs;
  }
  const own = first(ours);
  if (lineOf(own).toUpperCase() !== lineOf(words).toUpperCase()) {
    return [{ reason: 'uppercased-words', layout: name, words: count }];
  }
  const kept = structuredClone(theirs);
  await makeEdits(
    project,
    kept,
    words
      .map(({ text, paragraph, start }, at) => ({
        kind: 'replace' as const,
        paragraph,
        start,
        end: start + text.length,
        text: own[at]!.text,
      }))
      .toReversed(),
  );
  return kept;
}

/**
 * The settings of a layout that can make a changed text compile otherwise, where the change meets
 * them: it changes the first words, or brings a paragraph.
 */
export function textLosses(
  project: Styles,
  layout: SectionLayout | undefined,
  base: DocumentText,
  theirs: DocumentText,
): LayoutLoss[] {
  if (layout === undefined) {
    return [];
  }
  const { name, uppercasedWords: words } = layout;
  const separator = layout.blankLineSeparator.trim();
  const first = (document: DocumentText) => lineOf(wordsOf(project, document).slice(0, words));
  const added = theirs.paragraphs.length > base.paragraphs.length;
  return [
    ...(words > 0 && first(base) !== first(theirs)
      ? [{ reason: 'uppercased-words' as const, layout: name, words }]
      : []),
    ...(separator !== '' && added
      ? [{ reason: 'blank-line-separator' as const, layout: name, separator }]
      : []),
  ];
}

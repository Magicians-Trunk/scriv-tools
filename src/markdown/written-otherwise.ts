/**
 * What the compile writes otherwise than a Markdown file that comes in, in words for the review: the
 * Markdown that a style can't hold, the styles that the format writes nothing for, the placeholders
 * that the compile fills in, and the replacements that change the text.
 */
import { heldStyle } from './held-styles.ts';
import type { RootContent } from 'mdast';
import { joinedNumbers, overlap } from '../compile/list-numbers.ts';
import { placeholderText, readPlaceholders } from '../compile/placeholder-syntax.ts';
import type { PlaceholderPart } from '../compile/placeholder-syntax.ts';
import { KEEP_ESCAPE } from '../compile/placeholders.ts';
import { isDocumented } from '../compile/documented-placeholders.ts';
import { OTHER_NAMES } from '../compile/page-placeholders.ts';
import { SMART_PUNCTUATION } from '../compile/compile-format.ts';
import { spelled } from '../compile/placeholder-names.ts';
import { newReplacer } from '../compile/replacements.ts';
import { replacementsOf } from '../compile/text-steps.ts';
import type { TextStepName } from '../compile/text-steps.ts';
import { BoundText } from '../rtf/bound-text.ts';
import type {
  ClassifiedConstruct,
  ClassifyReading,
  FileReading,
  FoundConstruct,
} from './classify-constructs.ts';
import { markedPlaces } from './character-runs.ts';
import { INLINE } from './inline-constructs.ts';
import type { ClassifiedSection } from './classify-folder.ts';
import { spanOf, typedPlaces } from './typed-places.ts';
import type { StyleRoles } from './style-mapping.ts';
import { lostEnd, suffixEnd, titleEnd } from './written-ends.ts';
import { formWords, titleOf, writtenForms } from './written-forms.ts';
import { joined, linesOnlyIn } from './written-marks.ts';
import type { FormLines } from './written-marks.ts';

/** Names in a sentence, each in quotes and once. */
const quoted = (names: readonly string[]) =>
  [...new Set(names)].map((name) => `"${name}"`).join(', ');

/**
 * The style whose text the format would write for a construct by its Markdown. A list takes its
 * marks from its paragraphs, not its style, and code in a language takes a fence where the style for
 * code blocks has one.
 */
function writtenStyle(
  { kind, style }: ClassifiedConstruct,
  { code, bullet, numbered }: StyleRoles,
): string[] {
  if (style.by !== 'markdown' || style.style === undefined) {
    return [];
  }
  if (style.style === bullet || style.style === numbered) {
    return [];
  }
  return [kind === 'code' ? code : style.style];
}

/** Whether the format writes text for a style, or for the one that a style for list items is like. */
function isMarked(style: string, marked: ReadonlySet<string>): boolean {
  const held = heldStyle(style);
  return (
    marked.has(style) || (held !== undefined && (held.of === undefined || marked.has(held.of)))
  );
}

/** Whether a text step runs replacements. */
const isReplacementStep = (step: TextStepName) =>
  step === 'project-replacements' || step === 'format-replacements';

/** Each replacement that the compile of a file runs, in order. */
export const replacementRows = ({ chain, model }: Pick<ClassifyReading, 'chain' | 'model'>) =>
  chain.filter(isReplacementStep).flatMap((step) => replacementsOf(step, model));

/** Each replacement of the compile that changes the text of a file's items, for the review. */
function replacedIn(reading: ClassifyReading, texts: readonly string[]): string[] {
  const rows = replacementRows(reading);
  let items = texts.map((text) => BoundText.of(text));
  const replace = newReplacer();
  const changing: string[] = [];
  for (const row of rows) {
    const after = items.map((item) => replace(item, [row]));
    if (after.some(({ text }, at) => text !== items[at]!.text)) {
      changing.push(`"${row.replace}" to "${row.with}"`);
    }
    items = after;
  }
  return changing.length === 0
    ? []
    : [
        `These replacements of the compile change text that the file holds: ${changing.join(', ')}. So the compiled file has the new text.`,
      ];
}

/**
 * What to say of each numbered list that the project holds as the end of the one before it. A list
 * that comes in as raw markup is one construct, and keeps its numbers.
 */
const joinedLists = ({ body, from }: FileReading, constructs: readonly FoundConstruct[]) =>
  joinedNumbers(body)
    .filter(
      ({ start, end }) =>
        !constructs.some(
          ({ construct: { kind, place } }) =>
            kind === 'list' && overlap({ start: start + from, end: end + from }, place),
        ),
    )
    .flatMap(({ lines }) => lines);

/** Whether a construct starts where a block does, so that the project holds the block as text. */
const isHeldAsText = (
  { from }: FileReading,
  node: RootContent,
  blocks: readonly ClassifiedConstruct[],
): boolean => blocks.some(({ place }) => place.start === from + spanOf(node).start);

/** What to say of the line breaks that end a file whose last block is its last section's own text. */
function endOtherwise(
  read: FileReading,
  nodes: readonly RootContent[],
  blocks: readonly ClassifiedConstruct[],
  section: ClassifiedSection,
): string[] {
  const { text } = section;
  const node = nodes.at(-1);
  const last = blocks.at(-1);
  if (node === undefined || last === undefined || text === undefined) {
    return [];
  }
  // A footnote that a project holds has no construct. The compile writes each at the end of the file,
  // and one line break after the last one.
  const isNote = nodes.some(
    (each) => each.type === 'footnoteDefinition' && !isHeldAsText(read, each, blocks),
  );
  if (isNote) {
    return lostEnd(read, node, {
      ...last,
      kind: 'footnoteDefinition',
      style: { by: 'markdown' },
      more: [],
    });
  }
  if (titleOf([section], node, read) !== undefined) {
    return titleEnd(read, node);
  }
  if (text.end < read.from + spanOf(node).end) {
    return suffixEnd(read);
  }
  return lostEnd(read, node, last);
}

/** The text of each item of a file: each section's title, and its own text. */
const ownTexts = (text: string, sections: readonly ClassifiedSection[]): string[] =>
  sections.flatMap(({ title, text: own }) => [
    ...(title === undefined ? [] : [title]),
    ...(own === undefined ? [] : [text.slice(own.start, own.end)]),
  ]);

/** Whether the compile fills in a placeholder, or one in its argument. It leaves any other as written. */
const isFilled = (part: PlaceholderPart): boolean =>
  part.kind === 'placeholder' &&
  (isDocumented(part.name) || OTHER_NAMES.has(spelled(part.name)) || part.argument.some(isFilled));

/** The lines of a file whose curly quotes, dashes or ellipses the compile writes as plain characters. */
function punctuationLines({ reading, linesBefore }: FileReading, text: string): number[] {
  if (!reading.model.format.removeSmartPunctuation || !reading.chain.includes('punctuation')) {
    return [];
  }
  return text
    .split('\n')
    .flatMap((line, at) =>
      SMART_PUNCTUATION.some(([curly]) => line.search(curly) !== -1) ? [at + 1 - linesBefore] : [],
    );
}

/** The lines of a file with a placeholder whose one backslash the compile leaves out. */
function unescapedLines({ body }: FileReading): number[] {
  return body
    .split('\n')
    .flatMap((line, at) =>
      readPlaceholders(line).some(
        (part) =>
          part.kind === 'placeholder' && part.slashes === 1 && !KEEP_ESCAPE.has(spelled(part.name)),
      )
        ? [at + 1]
        : [],
    );
}

/** What the compile writes otherwise in a file. */
export interface Written {
  /** What to say of each construct that a project can't hold whole. */
  constructs: string[];
  /** The lines of the Markdown that the compile writes in a form of its own. */
  forms: FormLines;
  /** What to say of the rest of the file. */
  others: string[];
}

/** What the compile writes otherwise, in words. */
export const writtenWords = (
  read: FileReading,
  { constructs, forms, others }: Written,
): string[] => [...constructs, ...formWords(forms, read), ...others];

/** What the compile writes otherwise in one read of a file, and not in another read of it. */
export const writtenOnlyIn = (one: Written, other: Written): Written => ({
  constructs: one.constructs.filter((each) => !other.constructs.includes(each)),
  forms: linesOnlyIn(one.forms, other.forms),
  others: one.others.filter((each) => !other.others.includes(each)),
});

/**
 * What the compile writes otherwise in a file, for the review: each block that a project can't hold
 * whole in its style, the Markdown that the compile writes in a form of its own, the numbered lists
 * that become one, the text in a style that the format writes nothing for, and the placeholders,
 * which it fills in. Then come the replacements that change the text of the file's items, and the line
 * breaks that end the file.
 */
export function writtenOtherwise(
  read: FileReading,
  nodes: readonly RootContent[],
  constructs: readonly FoundConstruct[],
  sections: readonly ClassifiedSection[],
  text: string,
): Written {
  const { reading, body } = read;
  // The layout writes the marks of a title.
  const isOwn = ({ construct: { place } }: FoundConstruct) =>
    sections.every(({ text: own, place: all }) => {
      const isIn = place.start >= all.start && place.start < all.end;
      return !isIn || own === undefined || place.end > own.start;
    });
  const unmarked = constructs
    .filter(isOwn)
    .flatMap(({ construct }) => writtenStyle(construct, reading.roles))
    .filter((style) => !isMarked(style, reading.marked));
  const placeholders = readPlaceholders(body).flatMap((part) =>
    part.kind === 'placeholder' && part.slashes !== 1 && isFilled(part)
      ? [placeholderText(part, { slashes: false })]
      : [],
  );
  const all = constructs.map(({ construct }) => construct);
  const blocks = all.filter(({ kind }) => !INLINE.has(kind));
  const typed = typedPlaces(all, reading.writing, 'all', read.from);
  return {
    constructs: constructs.flatMap(({ otherwise }) => otherwise ?? []),
    forms: joined([
      writtenForms(read, nodes, blocks, sections, { typed, runs: markedPlaces(all, read.from) }),
      {
        punctuation: punctuationLines(read, text),
        unescaped: unescapedLines(read),
      },
    ]),
    others: [
      ...joinedLists(read, constructs),
      ...(unmarked.length === 0
        ? []
        : [
            `The compile format writes no Markdown for these styles: ${quoted(unmarked)}. So the compiled file has their text without its marks.`,
          ]),
      ...(placeholders.length === 0
        ? []
        : [
            `The compile fills in these placeholders: ${quoted(placeholders)}. To keep one as written, type a backslash before its <.`,
          ]),
      ...replacedIn(reading, ownTexts(text, sections)),
      ...endOtherwise(read, nodes, blocks, sections.at(-1)!),
    ],
  };
}

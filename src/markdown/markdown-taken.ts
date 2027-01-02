/**
 * Markdown as an editor takes it while a person types: each part that a project can hold becomes
 * paragraphs, and each other part stays out, with why. A part that stays out stops nothing else,
 * and the paragraphs that it stands for stay as they were.
 */
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import { formed } from './markdown-form.ts';
import type { FormPart } from './markdown-form.ts';
import type { Standing } from './markdown-held.ts';
import { hiddenIn } from './markdown-pieces.ts';
import type { MarkdownPart, MarkdownRead, PartBlocks } from './markdown-parts.ts';
import { itemComment } from './markdown-tree.ts';
import { treeMarkdown } from './tree-markdown.ts';
import type { Atom, TextBlock } from './markdown-tree.ts';
import { markdownRoot } from './markdown-write.ts';
import { shownBlocks } from './paragraph-blocks.ts';
import { endApart, endRead, withEnds } from './text-end.ts';
import type { StyleRoles } from './style-mapping.ts';

/** A part of some Markdown that a document does not take. */
export interface RefusedPart extends Standing {
  /** Where its source starts in the Markdown. */
  start: number;
  /** Where its source ends. It is where it starts for a paragraph that the Markdown leaves out. */
  end: number;
  /** Its source, or nothing for a paragraph that the Markdown leaves out. */
  source: string;
  /** Why the document does not take it. */
  reason: string;
}

/** What a document takes of some Markdown. */
export interface TakenMarkdown {
  /** The paragraphs that the document holds now. */
  paragraphs: WrittenParagraph[];
  /** The parts that it does not take, in order. */
  refused: RefusedPart[];
}

/** What else decides what a document takes of some Markdown. */
export interface TakeOptions {
  /**
   * The Markdown that the person changed, as read. A note or picture that it adds shows by its own
   * words there, so the person can change it or take it out. The line breaks at the end of the new
   * Markdown then say how many empty last lines the text has.
   */
  shown?: MarkdownRead | undefined;
  /** Why the document takes no part with a source, by that source, as its save found. */
  known?: ReadonlyMap<string, string> | undefined;
}

/** What to say of a definition that nothing in the Markdown names. */
const UNNAMED =
  'Nothing in the text refers to this note or link, so the document has no place for it.';

/** The pieces of some Markdown, with the notes and pictures of each part that has no place. */
const atomsIn = ({ parts }: MarkdownRead): Atom[] =>
  parts.flatMap(({ read: { blocks, worded = [] } }) => [
    ...blocks.flatMap((block) => (block.kind === 'text' ? block.atoms : [])),
    ...worded,
  ]);

/** Why a document takes nothing of a part, as the part alone says, if so. */
function stopOf({ blocks, stopped, defines }: PartBlocks, named: ReadonlySet<string>) {
  if (stopped !== undefined) {
    return stopped;
  }
  if (defines !== undefined && !named.has(defines)) {
    return UNNAMED;
  }
  const comment = blocks.find((block) => block.kind === 'item');
  return comment && `"${itemComment(comment.item, comment.seal)}" has no place.`;
}

/**
 * A part's source as blocks, one for each line that holds something, by which the form lines the
 * part up with the paragraphs that it stands for. A definition stands for none.
 */
function sourceBlocks(source: string, { defines }: PartBlocks): TextBlock[] {
  if (defines !== undefined) {
    return [];
  }
  return source
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((value) => ({ kind: 'text', shape: { kind: 'paragraph' }, atoms: [{ value }] }));
}

/** The parts as the form reads them, those in `held` as their source. */
const formParts = (read: MarkdownRead, held: ReadonlyMap<number, string>): FormPart[] =>
  read.parts.map((part, at) =>
    held.has(at)
      ? { held: true, blocks: sourceBlocks(sourceOf(read, part), part.read) }
      : { held: false, blocks: part.read.blocks.filter((block) => block.kind === 'text') },
  );

/** A part's source in its Markdown. */
export const sourceOf = ({ markdown }: MarkdownRead, { start, end }: MarkdownPart) =>
  markdown.slice(start, end);

/**
 * What a document takes of some Markdown, part by part. A part that a project cannot hold, or that
 * the paragraphs cannot take, stays out with why, and the rest becomes paragraphs. So does a
 * paragraph whose note Markdown shows only as a place, where the Markdown leaves the place out.
 *
 * @param read - The Markdown, as `readMarkdownParts` reads it.
 * @param before - The paragraphs that the Markdown came from.
 * @param roles - Which style means what.
 * @param options - What else decides it.
 * @returns The paragraphs, and the parts that stay out.
 */
export function takeMarkdown(
  read: MarkdownRead,
  before: WrittenParagraph[],
  roles: StyleRoles,
  { shown, known }: TakeOptions = {},
): TakenMarkdown {
  const ends = shown && endRead(read, shown);
  // No Markdown at all says nothing of an empty line.
  if (!ends || (read.parts.length === 0 && ends.after === 0)) {
    return takenOver(read, before, roles, { shown, known });
  }
  const was = endApart(before, roles);
  const { paragraphs, refused } = takenOver(read, was.body, roles, { shown, known });
  const { body } = endApart(paragraphs, roles);
  const moves = ends.isAfter ? Math.min(ends.before, was.ends.length) : 0;
  const placed = (at: number) => (at >= was.body.length ? at + moves : at);
  return {
    paragraphs: withEnds(body, was, ends),
    refused: refused.map((part) => ({ ...part, at: placed(part.at), over: part.over.map(placed) })),
  };
}

/** What a document takes of some Markdown, over paragraphs whose empty last lines it does not show. */
function takenOver(
  read: MarkdownRead,
  before: WrittenParagraph[],
  roles: StyleRoles,
  { shown, known }: TakeOptions,
): TakenMarkdown {
  const named = new Set(read.parts.flatMap((part) => part.read.names));
  const held = new Map<number, string>();
  for (const [at, part] of read.parts.entries()) {
    const reason = stopOf(part.read, named) ?? known?.get(sourceOf(read, part));
    if (reason !== undefined) {
      held.set(at, reason);
    }
  }
  const left = new Map<number, { after: number | undefined; reason: string }>();
  const isHidden = hiddenIn(before, shown ? atomsIn(shown) : []);
  // Each turn holds at least one more part or paragraph, so the turns end.
  for (;;) {
    const keeps = new Set(left.keys());
    const made = formed(formParts(read, held), {
      before,
      roles,
      isHidden,
      isUnshown: () => false,
      keeps,
      showsAlignments: true,
    });
    if (made.stops.length === 0) {
      holdDefinitions(read, held);
      return { paragraphs: made.paragraphs, refused: refusedParts(read, made, held, left) };
    }
    for (const stop of made.stops) {
      if ('part' in stop) {
        held.set(stop.part, held.get(stop.part) ?? stop.error.message);
      } else {
        left.set(stop.paragraph, { after: stop.after, reason: stop.error.message });
      }
    }
  }
}

/**
 * Holds each footnote or link definition that only parts held already name, for the reason of the
 * first of them: the paragraphs hold none of what it says.
 */
function holdDefinitions({ parts }: MarkdownRead, held: Map<number, string>): void {
  const taken = new Set(parts.flatMap(({ read }, at) => (held.has(at) ? [] : read.names)));
  const reasons = [...held].map(([at, reason]) => ({ names: parts[at]!.read.names, reason }));
  for (const [at, { read }] of parts.entries()) {
    const { defines } = read;
    const reason = reasons.find(({ names }) => defines !== undefined && names.includes(defines));
    if (reason && !held.has(at) && !taken.has(defines!)) {
      held.set(at, reason.reason);
    }
  }
}

/** The parts and paragraphs that stay out, each with its place in the Markdown, in order. */
function refusedParts(
  read: MarkdownRead,
  { paragraphs, stands }: ReturnType<typeof formed>,
  held: ReadonlyMap<number, string>,
  left: ReadonlyMap<number, { after: number | undefined; reason: string }>,
): RefusedPart[] {
  const parts = [...held].map(([at, reason]): RefusedPart => {
    const part = read.parts[at]!;
    const standing = stands.get(at) ?? { at: paragraphs.length, over: [] };
    const { start, end } = part;
    return { start, end, source: sourceOf(read, part), reason, ...standing };
  });
  const gone = [...left.values()].map(({ after, reason }): RefusedPart => {
    const place = after === undefined ? 0 : read.parts[after]!.end;
    return { start: place, end: place, source: '', reason, at: paragraphs.length, over: [] };
  });
  return [...parts, ...gone].toSorted((one, other) => one.start - other.start);
}

/**
 * Paragraphs as Markdown, with each part that the document does not take as the person typed it,
 * in the place of the paragraphs that it stands for.
 *
 * @param paragraphs - The document's paragraphs.
 * @param roles - Which style means what.
 * @param refused - The parts, as `takeMarkdown` gives them.
 * @returns The Markdown.
 */
export function markdownWithRefused(
  paragraphs: WrittenParagraph[],
  roles: StyleRoles,
  refused: readonly RefusedPart[],
): string {
  const over = new Set(refused.flatMap((part) => part.over));
  const sourcesAt = (place: number) =>
    refused
      .filter(({ source, at }) => source !== '' && Math.min(at, paragraphs.length) === place)
      .map(({ source }) => ({ type: 'html' as const, value: source }));
  const runs = shownBlocks(paragraphs, roles).map((block, at) => ({
    blocks: over.has(at) ? [] : [block],
    after: sourcesAt(at + 1),
  }));
  return treeMarkdown(markdownRoot([{ blocks: [], after: sourcesAt(0) }, ...runs]), roles.listMark);
}

/**
 * Makes each split and each join of paragraphs by one side of a merge in every version, where the other
 * side changed the same paragraphs. Then the merge compares only their words.
 */
import type { DocumentText } from '../document/document.ts';
import { cutParagraph, joinParagraphs } from '../edit/cut-paragraph.ts';
import type { BaseSpan } from '../edit/cut-paragraph.ts';
import type { EditConflict } from '../edit/edit-rebase.ts';
import { isRange } from '../edit/edit-rebase.ts';
import type { DocumentEdit } from '../edit/editable.ts';
import type { Break } from './break-places.ts';
import { changesIn, regionsIn } from './break-regions.ts';
import type { Run } from './break-regions.ts';
import { breaksIn } from './break-stretches.ts';
import { endsBetween, tokensOf, wordsAcross } from './break-words.ts';
import type { Version } from './break-words.ts';
import type { Sides } from './page-merge.ts';
import type { ParagraphFace } from './paragraph-faces.ts';
import { plainText } from './text-compare.ts';

/** Whether a paragraph starts with a space, or ends with one. A note there is no space. */
const startsSpaced = ({ read: { text } }: ParagraphFace) =>
  text[0]?.note === undefined && /^\s/u.test(plainText(text));
const endsSpaced = ({ read: { text } }: ParagraphFace) =>
  text.at(-1)?.note === undefined && /\s$/u.test(plainText(text));

/**
 * A version with each split and join made that it does not have. A split leaves the space there where
 * the side that made it has it.
 */
function withBreaks(
  side: keyof Sides<Version>,
  versions: Sides<Version>,
  breaks: readonly Break[],
) {
  const { text: given, faces } = versions[side];
  const text = structuredClone(given);
  const spans: BaseSpan[][] = faces.map((_, paragraph) => [{ at: 0, paragraph, start: 0 }]);
  for (const { gaps, by } of breaks.toReversed()) {
    const gap = gaps[side];
    if (!gap) {
      continue;
    }
    const [one, next] = gap;
    const [first, second] = gaps[by]!;
    const isSplit = endsBetween(first, second) > 0;
    if (isSplit === endsBetween(one, next) > 0) {
      continue;
    }
    const face = faces[one.paragraph]!;
    if (isSplit) {
      const before = plainText(face.read.text).slice(0, next.start);
      const space = { start: Math.max(before.trimEnd().length, one.end), end: next.start };
      const parts = versions[by].faces;
      if (endsSpaced(parts[first.paragraph]!)) {
        space.start = space.end;
      } else if (startsSpaced(parts[second.paragraph]!)) {
        space.end = space.start;
      }
      const { edge } = parts[second.paragraph]!;
      cutParagraph(text, one.paragraph, { ...space, notes: next.notes }, edge, spans);
      continue;
    }
    const isSpaced =
      first.end === second.start || endsSpaced(face) || startsSpaced(faces[next.paragraph]!);
    const space = isSpaced ? '' : ' ';
    joinParagraphs(text, { first: one.paragraph, count: endsBetween(one, next), space }, spans);
  }
  return { text, spans };
}

/** Three versions with the same splits and joins, and the way back to the base as it was. */
export interface SharedBreaks {
  versions: Sides<DocumentText>;
  /** The paragraphs of that base that stay a conflict, as a split has more than one place there. */
  apart: Run[];
  /** A conflict of those versions, with its places in the base as it was. */
  inBase: (conflict: EditConflict) => EditConflict;
}

/** An edit to the base with the splits and the joins, as an edit to the base as it was. */
function editInBase(
  edit: DocumentEdit,
  spans: readonly BaseSpan[][],
  base: readonly ParagraphFace[],
): DocumentEdit {
  const placeOf = (paragraph: number, offset: number) => {
    const span = spans[paragraph]!.findLast(({ at }) => at <= offset)!;
    return { paragraph: span.paragraph, offset: span.start + offset - span.at };
  };
  /** The paragraph of the base that starts at a paragraph or next after its start. */
  const startOf = (paragraph: number) => {
    const span = spans[paragraph]?.[0];
    return span ? span.paragraph + (span.start > 0 ? 1 : 0) : base.length;
  };
  if (isRange(edit)) {
    const start = placeOf(edit.paragraph, edit.start);
    const end = placeOf(edit.paragraph, edit.end);
    // An edit across a join is in two paragraphs of the base, and names its words in the first.
    const last =
      start.paragraph === end.paragraph
        ? end.offset
        : plainText(base[start.paragraph]!.read.text).length;
    return { ...edit, paragraph: start.paragraph, start: start.offset, end: last };
  }
  if ('paragraph' in edit) {
    return { ...edit, paragraph: placeOf(edit.paragraph, 0).paragraph };
  }
  if ('first' in edit) {
    const first = startOf(edit.first);
    return { ...edit, first, count: startOf(edit.first + edit.count) - first };
  }
  return edit;
}

/**
 * Makes the splits and the joins of each side in every version, where the other side changed those
 * paragraphs too.
 *
 * @param versions - The three versions, each with its paragraphs, read already.
 * @param isBoth - Whether the merge takes the text of both sides in a conflict.
 * @returns The versions with the same splits and joins. None where there is nothing to share.
 */
export function withSharedBreaks(
  versions: Sides<Version>,
  isBoth = false,
): SharedBreaks | undefined {
  const { base, ours, theirs } = versions;
  const across = [base, ours, theirs].flatMap(({ faces }) => wordsAcross(faces));
  const cuts = new Map(across.map((parts) => [parts.join(''), parts]));
  const tokens = {
    base: tokensOf(base.faces, cuts),
    ours: tokensOf(ours.faces, cuts),
    theirs: tokensOf(theirs.faces, cuts),
  };
  const changes = {
    ours: changesIn(base, ours, theirs),
    theirs: changesIn(base, theirs, ours),
  };
  const found = regionsIn(versions, tokens, changes).map((region) =>
    breaksIn(region, versions, tokens, changes, isBoth),
  );
  const breaks = found.flatMap((each) => each.breaks);
  const apart = found.flatMap((each) => each.apart);
  if (breaks.length === 0 && apart.length === 0) {
    return undefined;
  }
  const was = withBreaks('base', versions, breaks);
  const placeOf = (paragraph: number) => {
    const at = was.spans.findIndex((spans) => spans[0]!.paragraph >= paragraph);
    return at < 0 ? was.spans.length : at;
  };
  return {
    versions: {
      base: was.text,
      ours: withBreaks('ours', versions, breaks).text,
      theirs: withBreaks('theirs', versions, breaks).text,
    },
    apart: apart.map(({ from, to }) => ({ from: placeOf(from), to: placeOf(to) })),
    inBase: ({ reason, edit, over }) => ({
      reason,
      edit: editInBase(edit, was.spans, base.faces),
      over: editInBase(over, was.spans, base.faces),
    }),
  };
}

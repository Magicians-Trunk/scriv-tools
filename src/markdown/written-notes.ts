/** The lines of a file's footnotes that the compile writes otherwise. */
import type { FootnoteDefinition, RootContent } from 'mdast';
import { linesBetween } from './block-space.ts';
import type { FileReading } from './classify-constructs.ts';
import type { ClassifiedSection } from './classify-folder.ts';
import { endsInLayout } from './layout-own-lines.ts';
import { spanOf } from './typed-places.ts';
import { breaksOfSuffix } from './written-ends.ts';
import { isLoose, linesOfSpace } from './written-gaps.ts';
import { wrapLines } from './written-lines.ts';
import type { FormReading } from './written-lines.ts';
import type { FormLines } from './written-marks.ts';
import { blockAt } from './written-sections.ts';

/** What stands before the text of a footnote as the compile writes it. */
const NOTE_LABEL = /\]: $/;

/** The lines of a footnote with other spaces around its text than the compile writes. */
function noteSpaces(
  { body }: FileReading,
  { children, position }: FootnoteDefinition,
): Pick<FormLines, 'noteSpaces' | 'spaces'> {
  // A footnote with no text is raw markup.
  const [first] = children;
  const { start, end } = position!;
  return {
    ...(NOTE_LABEL.test(body.slice(start.offset, spanOf(first!).start))
      ? {}
      : { noteSpaces: [start.line] }),
    ...(/[ \t]$/.test(body.slice(start.offset, end.offset)) ? { spaces: [end.line] } : {}),
  };
}

/**
 * The line of a footnote that the project holds, by the form that the compile writes otherwise. The
 * compile writes each after the text of its file, with an empty line before it.
 */
export function noteLines(
  file: FormReading,
  nodes: readonly RootContent[],
  at: number,
  note: FootnoteDefinition,
  { hasOwnLabel, sections }: { hasOwnLabel: boolean; sections: readonly ClassifiedSection[] },
): FormLines {
  const { line } = note.position!.start;
  const before = nodes[at - 1];
  const one = before && blockAt(file, before);
  const isMoved = nodes.slice(at + 1).some((node) => blockAt(file, node) !== undefined);
  // The space before the footnotes at the end of a file holds one empty line fewer.
  const isLess = !isMoved && file.read.reading.writing.spaces && one?.last.style.by !== 'raw';
  const inFile = before === undefined ? 0 : linesBetween(before, note);
  const held = Math.max(inFile - Number(isLess), 0);
  const isLayouts = before !== undefined && endsInLayout(file.read, sections, before);
  // The compile can cut the line breaks that raw markup holds at the end of its document.
  const isCut = one?.last.style.by === 'raw' && file.read.reading.writing.trims;
  // The space of a list's last item holds the lines there, where its style or its items write one more.
  const { spaces, endsLists } = file.read.reading.writing;
  const isHeldByItem = !isMoved && one?.isList === true && spaces && (endsLists || isLoose(one));
  const bySpace = isHeldByItem ? held : one && linesOfSpace(file.read, one, held);
  const ownSpace = isCut ? 0 : bySpace;
  const spaceOf = isLayouts ? breaksOfSuffix(file.read, inFile) : ownSpace;
  const lines = 1 + (spaceOf ?? 0);
  return {
    wraps: wrapLines(file, note),
    ...noteSpaces(file.read, note),
    ...(hasOwnLabel ? {} : { footnotes: [line] }),
    ...(isMoved ? { moved: [line] } : {}),
    ...(before !== undefined && lines > inFile ? { more: [line] } : {}),
    ...(isLayouts && lines < inFile ? { fewer: [line] } : {}),
  };
}

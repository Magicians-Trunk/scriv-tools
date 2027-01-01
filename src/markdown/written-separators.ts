/** The separators between the sections of a file that the compile writes otherwise. */
import type { CompileFormat } from '../compile/compile-format.ts';
import { asksOfItem } from '../compile/separator-placeholders.ts';
import type { FileReading } from './classify-constructs.ts';
import type { ClassifiedSection } from './classify-folder.ts';
import type { UsedLayout } from './classify-layouts.ts';
import { betweenTexts, separatorsBack } from './separator-texts.ts';
import type { RunBack } from './classify-steps.ts';
import type { ScrivenerModel } from '../project/model.ts';
import type { SeparatorsBack } from './separator-texts.ts';
import { lineAt } from './written-lines.ts';
import type { FormReading } from './written-lines.ts';
import { isOwnList } from './written-sections.ts';
import type { FormLines } from './written-marks.ts';
import { spanOf } from './typed-places.ts';
import { BLANK_LINE } from '../compile/section-layout.ts';
import type { RootContent } from 'mdast';

/**
 * Whether the text between two sections of a file is what the compile writes there, by the section type of
 * each, where it is known.
 */
export type BetweenSections = (
  text: string,
  previous: string | undefined,
  next: string | undefined,
) => boolean;

/** What says whether the compile writes a text between two sections. */
function betweenSections(
  { separatorTexts, separators, numbered }: SeparatorsBack,
  format: CompileFormat,
  used: readonly UsedLayout[],
): BetweenSections {
  const layoutOf = (id: string | undefined) =>
    used.find(({ sectionType }) => sectionType === id)?.layout;
  return (text, previous, next) => {
    const chosen = betweenTexts(format, layoutOf(previous), layoutOf(next));
    const texts = separatorTexts.get(chosen);
    // The values of placeholders and the labels of images are others at each place.
    const varies =
      asksOfItem(chosen) || numbered.some((pattern) => texts?.some((each) => each.match(pattern)));
    return texts?.includes(text) === true || (varies && !separators.includes(text));
  };
}

/**
 * What the compile of a model writes between sections, as `separatorsBack` gives it, with what says whether
 * it writes a text there.
 */
export async function separatorsRead(
  model: ScrivenerModel,
  chain: RunBack['chain'],
  used: readonly UsedLayout[],
): Promise<SeparatorsBack & { between: BetweenSections }> {
  const separators = await separatorsBack(model, chain, used);
  return { ...separators, between: betweenSections(separators, model.format, used) };
}

const typeOf = ({ sectionType }: Pick<ClassifiedSection, 'sectionType'>) =>
  'sectionType' in sectionType ? sectionType.sectionType : undefined;

/** The first line of each section that the compile writes another separator before than the file has. */
export function otherSeparators(
  read: FileReading,
  sections: readonly ClassifiedSection[],
): number[] {
  const { body, from, reading } = read;
  return sections.slice(1).flatMap((next, at) => {
    const previous = sections[at]!;
    const text = body.slice(previous.place.end - from, next.place.start - from);
    return reading.between(text, typeOf(previous), typeOf(next))
      ? []
      : [lineAt(read, next.place.start)];
  });
}

/** The lines of a form that are not in the separators of a file, whose text is of no section. */
export function withoutSeparators(
  read: FileReading,
  sections: readonly ClassifiedSection[],
  lines: FormLines,
): FormLines {
  const between = sections.slice(1).map(({ place }, at) => ({
    first: lineAt(read, sections[at]!.place.end) + 1,
    end: lineAt(read, place.start),
  }));
  const isOwn = (line: number) => !between.some(({ first, end }) => first <= line && line < end);
  return { ...lines, more: lines.more?.filter(isOwn), fewer: lines.fewer?.filter(isOwn) };
}

/**
 * The first line of the text of each section that has other empty lines above it than the compile
 * writes after the separator: none, or one before a list that no empty line of the separator sets apart.
 */
export function openGaps(
  { read, held }: FormReading,
  nodes: readonly RootContent[],
  sections: readonly ClassifiedSection[],
): Pick<FormLines, 'more' | 'fewer'> {
  const { body, from, reading } = read;
  const gaps: Record<'more' | 'fewer', number[]> = { more: [], fewer: [] };
  for (const [at, { place, text, title }] of sections.slice(1).entries()) {
    const node = nodes.find((each) => spanOf(each).start + from >= place.start);
    if (node === undefined || title !== undefined || text?.start !== place.start) {
      continue;
    }
    const start = place.start - from;
    const inFile = body.slice(start, spanOf(node).start).split('\n').length - 1;
    const separator = body.slice(sections[at]!.place.end - from, start);
    const isSetApart =
      isOwnList(node, held.get(node)!.at(0)) &&
      !reading.writing.scripts &&
      !separator.endsWith(BLANK_LINE);
    const more = Number(isSetApart) - inFile;
    if (more !== 0) {
      gaps[more > 0 ? 'more' : 'fewer'].push(node.position!.start.line);
    }
  }
  return gaps;
}

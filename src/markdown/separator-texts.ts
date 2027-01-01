/** The texts that a format writes between sections, as the way back reads them. */
import type { CompileFormat } from '../compile/compile-format.ts';
import { RUN_ON_SEPARATOR } from '../compile/join-sections.ts';
import { BLANK_LINE, HARD_BREAK, pageBreakOf, SINGLE_RETURN } from '../compile/section-layout.ts';
import type { SectionLayout, Separators } from '../compile/section-layout.ts';
import { separatorsWritten } from '../compile/separator-images.ts';
import type { FilledSeparators } from '../compile/separator-images.ts';
import { chosenSeparator } from '../compile/section-separators.ts';
import type { ScrivenerModel } from '../project/model.ts';
import type { UsedLayout } from './classify-layouts.ts';
import type { RunBack } from './classify-steps.ts';
import { filledSeparators } from './filled-separators.ts';
import type { FilledSeparator } from './filled-separators.ts';
import { separatorDefinitions } from './layout-definitions.ts';
import type { SeparatorDefinition } from './layout-definitions.ts';

/**
 * The separators of the layouts in use, and the format's own where a section type in use takes them,
 * with no layout or a layout without separators of its own.
 */
const separatorChoices = (
  format: CompileFormat,
  used: readonly Pick<UsedLayout, 'layout'>[],
): Separators[] => [
  ...(used.some(({ layout }) => layout?.separators === undefined)
    ? [format.textSeparators, format.folderSeparators]
    : []),
  ...used.flatMap(({ layout }) => layout?.separators ?? []),
];

/** The separator that the compile writes between two texts, by their layouts, as the format has it. */
export const betweenTexts = (
  format: CompileFormat,
  previous: SectionLayout | undefined,
  next: SectionLayout | undefined,
): string =>
  chosenSeparator(
    { item: { type: 'Text' }, layout: previous },
    { item: { type: 'Text' }, layout: next },
    format,
  );

/**
 * What stands in a file for each separator that the compile can write between two sections: the
 * separators of the layouts in use, and the format's own where a section type in use takes them, with no
 * layout or a layout without separators of its own. A single return is a hard line break, or an
 * empty line before a heading. After a suffix that waits for subdocuments and runs on into a list,
 * a line break takes the place of an empty line, and a custom text takes one more before it.
 *
 * @param format - The compile format.
 * @param used - The layouts in use.
 * @param filled - The separators that an image tag fills, where the compile fills them in.
 */
function separatorTexts(
  format: CompileFormat,
  used: readonly Pick<UsedLayout, 'layout'>[],
  filled: FilledSeparators,
): Map<string, string[]> {
  const layouts = used.flatMap(({ layout }) => layout ?? []);
  const runsOn = layouts.some(({ suffixAfterSubdocuments }) => suffixAfterSubdocuments);
  const pageBreak = pageBreakOf(format.fileType);
  const textsOf = (typed: string): string[] => {
    if (typed === SINGLE_RETURN) {
      return [HARD_BREAK, BLANK_LINE];
    }
    const text = filled.get(typed)?.text.text ?? typed;
    if (!runsOn || typed === pageBreak) {
      return [text];
    }
    return [text, typed === BLANK_LINE ? RUN_ON_SEPARATOR : `${SINGLE_RETURN}${text}`];
  };
  return new Map(
    separatorChoices(format, used)
      .flatMap(({ before, between, after }) => [
        before,
        between,
        ...(after === undefined ? [] : [after]),
      ])
      .map((typed) => [typed, textsOf(typed)]),
  );
}

/** What a compile writes between sections. */
export interface SeparatorsBack {
  /** The texts, the longest first. */
  separators: string[];
  /** The texts of each separator, by the separator as the format has it. */
  separatorTexts: ReadonlyMap<string, readonly string[]>;
  /** Those that name an image by a label, as patterns that take any number of the label. */
  numbered: RegExp[];
  /** Those that the compile fills in for the section after them. */
  filled: FilledSeparator[];
  /** The definitions of the images that they name. */
  separatorDefinitions: SeparatorDefinition[];
}

/**
 * What the compile of a model writes between sections.
 *
 * @param model - The model.
 * @param chain - The text steps that ran.
 * @param used - The layouts in use.
 * @throws Error When the look for an image's file fails, as the files give it.
 */
export async function separatorsBack(
  model: ScrivenerModel,
  chain: RunBack['chain'],
  used: readonly Pick<UsedLayout, 'layout'>[],
): Promise<SeparatorsBack> {
  const { format } = model;
  const choices = separatorChoices(format, used);
  const filled = await separatorsWritten(model, chain, choices);
  const texts = separatorTexts(format, used, filled);
  const definitions = separatorDefinitions(filled, format);
  return {
    separators: [...new Set([...texts.values()].flat())].toSorted((a, b) => b.length - a.length),
    separatorTexts: texts,
    numbered: definitions.map(({ separator }) => separator),
    filled: chain.includes('late-placeholders') ? filledSeparators(choices) : [],
    separatorDefinitions: definitions,
  };
}

/**
 * The texts between sections that a file can have, the longest first. An image that a separator names
 * by a label can have another number at each place.
 *
 * @param text - The file's text.
 * @param back - What the compile writes between sections.
 */
export const separatorsIn = (
  text: string,
  { separators, numbered }: Pick<SeparatorsBack, 'separators' | 'numbered'>,
): string[] =>
  numbered.length === 0
    ? [...separators]
    : [
        ...new Set([
          ...separators,
          ...numbered.flatMap((pattern) => [...text.matchAll(pattern)].map(([found]) => found)),
        ]),
      ].toSorted((a, b) => b.length - a.length);

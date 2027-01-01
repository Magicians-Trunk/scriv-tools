/** The hierarchical number that the text of each entry asks for. */
import type { CompileState } from './compile-steps.ts';
import { hierarchicalNumbers } from '../document/numbering.ts';
import type { HierarchicalNumbers } from '../document/numbering.ts';
import { ancestorsOf } from '../project/project.ts';
import type { CompileInput } from '../project/model.ts';
import { ofKind } from '../rtf/bound-marks.ts';
import { includedParts } from './included-texts.ts';
import type { IncludedPart } from './included-texts.ts';
import { NUMBERING } from './item-placeholders.ts';
import { RESET_PREFIX, spelled } from './placeholder-names.ts';
import { parsePlaceholders } from './placeholder-syntax.ts';
import type { Piece } from './placeholder-syntax.ts';
import type { Entry } from './section.ts';
import { replacedText } from './text-steps.ts';

/** The first placeholder of a text, those in others too, that `is` takes, by its name. */
function firstNamed(text: string, is: (name: string) => boolean): string | undefined {
  const find = (pieces: Piece[]): string | undefined => {
    for (const piece of pieces) {
      if (piece.kind === 'text') {
        continue;
      }
      if (piece.slashes !== 1 && is(spelled(piece.name))) {
        return spelled(piece.name);
      }
      const inner = find(piece.argument);
      if (inner !== undefined) {
        return inner;
      }
    }
    return undefined;
  };
  return find(parsePlaceholders(text));
}

/**
 * The hierarchical numbering placeholder that sets the number of a text's item: `<$ahn>` wherever the
 * text has one, and else the first.
 */
export const numberingTag = (text: string): string | undefined =>
  firstNamed(text, (name) => name === 'ahn') ?? firstNamed(text, (name) => NUMBERING.test(name));

/** Whether a text restarts the hierarchical numbers, as `<$rst_hn>` does. */
const restartsNumbering = (text: string): boolean =>
  firstNamed(
    text,
    (name) =>
      name.startsWith(RESET_PREFIX) && NUMBERING.test(spelled(name.slice(RESET_PREFIX.length))),
  ) !== undefined;

/** An item of the compile that can have a hierarchical number, or a text that it includes. */
type Numbered = Parameters<typeof hierarchicalNumbers>[0][number];

/**
 * The hierarchical numbers that the texts of the entries ask for, after the state's replacements. An
 * included text has a number of its own, which goes on from the last one at its document's level.
 *
 * @param entries - The entries, in the order of the compile.
 * @param state - The state of the compile, whose replacements run first.
 * @param input - What the compile reads.
 * @returns The numbers.
 */
export function entryNumbers(
  entries: readonly Entry[],
  state: CompileState,
  { index, replace }: Pick<CompileInput, 'index' | 'replace'>,
): HierarchicalNumbers {
  const levels = new Map(entries.map(({ item, level }) => [item.id, level]));
  const numbered = entries.flatMap(({ item, level, text: whole }): Numbered[] => {
    const text = replacedText(whole, state.textSteps, state.model, replace);
    const parts = includedParts(text).toSorted((a, b) => a.start - b.start);
    const inside = Map.groupBy(parts, ({ of }) => of);
    // A placeholder that describes another document by a link numbers nothing.
    const linked = text.marks.filter(ofKind('binding')).map((mark) => ({ ...mark, of: undefined }));
    const apart = [...parts, ...linked].toSorted((a, b) => a.start - b.start);
    const ownOf = (part: IncludedPart) =>
      outside(
        text.text.slice(0, part.end),
        apart.filter(
          ({ of, start, end }) => of !== part.of && start >= part.start && end <= part.end,
        ),
        part.start,
      );
    const included = [...inside].map(([of, ranges]): Numbered => {
      const document = index.byId.get(of.item)!;
      return {
        item: document,
        // A document at the root of the binder is as high as one at the top of the Draft folder.
        level: levels.get(of.item) ?? Math.max(1, ancestorsOf(index, document).length),
        kind: numberingTag(ranges.map(ownOf).join('')),
        of,
      };
    });
    const own = outside(text.text, apart);
    return [
      {
        item,
        level,
        kind: numberingTag(own),
        ...(restartsNumbering(own) ? { restarts: true } : {}),
      },
      ...included,
    ];
  });
  return hierarchicalNumbers(numbered);
}

/** A text from an offset on, without some parts of it, which are in order. */
function outside(
  text: string,
  parts: readonly Pick<IncludedPart, 'start' | 'end'>[],
  offset = 0,
): string {
  let own = '';
  let from = offset;
  for (const { start, end } of parts) {
    own += text.slice(from, Math.max(from, start));
    from = Math.max(from, end);
  }
  return own + text.slice(from);
}

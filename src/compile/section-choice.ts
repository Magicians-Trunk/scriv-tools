/** The choice that a section which went whole from a file leaves to the person. */
import { choiceOf, fileIn } from './fix-choice.ts';
import type { FixChoice, NewFix } from './fix-choice.ts';
import type { NoMapBack } from './no-map-back.ts';
import { takenText } from './reason-text.ts';
import type { SectionFix } from './section-fixes.ts';

export type SectionGone = Extract<NoMapBack, { reason: 'section-gone' }>;

/** What a fix of a section does besides, in sentences. */
function besides(fix: SectionFix, item: string, titled: (id: string) => string): string[] {
  const listed = (ids: readonly string[]) => ids.map(titled).join(', ');
  const { inner = [], others } = fix;
  const stay = fix.fix === 'trash' ? fix.moves.map((move) => move.item) : [];
  return [
    ...(stay.length === 0
      ? []
      : [`These stay out of the Trash, in the place of ${titled(item)}: ${listed(stay)}.`]),
    ...(inner.length === 0
      ? []
      : [
          fix.fix === 'trash'
            ? `These went too, and each has its own question: ${listed(inner)}. Each goes to the Trash only where you pick that for it, and else takes the place of ${titled(item)}.`
            : `These went too, and each has its own question: ${listed(inner)}. This fix changes nothing in them.`,
        ]),
    ...(others === undefined ? [] : [othersText(others)]),
    ...(fix.isNotForAll
      ? ['This fix for each section that went from the file compiles to other text.']
      : []),
  ];
}

/** How many other files a fix changes, with the first of them. */
export const othersText = ([first, ...more]: readonly string[]) =>
  more.length === 0
    ? `It changes 1 other compiled file: ${first}.`
    : `It changes ${more.length + 1} other compiled files, and the first is ${first}.`;

/** What becomes of a section that went whole from a file. */
export function sectionChoice(
  output: string,
  file: string,
  reasons: readonly SectionGone[],
  titled: (id: string) => string,
): FixChoice {
  const { item, fixes } = reasons[0]!;
  const taken = new Set(reasons.flatMap(({ takenBy = [] }) => takenBy).map(takenText));
  const name = titled(item);
  const wordsOf = (fix: SectionFix) =>
    [
      fix.fix === 'trash'
        ? `Move ${name} to the Trash.`
        : `Turn Include in Compile off for ${name}.`,
      ...besides(fix, item, titled),
    ].join(' ');
  return choiceOf(
    output,
    {
      file,
      question: [`${file}: the whole section of ${name} went.`, ...taken, 'Which fix?'].join(' '),
      leave: 'Leave it, and change nothing.',
    },
    { gone: item },
    fixes.map((fix): NewFix => ({
      kind: fix.fix,
      words: wordsOf(fix),
      answer: { says: 'section', section: { file, item, fix: fix.fix } },
      of: fix.others?.map((other) => fileIn(output, other)),
    })),
  );
}

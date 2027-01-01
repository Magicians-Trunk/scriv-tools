/** The text of a page that takes some stretches of the project's version, and others of the file's. */
import type { SidesStep } from './compared-sides.ts';
import type { PageVersion } from './text-parts.ts';

/** Whose text a page takes at a place: one side's, or the project's with the file's after it. */
export type SideTaken = 'project' | 'file' | 'both';

/** A part of the page: its number in each version that has it, and the one that gives its text. */
interface TakenPart {
  from: 'project' | 'file';
  project?: number;
  file?: number;
}

/** What stands between two blocks where neither version has them beside each other. */
const EMPTY_LINE = '\n\n';

const numbersIn = ({ start, end }: SidesStep['file']) =>
  Array.from({ length: end - start }, (_, at) => start + at);

/** The parts that a stretch gives the page. A part that both versions have stands beside those of either. */
function partsTaken({ takes, project, file }: SidesStep, side: SideTaken): TakenPart[] {
  const ours = numbersIn(project).map((at): TakenPart => ({ from: 'project', project: at }));
  const theirs = numbersIn(file).map((at): TakenPart => ({ from: 'file', file: at }));
  const taken = takes === 'asks' ? side : takes;
  if (taken === 'both') {
    return [...ours, ...theirs];
  }
  const isPaired = takes === 'file' && ours.length === theirs.length;
  return taken === 'project'
    ? ours
    : theirs.map((part, at) => (isPaired ? { ...part, project: ours[at]!.project! } : part));
}

/** What a version has between two parts that stand beside each other in it, if they do. */
function gapIn(
  { text, parts }: PageVersion,
  above: number | undefined,
  below: number | undefined,
): string | undefined {
  return above !== undefined && below === above + 1
    ? text.slice(parts[above]!.end, parts[below]!.start)
    : undefined;
}

/**
 * The text of the page.
 *
 * @param versions - The project's version and the file's.
 * @param steps - The stretches of the page, as `comparedSides` gives them.
 * @param sideOf - Whose text a stretch takes that a person decides on.
 * @param front - The page's front matter, with its line end.
 * @param isInLines - Whether a paragraph ends at its line, so that no empty line parts two.
 */
export function pageOf(
  versions: Record<'project' | 'file', PageVersion>,
  steps: readonly SidesStep[],
  sideOf: (step: SidesStep) => SideTaken,
  front: string,
  isInLines: boolean,
): string {
  const { project, file } = versions;
  const parts = steps.flatMap((step) => partsTaken(step, sideOf(step)));
  const between = isInLines ? '\n' : EMPTY_LINE;
  let page = front;
  for (const [at, part] of parts.entries()) {
    const above = parts[at - 1];
    if (above !== undefined) {
      page +=
        gapIn(file, above.file, part.file) ??
        gapIn(project, above.project, part.project) ??
        between;
    } else if (front !== '') {
      page += '\n';
    }
    const { text, parts: own } = versions[part.from];
    const place = own[part[part.from]!]!;
    page += text.slice(place.start, place.end);
  }
  return `${page.trimEnd()}\n`;
}

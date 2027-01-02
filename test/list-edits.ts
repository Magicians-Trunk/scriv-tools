/** Each list that one or two edits make of a list of two levels, whose file shows no level, for tests. */

/** A point of a list, with each level that it can have: both, where the person typed it. */
export interface EditedPoint {
  words: string;
  levels: readonly number[];
}

type Points = readonly EditedPoint[];

/** The points before the edits, on two levels. */
export const TWO_LEVELS: Points = [
  { words: 'one', levels: [0] },
  { words: 'inner', levels: [1] },
  { words: 'two', levels: [0] },
  { words: 'last', levels: [1] },
];

/** Each list that one edit makes: a point that goes, changes or comes, moves, or swaps with another. */
function oneEdit(points: Points, words: string): Points[] {
  const places = points.map((_, at) => at);
  return [
    ...places.map((at) => points.toSpliced(at, 1)),
    ...places.map((at) => points.with(at, { ...points[at]!, words })),
    ...[...places, points.length].map((at) => points.toSpliced(at, 0, { words, levels: [0, 1] })),
    ...places.flatMap((from) =>
      places.map((to) => points.toSpliced(from, 1).toSpliced(to, 0, points[from]!)),
    ),
    ...places.flatMap((one) =>
      places.map((other) => points.with(one, points[other]!).with(other, points[one]!)),
    ),
  ];
}

/** The words of a list, which are all that its file shows. */
const fileOf = (points: Points) => points.map(({ words }) => `* ${words}\n`).join('');

/** The lists by their file, each point with the levels that any way to make the file gives it. */
function byFile(lists: readonly Points[]): Map<string, Points> {
  const files = new Map<string, Points>();
  for (const points of lists) {
    const file = fileOf(points);
    const known = files.get(file) ?? points;
    files.set(
      file,
      points.map(({ words, levels }, at) => ({
        words,
        levels: [...new Set([...known[at]!.levels, ...levels])],
      })),
    );
  }
  return files;
}

/** The files that one edit makes, and those that two make and one can't. */
export function editedFiles(): { one: Map<string, Points>; two: Map<string, Points> } {
  const first = oneEdit(TWO_LEVELS, 'first');
  const one = byFile([TWO_LEVELS, ...first]);
  const two = byFile(first.flatMap((points) => oneEdit(points, 'second')));
  const both = [...two].filter(
    ([file]) => !one.has(file) && !one.has(file.replace('second', 'first')),
  );
  return { one, two: new Map(both) };
}

/**
 * The points whose level is a guess that nobody hears of: each that took a level with no word, where the
 * edits leave its level open or give it another.
 *
 * @param points - The points of the file, with the levels that the edits can give them.
 * @param levels - The level that each took.
 * @param named - The words of the points that the command named.
 */
export const silentGuesses = (
  points: Points,
  levels: readonly (number | undefined)[],
  named: readonly string[],
): string[] =>
  points.flatMap(({ words, levels: open }, at) =>
    named.includes(words) || (open.length === 1 && open[0] === levels[at]) ? [] : [words],
  );

/**
 * How the sections of a file nest as items, and the level that the compile then writes each at. The
 * compile takes a title's hashes from the level of its item, whatever the file has.
 */

/** Where a section's item goes among those of its file. */
export interface NestedSection {
  /** How many levels it is below the item of the file's first section. */
  depth: number;
  /** The section whose item it goes under, from 0. None where it goes beside the file's first item. */
  under?: number;
}

/** What says how deep a section goes. */
export interface LevelledSection {
  /** The level of the title that its layout writes. None where it writes none. */
  level?: number | undefined;
  /** The level of the heading that it starts with, where its layout writes no level. */
  heading?: number | undefined;
}

/**
 * The levels that the sections of a file nest by. Where a layout writes the title of one, they are the
 * levels of the titles, since the compile takes a title's hashes from the place of its item. Where
 * each heading stays in its text, the compile writes the same text at any place. So the first section
 * is the file, and each other one goes under it, by its own heading.
 */
export const nestingLevels = (sections: readonly LevelledSection[]): (number | undefined)[] =>
  sections.some(({ level }) => level !== undefined)
    ? sections.map(({ level }) => level)
    : sections.map(({ heading = 1 }, at) => (at === 0 ? 0 : heading));

/**
 * Where the item of each section goes: under the last one before it that is shallower, or else
 * beside the first. A section with no level of its own has the one that its item lands at, so a
 * deeper heading after it goes under it. Where that is not known, the heading goes beside it.
 *
 * @param levels - The level of each section's heading. None where its layout gives it none.
 * @param landsAt - The level of the item of the first section, if it is known.
 */
export function nestedSections(
  levels: readonly (number | undefined)[],
  landsAt?: number,
): NestedSection[] {
  let above: { at: number; level: number | undefined }[] = [];
  return levels.map((level, at) => {
    const kept = above.findLastIndex(
      (each) => level !== undefined && each.level !== undefined && each.level < level,
    );
    above = above.slice(0, kept + 1);
    const under = above.at(-1)?.at;
    const depth = above.length;
    above.push({ at, level: level ?? landsAt });
    return under === undefined ? { depth } : { depth, under };
  });
}

/**
 * The sections whose headings the compile writes at another level than the file, from 0: at that of
 * their items. Where the level of the first item is not known, it is that of the first heading.
 *
 * @param levels - The level of each section's heading. None where its layout gives it none.
 * @param landsAt - The level of the item of the first section, if it is known.
 */
export function movedSections(
  levels: readonly (number | undefined)[],
  landsAt?: number,
): ReadonlySet<number> {
  const first = landsAt ?? levels[0];
  const nested = first === undefined ? [] : nestedSections(levels, landsAt);
  return new Set(
    nested.flatMap(({ depth }, at) =>
      [undefined, first! + depth].includes(levels[at]) ? [] : [at],
    ),
  );
}

/**
 * The sections, from 0, whose headings are more than one level deeper than the section that their
 * items go under. The compile writes each one level below it, which the file does not have.
 *
 * @param levels - The level of each section's heading. None where its layout gives it none.
 * @param landsAt - The level of the item of the first section, if it is known.
 */
export function skippingSections(
  levels: readonly (number | undefined)[],
  landsAt?: number,
): ReadonlySet<number> {
  const nested = nestedSections(levels, landsAt);
  return new Set(
    nested.flatMap(({ under }, at) =>
      under !== undefined && levels[at]! > (levels[under] ?? landsAt!) + 1 ? [at] : [],
    ),
  );
}

/** The tests of the table of separators, for one kind of project. */
import { describe, expect, it } from 'vite-plus/test';
import { openInMemory } from '../src/project/project.ts';
import type { Project } from '../src/project/project.ts';
import { blank, compiled, fromFolder, ingested } from './ingested-folder.ts';
import type { Blank } from './ingested-folder.ts';
import { FILES, PLACES, separated } from './separators-table.ts';

/** A project from a folder, whose format changes once it is made. */
async function changedLater(
  texts: Record<string, string>,
  change: (project: Project) => Promise<void>,
): Promise<Blank> {
  const held = await fromFolder(texts);
  await change(await openInMemory(held.dir, held.files));
  return held;
}

/** How each kind of project comes to be. */
const KINDS = {
  blank,
  'from a folder': fromFolder,
  'from a folder and changed since': changedLater,
};

/** The separators that the format of a project writes. */
const NAMES = [
  'a single return',
  'an empty line',
  'a page break',
  '*** on a line',
  '*** with a return before it',
  '*** with a return after it',
  '*** with a return on each side',
] as const;

/** Tests each separator at each place, for each file of the table, in a project of this kind. */
export function testSeparators(kind: keyof typeof KINDS): void {
  describe('the table of separators', () => {
    it.each(
      NAMES.flatMap((name) =>
        PLACES.flatMap((place) =>
          FILES.map(([gaps, files]) => [name, place, kind, gaps, KINDS[kind], files] as const),
        ),
      ),
    )(
      'comes back or is named with %s %s, in a project that is %s, for the files with %s',
      async (name, place, _kind, _gaps, make, files) => {
        const held = await make(files, (project) => separated(project, name, place));
        const { classification, result } = await ingested(held);
        const out = await compiled(held);
        const wrong = classification.files.flatMap(({ file, otherwise = [] }) => {
          const said = [
            ...otherwise,
            ...result.leftOut.filter((each) => each.startsWith(`${file}: `)),
          ];
          const text = files[file]!;
          return (out[file] === text) === (said.length === 0) ? [] : [[text, out[file], said]];
        });
        expect(wrong).toEqual([]);
      },
    );
  });
}

import type { ItemSpec } from './binder-items.ts';
import { layouts, mmd } from './compile-project.ts';
import { fixtureProject } from './fixture.ts';
import type { FixtureOptions } from './fixture.ts';
import { joined } from './joined-pieces.ts';
import { compileModel } from '../src/compile/compile.ts';
import type { NoMapBack } from '../src/compile/no-map-back.ts';
import type { ProjectOptions } from '../src/compile/project-options.ts';
import type { Scrformat } from '../src/compile/scrformat.ts';
import { uncompile } from '../src/compile/uncompile.ts';
import { readParagraphs } from '../src/edit/edit-pieces.ts';
import type { Inline } from '../src/edit/edit-pieces.ts';
import { readModel } from '../src/project/model.ts';

/** What comes back of a change to the compiled text of one item. */
export interface ChangedBack {
  /** The compiled text before the change. */
  compiled: string;
  /** The item's paragraphs with the change in them. */
  paragraphs: { text: Inline[]; cell: boolean }[];
  /** Why a change does not come back. */
  reasons: NoMapBack[];
}

/** A titled section with nothing of its layout's around it, and no metadata. */
export function bareSections(format: Scrformat) {
  const { textSection } = layouts(format);
  delete textSection.prefix;
  delete textSection.suffix;
  mmd(format).metadata = [];
}

/** Compiles one item with the options, changes `was` to `now` in the output, and runs it back. */
export async function changedBack(
  item: Omit<ItemSpec, 'id' | 'title'>,
  [was, now]: readonly [string, string],
  setOptions: (options: ProjectOptions) => void = () => undefined,
  fixture: Partial<FixtureOptions> = {},
): Promise<ChangedBack> {
  const read = async () =>
    await readModel(
      await fixtureProject({
        format: bareSections,
        compile: ({ projectSettings }) => setOptions(projectSettings.options),
        ...fixture,
        items: [{ id: 'A', title: 'Alpha', ...item }],
      }),
    );
  const [committed, project] = [await read(), await read()];
  const compiled = await compileModel(committed);
  if (!compiled.includes(was)) {
    throw new Error(`No "${was}" in ${JSON.stringify(compiled)}`);
  }
  const markdown = compiled.replace(was, now);
  const set = await uncompile({ committed, project, output: 'out.md', read: async () => markdown });
  const document = set.items[0]?.text?.document ?? (await committed.documents.promises.text('A'));
  return {
    compiled,
    paragraphs: readParagraphs(project.project, document).map(({ text, cell }) => ({
      text: joined(text),
      cell: cell !== undefined,
    })),
    reasons: set.files.flatMap((file) => file.changes.flatMap(({ noMapBack = [] }) => noMapBack)),
  };
}

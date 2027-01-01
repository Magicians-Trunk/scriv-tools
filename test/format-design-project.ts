import { fixtureFiles } from './fixture.ts';
import { listFormats } from '../src/compile/compile-format.ts';
import { compileModel } from '../src/compile/compile.ts';
import { readFormatDesign } from '../src/compile/format-design.ts';
import type { FormatDesign, LayoutDesign } from '../src/compile/format-design.ts';
import { setFormatDesign } from '../src/compile/format-edit.ts';
import { readModel } from '../src/project/model.ts';
import { openInMemory } from '../src/project/project.ts';
import type { Project } from '../src/project/project.ts';
import { saveProject } from '../src/project/save.ts';

/** The fixture's two documents, A and B, the first with curly quotes. */
export const ITEMS = [
  { id: 'A', title: 'First', text: String.raw`one \'93words\'94` },
  { id: 'B', title: 'Second', text: 'two' },
];

/** Makes a fixture of `ITEMS` in memory and opens it. Gives its folder, its files and the project. */
export async function opened(options = {}) {
  const { dir, files } = fixtureFiles({ items: ITEMS, ...options });
  return { dir, files, project: await openInMemory(dir, files) };
}

/** The project's first compile format. */
export const formatOf = async (project: Project) => (await listFormats(project))[0]!;

/** The project's section types. */
export const types = (project: Project) => project.sectionTypes;

/** Changes a format, saves it, and compiles what a fresh read of the project finds. */
export async function compiledWith(
  changed: (design: FormatDesign) => Partial<FormatDesign>,
  options = {},
) {
  const { dir, files, project } = await opened(options);
  const found = await formatOf(project);
  await setFormatDesign(project, found, changed(readFormatDesign(found)));
  await saveProject(project, { formats: [found] });
  return await compileModel(await readModel(await openInMemory(dir, files)));
}

/** Changes the layout the fixture's items use. */
export const withLayout = (change: Partial<LayoutDesign>) => (design: FormatDesign) => ({
  layouts: design.layouts.map((layout) =>
    layout.id === 'L-TEXT' ? { ...layout, ...change } : layout,
  ),
});

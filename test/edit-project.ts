import * as path from 'node:path';
import { fixtureFiles, STYLES } from './fixture.ts';
import type { FixtureFiles } from './fixture.ts';
import { compileModel } from '../src/compile/compile.ts';
import { projectDocuments } from '../src/document/document.ts';
import type { DocumentText } from '../src/document/document.ts';
import { readModel } from '../src/project/model.ts';
import { openInMemory } from '../src/project/project.ts';
import type { Project } from '../src/project/project.ts';
import { saveProject } from '../src/project/save.ts';
import { heldProject } from './held-fixture.ts';

/** Runs an edit on document A in memory, saves the project, and gives its compile after. */
export async function run(
  { dir, files }: FixtureFiles,
  edit: (
    project: Awaited<ReturnType<typeof openInMemory>>,
    document: DocumentText,
  ) => void | Promise<void>,
): Promise<string> {
  const project = await openInMemory(dir, files);
  const document = await projectDocuments(dir, files).promises.text('A');
  await edit(project, document);
  await saveProject(project, { documents: new Map([['A', { content: document }]]) });
  return await compileModel(await readModel(await openInMemory(dir, files)), {
    onLeftAsWritten: () => {},
  });
}

/** The real styles Scrivener writes, under the IDs fixture documents use. */
const REAL_STYLES = (await heldProject(path.join(import.meta.dirname, 'fixtures', 'blank.scriv')))
  .styles;

function withRealStyles(project: Project): void {
  for (const style of project.styles) {
    const real = REAL_STYLES.find(({ name }) => name === style.name);
    if (real) {
      style.format = real.format;
    }
  }
}

/** `run`, with the project's styles given the real formats Scrivener writes first. */
export async function styledRun(
  fixture: FixtureFiles,
  edit: Parameters<typeof run>[1],
): Promise<string> {
  return await run(fixture, async (project, document) => {
    withRealStyles(project);
    await edit(project, document);
  });
}

/** A one-document project in real styles. `names` are the styles its markers number. */
export async function styled(
  text: string,
  names: string[],
  edit: Parameters<typeof run>[1],
): Promise<string> {
  const ids: Record<string, string> = {
    'Heading 1': STYLES.heading,
    'Code Span': STYLES.codeSpan,
    'Code Block': STYLES.codeBlock,
    'Block Quote': STYLES.blockQuote,
  };
  const item = { id: 'A', title: 'A', text };
  const items = [names.length > 0 ? { ...item, styles: names.map((name) => ids[name]!) } : item];
  return await styledRun(fixtureFiles({ items }), edit);
}

/** Gives a style a list marker, as a list style has. */
export function withMarker(project: Pick<Project, 'styles'>, name: string, marker: string): void {
  project.styles.find((style) => style.name === name)!.lists = [marker];
}

/** Runs an edit on a one-paragraph document, for states no compile would take. */
export async function unsaved(edit: Parameters<typeof run>[1]): Promise<void> {
  const { dir, files } = fixtureFiles({ items: [{ id: 'A', title: 'A', text: 'one' }] });
  const project = await openInMemory(dir, files);
  withRealStyles(project);
  await edit(project, await projectDocuments(dir, files).promises.text('A'));
}

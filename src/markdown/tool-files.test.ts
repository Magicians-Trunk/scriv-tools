/** Files as AI tools write them: a README, rules for agents, a skill, a plan, a hand-off and a how-to. */
import { describe, expect, it } from 'vite-plus/test';
import { again } from '../../test/ingest-again.ts';
import {
  blank,
  compiled,
  fromFolder,
  ingested,
  inOwnStyle,
  modelOf,
  ROOT,
} from '../../test/ingested-folder.ts';
import { markdownMeaning } from './markdown-meaning.ts';
import { TOOL_FILES } from '../../test/tool-files.ts';
import { classifyFolder } from './classify-folder.ts';
import { styleRoles } from './style-mapping.ts';
import { unmatchedConstructs } from './unmatched-constructs.ts';

/** The raw blocks of a folder, each with its file and why. */
async function rawOf(project: Awaited<ReturnType<typeof fromFolder>>) {
  const model = await modelOf(project, 'GitHub');
  const classification = await classifyFolder(model, ROOT, styleRoles(model.project));
  const unmatched = await unmatchedConstructs(model.project.files.promises, ROOT, classification);
  return unmatched.map(({ file, why }) => ({ file, why }));
}

/** The one block with no form in a project: the line of dashes in the hand-off. */
const LINE = [{ file: 'hand-off.md', why: 'rule' }];

const meanings = (files: Record<string, string>) =>
  Object.fromEntries(
    Object.entries(files).map(([name, text]) => [name, markdownMeaning(text)] as const),
  );

describe('files as AI tools write them', () => {
  it.each([
    ['a project in the style of the files', inOwnStyle],
    ['a project from a folder', fromFolder],
    ['a blank project', blank],
  ])('come in with no raw list and keep their meaning, in %s', async (_, make) => {
    const project = await make(TOOL_FILES);
    const raw = await rawOf(project);
    expect(raw.filter(({ file }) => file !== 'hand-off.md')).toEqual([]);
    expect(raw).toEqual(expect.arrayContaining(LINE));
    await ingested(project);
    const back = (await compiled(project)) as Record<string, string>;
    expect(meanings(back)).toEqual(meanings(TOOL_FILES));
  });

  it('have a second ingest that changes nothing', async () => {
    const project = await inOwnStyle(TOOL_FILES);
    expect(await rawOf(project)).toEqual(LINE);
    await ingested(project);
    expect(await again(project)).toMatchObject({ leftOut: [], changedItems: 0 });
  });
});

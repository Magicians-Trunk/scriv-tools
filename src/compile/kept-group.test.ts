import { describe, expect, it } from 'vite-plus/test';
import path from 'node:path';
import { fixtureFiles } from '../../test/fixture.ts';
import { openInMemory } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import { readTextAsync } from '../project/files.ts';
import type { CompileGroup } from './compile-group.ts';
import { DRAFT_GROUP } from './compile-group.ts';
import { readKeptGroup, setKeptGroup } from './kept-group.ts';

async function opened() {
  const { dir, files } = fixtureFiles({ items: [{ id: 'A', title: 'A', text: 'words' }] });
  const project = await openInMemory(dir, files);
  const settings = async () => {
    await saveProject(project);
    return await readTextAsync(files.promises, path.join(dir, 'Settings', 'compile.xml'));
  };
  return { project, settings };
}

describe('the compile group that a project keeps', () => {
  // Only the folder has a sample from Scrivener, `groups/16-group-kept` of the sitting.
  it.each<[string, CompileGroup, string]>([
    [
      'a folder',
      { kind: 'container', id: 'A' },
      '<CompileGroup Type="BinderItem">A</CompileGroup>',
    ],
    [
      'a collection',
      { kind: 'collection', id: 'C' },
      '<CompileGroup Type="Collection">C</CompileGroup>',
    ],
    ['the selection', { kind: 'selection', ids: [] }, '<CompileGroup Type="Selection"/>'],
  ])('is %s, and is in the file that Scrivener reads', async (_name, group, xml) => {
    const { project, settings } = await opened();
    const before = await settings();
    expect(readKeptGroup(project)).toBeUndefined();
    await setKeptGroup(project, group);
    expect(await settings()).toContain(xml);
    expect(readKeptGroup(project)).toEqual(group);
    await setKeptGroup(project, undefined);
    expect(await settings()).toBe(before);
  });

  it('is none for the Draft folder, and takes no items of the selection', async () => {
    const { project } = await opened();
    await setKeptGroup(project, { kind: 'selection', ids: ['A'] });
    expect(readKeptGroup(project)).toEqual({ kind: 'selection', ids: [] });
    await setKeptGroup(project, DRAFT_GROUP);
    expect(readKeptGroup(project)).toBeUndefined();
  });

  it('starts the contents of settings that have none', async () => {
    const { project } = await opened();
    delete project.compileSettings!.projectSettings.content;
    await setKeptGroup(project, undefined);
    expect(project.compileSettings!.projectSettings.content).toBeUndefined();
    await setKeptGroup(project, { kind: 'container', id: 'A' });
    expect(readKeptGroup(project)).toEqual({ kind: 'container', id: 'A' });
  });
});

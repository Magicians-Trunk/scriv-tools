import { describe, expect, it } from 'vite-plus/test';
import { fixtureProject } from '../../test/fixture.ts';
import { compileModel } from './compile.ts';
import { readModel } from '../project/model.ts';
import { takeSnapshot } from '../project/snapshots.ts';

/** A project with one document called A. */
const projectOf = (text: string) => fixtureProject({ items: [{ id: 'A', title: 'A', text }] });

describe('the values of a document', () => {
  it('count one more revision than its snapshots', async () => {
    const project = await projectOf('revision <$revision>');
    expect(await compileModel(await readModel(project))).toContain('revision 1');
    await takeSnapshot(project.dir, 'A', 'First', new Date(0), project.files.promises);
    expect(await compileModel(await readModel(project))).toContain('revision 2');
  });

  it('are 0 for a target that the document does not have', async () => {
    const project = await projectOf('a <$docTarget> b');
    expect(await compileModel(await readModel(project))).toContain('a 0 b');
  });
});

describe('the targets of a project', () => {
  it('are the counts to reach, of the draft and of a session', async () => {
    const project = await projectOf('<$draftTarget> and <$sessionTarget>');
    project.targets.draft.count = 50_000;
    project.targets.session.count = 750;
    expect(await compileModel(await readModel(project))).toContain('50,000 and 750');
  });
});

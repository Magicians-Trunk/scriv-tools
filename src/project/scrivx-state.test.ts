import { describe, expect, it } from 'vite-plus/test';
import { heldFixture } from '../../test/held-fixture.ts';
import { flatten, openInMemory } from './project.ts';
import type { Project } from './project.ts';
import { scrivxState } from './scrivx-state.ts';
import { writeScrivx } from './scrivx.ts';

/** The state of a project's file after a change of its model. */
async function stateAfter(change: (project: Project) => void) {
  const { dir, held } = heldFixture('basic.scriv');
  const project = await openInMemory(dir, held());
  change(project);
  return scrivxState(writeScrivx(project));
}

describe('scrivxState', () => {
  it('stays as it was after a save that changed only its stamps, or the view of a container', async () => {
    const was = await stateAfter(() => {});
    const now = await stateAfter((project) => {
      project.modified = '2027-01-02 10:00:00 +0000';
      project.modId = 'ANOTHER';
      for (const item of flatten(project.binder)) {
        item.groupMode = 'Scrivenings';
      }
    });
    expect(now).toBe(was);
  });

  it.each<[string, (project: Project) => void]>([
    ['a title', ({ binder }) => void (binder[0]!.title = 'Another')],
    ['the order of the binder', ({ binder }) => void binder.push(binder.shift()!)],
    ['an item’s own stamp', ({ binder }) => void (binder[0]!.modified = '2027-01-02')],
  ])('changes with %s', async (_, change) => {
    expect(await stateAfter(change)).not.toBe(await stateAfter(() => {}));
  });

  it.each(['', '<Other/>', '<<<<<<< ours\n<ScrivenerProject><Binder>'])(
    'is none for %j',
    (text) => {
      expect(scrivxState(text)).toBeUndefined();
    },
  );
});

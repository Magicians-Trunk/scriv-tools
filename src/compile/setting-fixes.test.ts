import { expect, it } from 'vite-plus/test';
import { withTargetFile } from '../../test/compile-project.ts';
import { FILED } from '../../test/committed-files.ts';
import { fixtureProject } from '../../test/fixture.ts';
import { indexBinder } from '../project/project.ts';
import { setSetting } from './setting-fixes.ts';
import type { FixedSetting } from './fixed-setting.ts';

it('sets the TargetFile of the items that the project holds, and passes over one that it does not', async () => {
  const project = await fixtureProject({ items: FILED, scrivx: withTargetFile });
  const change: FixedSetting = { of: 'target-file', items: ['A', 'GONE'], value: 'c.md' };
  expect(await setSetting(project, '', change)).toBe(true);
  expect(indexBinder(project.binder).byId.get('A')?.metadata?.custom['targetfile']).toBe('c.md');
});

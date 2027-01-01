import { describe, expect, it } from 'vite-plus/test';
import { fixtureProject } from '../../test/fixture.ts';
import { withTargetFile } from '../../test/compile-project.ts';
import { heldNames } from '../markdown/ignored-files.ts';
import { heldPaths } from '../markdown/moved-in.ts';
import { readModel } from '../project/model.ts';
import { targetFileField } from './target-file.ts';

describe('an ingest into a project whose filter goes by the current selection', () => {
  it('stops before it compares the files with the compile', async () => {
    const model = await readModel(
      await fixtureProject({
        items: [{ id: 'A', title: 'Alpha', text: 'First', custom: { targetfile: 'a.md' } }],
        scrivx: withTargetFile,
        compile: ({ projectSettings }) => {
          projectSettings.content!.filter = {
            state: 'On',
            exclude: false,
            type: 'CurrentSelection',
          };
        },
      }),
    );
    const field = targetFileField(model.project)!;
    const why = 'The project keeps only the last selection';
    await expect(heldPaths(model, field)).rejects.toThrow(why);
    await expect(heldNames({ model }, field)).rejects.toThrow(why);
  });
});

import { describe, expect, it } from 'vite-plus/test';
import { addItem } from '../binder/binder-place.ts';
import { memoryFiles } from './memory-files.ts';
import { createProject } from './new-project.ts';
import { readProjectFiles } from './project-files.ts';
import { showItem } from './shown-item.ts';
import { MACHINE } from '../../test/written-on.ts';

describe('showItem', () => {
  it('opens a project on an item, with the folders that hold anything open', async () => {
    const files = memoryFiles();
    const project = await createProject('/work', 'Shown', MACHINE, files);
    const [draft, research] = project.binder;
    const item = addItem(project, 'Text', 'Next', { parent: research! });
    await showItem(project, item.id);
    const { recents, uiState, uiPlist } = await readProjectFiles(project.dir, files);
    expect(recents).toEqual([item.id]);
    expect(uiState!.binder!.selection).toEqual([item.id]);
    expect(uiState!.binder!.expandedItems).toEqual([draft!.id, research!.id]);
    const view = uiState!.editors!.editor1!.view!;
    expect(view.content).toEqual([item.id]);
    expect(view.navigationHistory!.items.map((entry) => entry.items)).toEqual([[item.id]]);
    expect(uiPlist).toBeInstanceOf(Map);
  });

  it.each(['Settings/ui.plist', 'Settings/ui-common.xml'])(
    'stops on a project with no %s',
    async (file) => {
      const files = memoryFiles();
      const project = await createProject('/work', 'Bare', MACHINE, files);
      await files.writeAll([[`${project.dir}/${file}`, undefined]]);
      await expect(showItem(project, 'X')).rejects.toThrow('keeps no window state');
    },
  );
});

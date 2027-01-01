import { describe, expect, it } from 'vite-plus/test';
import { setShowsLabelColoursInBinder, showsLabelColoursInBinder } from './label-colours.ts';
import { memoryFiles } from './memory-files.ts';
import { createProject } from './new-project.ts';
import { NotUtf8Error } from './unsupported.ts';
import { MACHINE } from '../../test/written-on.ts';

const UI_STATE = 'Settings/ui-common.xml';
const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

describe('label colours in the binder', () => {
  it('are off in a new project, as Scrivener makes one', async () => {
    const project = await createProject('/work', 'Coloured', MACHINE, memoryFiles());
    expect(await showsLabelColoursInBinder(project)).toBe(false);
  });

  it('are kept in the project when turned on and off again, with the full-row choice as it was', async () => {
    const files = memoryFiles();
    const project = await createProject('/work', 'Coloured', MACHINE, files);
    expect(await setShowsLabelColoursInBinder(project, true)).toEqual([
      `${project.dir}/${UI_STATE}`,
    ]);
    expect(await showsLabelColoursInBinder(project)).toBe(true);
    expect(text(await files.promises.readFile(`${project.dir}/${UI_STATE}`))).toContain(
      '<Binder FullWidth="No">Yes</Binder>',
    );
    await setShowsLabelColoursInBinder(project, false);
    expect(await showsLabelColoursInBinder(project)).toBe(false);
  });

  it('write nothing when they are so already', async () => {
    const project = await createProject('/work', 'Coloured', MACHINE, memoryFiles());
    expect(await setShowsLabelColoursInBinder(project, false)).toEqual([]);
  });

  it("write nothing over window state that isn't UTF-8", async () => {
    const files = memoryFiles();
    const project = await createProject('/work', 'Coloured', MACHINE, files);
    const file = `${project.dir}/${UI_STATE}`;
    const kept = await files.promises.readFile(file);
    const firstLine = kept.indexOf(0x0a) + 1;
    // A comment with a Latin-1 byte, as a file saved in another encoding would.
    const comment = new TextEncoder()
      .encode('<!-- caf\u0000 -->\n')
      .map((byte) => (byte === 0 ? 0xe9 : byte));
    const held = new Uint8Array([
      ...kept.slice(0, firstLine),
      ...comment,
      ...kept.slice(firstLine),
    ]);
    await files.writeAll([[file, held]]);
    await expect(setShowsLabelColoursInBinder(project, true)).rejects.toThrow(NotUtf8Error);
    expect(await files.promises.readFile(file)).toEqual(held);
  });

  it('are not said by window state with no label settings, which cannot keep them', async () => {
    const files = memoryFiles();
    const project = await createProject('/work', 'Bare', MACHINE, files);
    await files.writeAll([
      [
        `${project.dir}/${UI_STATE}`,
        new TextEncoder().encode('<?xml version="1.0"?>\n<UIStates/>\n'),
      ],
    ]);
    expect(await showsLabelColoursInBinder(project)).toBeUndefined();
    await expect(setShowsLabelColoursInBinder(project, true)).rejects.toThrow(
      'keeps no window state',
    );
  });

  it('are not said by a project with no window state, which cannot keep them', async () => {
    const files = memoryFiles();
    const project = await createProject('/work', 'Bare', MACHINE, files);
    await files.writeAll([[`${project.dir}/${UI_STATE}`, undefined]]);
    expect(await showsLabelColoursInBinder(project)).toBeUndefined();
    await expect(setShowsLabelColoursInBinder(project, true)).rejects.toThrow(
      'keeps no window state',
    );
  });
});

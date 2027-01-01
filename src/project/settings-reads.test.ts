/**
 * The calls that read and change a project's settings and its records, over files held by their
 * paths alone: each reads only the files that it needs, and one that fails to read names its file.
 */
import * as path from 'pathe';
import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles } from '../../test/fixture.ts';
import { heldCall } from '../../test/held-call.ts';
import { heldCalls } from '../../test/held-calls.ts';
import { refusalOf, unreadVersion } from '../../test/unread-project.ts';
import { MACHINE } from '../../test/written-on.ts';
import { compileGroupOf } from '../cli/compile-group-arg.ts';
import { documentChecksums } from './document-checksums.ts';
import { textBytes } from './files.ts';
import { setShowsLabelColoursInBinder, showsLabelColoursInBinder } from './label-colours.ts';
import { memoryFiles } from './memory-files.ts';
import { createProject } from './new-project.ts';
import { readBinderBackup, writeBinderBackup } from './project-files.ts';
import { saveProject } from './save.ts';
import { writeScrivx } from './scrivx.ts';
import { readTemplate, writeTemplate } from './template.ts';
import { setTextCheck, textCheckOf } from './text-checking.ts';

const UI_STATE = 'Settings/ui-common.xml';
const BACKUP = 'Files/binder.backup';

/** A new project, which keeps window state, held by its paths alone once open. */
async function opened() {
  const files = memoryFiles();
  const project = await createProject('/work', 'New', MACHINE, files);
  await writeBinderBackup(
    path.join(project.dir, BACKUP),
    'New.scrivx',
    writeScrivx(project),
    files,
  );
  const version = await unreadVersion({ dir: project.dir, files });
  return { ...version, at: (file: string) => path.join(project.dir, file) };
}

describe("a project's window state", () => {
  it('is the one file that a setting reads, once', async () => {
    const { project, asked } = await opened();
    expect(await showsLabelColoursInBinder(project)).toBe(false);
    expect(await textCheckOf(project, 'spelling')).toBe(true);
    await setTextCheck(project, 'spelling', false);
    expect(await textCheckOf(project, 'spelling')).toBe(false);
    expect(asked).toEqual([UI_STATE]);
  });

  it('is the one file that the group of the selected items reads', async () => {
    const { project, asked } = await opened();
    const [first] = project.binder[0]!.children;
    expect(await compileGroupOf(project, 'selection', () => {})).toEqual({
      kind: 'selection',
      ids: [first!.id],
    });
    expect(asked).toEqual([UI_STATE]);
  });

  it('keeps each of two settings that change at once', async () => {
    const { project } = await opened();
    await Promise.all([
      setTextCheck(project, 'smartQuotes', false),
      setTextCheck(project, 'smartDashes', false),
      setShowsLabelColoursInBinder(project, true),
    ]);
    expect(await textCheckOf(project, 'smartQuotes')).toBe(false);
    expect(await textCheckOf(project, 'smartDashes')).toBe(false);
    expect(await showsLabelColoursInBinder(project)).toBe(true);
  });

  it('keeps a setting that changes while a save waits for a read, for the next save', async () => {
    const { project, files, at } = await opened();
    const fileSystem = await heldCalls([]);
    const { reached, letGo } = heldCall(files, 'readFile', project.file);
    const saving = saveProject({ ...project, fileSystem });
    await reached;
    const setting = setTextCheck(project, 'spelling', false);
    letGo();
    await Promise.all([saving, setting]);
    expect(await textCheckOf(project, 'spelling')).toBe(false);
    await saveProject({ ...project, fileSystem });
    expect(await fileSystem.readFile(at(UI_STATE), 'utf8')).toContain('<Spelling>No</Spelling>');
  });

  it('that fails to read stops each call, names its file, and changes nothing', async () => {
    const { project, files, locked } = await opened();
    locked.add(UI_STATE);
    const refusal = refusalOf(UI_STATE);
    await expect(showsLabelColoursInBinder(project)).rejects.toThrow(refusal);
    await expect(setShowsLabelColoursInBinder(project, true)).rejects.toThrow(refusal);
    await expect(textCheckOf(project, 'spelling')).rejects.toThrow(refusal);
    await expect(setTextCheck(project, 'spelling', false)).rejects.toThrow(refusal);
    expect(files.takeChanges().written.size).toBe(0);
  });
});

describe("a project's other files", () => {
  it('are read for the checksums where the checksums cover them', async () => {
    const fixture = fixtureFiles({ items: [{ id: 'A', title: 'A', text: 'one', synopsis: 's' }] });
    const { project, asked, locked } = await unreadVersion(fixture);
    locked.add('Files/Data/A/synopsis.txt');
    await expect(documentChecksums(project)).rejects.toThrow(
      refusalOf('Files/Data/A/synopsis.txt'),
    );
    locked.clear();
    expect([...(await documentChecksums(project)).keys()]).toEqual([
      'a/content.rtf',
      'a/synopsis.txt',
    ]);
    expect(asked).toEqual(['Files/Data/A/content.rtf', 'Files/Data/A/synopsis.txt']);
  });

  it('are not read for a backup of the binder, but for the backup', async () => {
    const { files, asked, at, project } = await opened();
    const { binder } = await readBinderBackup(at(BACKUP), files);
    expect(binder.map(({ id }) => id)).toEqual(project.binder.map(({ id }) => id));
    expect(asked).toEqual([BACKUP]);
  });

  it('go in a template, but for those of a project in use, which it does not read', async () => {
    const { project, files, asked } = await opened();
    await files.writeAll([[path.join(project.dir, 'Files', 'user.lock'), textBytes('me')]]);
    const info = {
      title: 'T',
      category: 'Blank',
      icon: { preset: 'Blank' },
      includeStyles: true,
    } as const;
    const disk = memoryFiles([['/out/keep.txt', textBytes('')]]);
    await writeTemplate(project, '/out/T.scrivtemplate', info, disk.promises);
    const template = await readTemplate('/out/T.scrivtemplate', disk.promises);
    expect([...template.files.keys()]).toContain(UI_STATE);
    expect([...template.files.keys()]).not.toContain('Files/user.lock');
    expect(asked).toContain(UI_STATE);
    expect(asked).not.toContain('Settings/recents.txt');
  });
});

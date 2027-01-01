/**
 * What a save reads, over files held by their paths alone: only the files that it compares, all of
 * them before it writes the first, with every edit made meanwhile in it or in the next one.
 */
import * as path from 'pathe';
import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles } from '../../test/fixture.ts';
import { heldCall } from '../../test/held-call.ts';
import { heldCalls, withOwn } from '../../test/held-calls.ts';
import { refusalOf, unreadVersion } from '../../test/unread-project.ts';
import { setItem } from '../binder/binder-edit.ts';
import { readDocumentText } from '../document/document.ts';
import { textBytes } from './files.ts';
import { findItem, flatten, indexBinder, openInMemory } from './project.ts';
import type { Project } from './project.ts';
import { saveProject, scrivenerLock, scrivenerMayHaveIt } from './save.ts';
import { checksumOf, readChecksums } from './search-index.ts';
import { isThere } from './file-reads.ts';

const INDEX = `<?xml version="1.0" encoding="UTF-8"?>
<SearchIndexes Version="1.0">
    <Documents>
        <Document ID="A">
            <Title>A</Title>
            <Text>one</Text>
        </Document>
    </Documents>
</SearchIndexes>`;

const STYLES = 'Files/styles.xml';
const CHECKSUMS = 'Files/Data/docs.checksum';
const SEARCH = 'Files/search.indexes';
const A_TEXT = 'Files/Data/A/content.rtf';
const B_TEXT = 'Files/Data/B/content.rtf';

/**
 * A project held by its paths alone, once open: A and B with text, and Scrivener's two records. A
 * save compares the project file, the styles and the compile settings too, which the open read
 * already.
 *
 * @param more - Other files of it, each by its path inside the project, with its text.
 */
async function opened(...more: [file: string, text: string][]) {
  const fixture = fixtureFiles({
    items: [
      { id: 'A', title: 'A', text: 'one' },
      { id: 'B', title: 'B', text: 'two' },
    ],
  });
  const { dir, files } = fixture;
  const put = (file: string, text: string) =>
    files.writeAll([[path.join(dir, file), textBytes(text)]]);
  await put(CHECKSUMS, 'a/content.rtf=stale\na/notes.rtf=gone\n');
  await put(SEARCH, INDEX);
  for (const [file, text] of more) {
    await put(file, text);
  }
  const { documents: _, ...version } = await unreadVersion(fixture);
  return { ...version, at: (file: string) => path.join(version.project.dir, file) };
}

const itemOf = (project: Project, id: string) => findItem(indexBinder(project.binder), id);

/** A change of A's text to these words. */
const typed = (text: string) => ({
  documents: new Map([['A', { content: readDocumentText(`{\\rtf1\\ansi ${text}}`) }]]),
});

/** Takes an item out of the binder, wherever it is. */
function takeOut(project: Project, id: string) {
  for (const { children } of flatten(project.binder)) {
    const at = children.findIndex((child) => child.id === id);
    children.splice(at, at < 0 ? 0 : 1);
  }
}

describe('a save reads', () => {
  it('the files of the one document that changed, the settings and the records, and no other', async () => {
    const { project, asked } = await opened();
    const { written } = await saveProject(project, typed('more'));
    expect(asked.toSorted()).toEqual([A_TEXT, CHECKSUMS, SEARCH].toSorted());
    expect(written.at(-1)).toBe(project.file);
  });

  it('neither record for a change that no record tells of', async () => {
    const { project, asked } = await opened();
    project.binder[0]!.children.reverse();
    expect((await saveProject(project)).written).toEqual([project.file]);
    expect(asked).toEqual([]);
  });

  it('the search index alone of the records for a new title', async () => {
    const { project, asked, at } = await opened();
    setItem(project, itemOf(project, 'A'), { title: 'Renamed' });
    expect((await saveProject(project)).written).toContain(at(SEARCH));
    expect(asked).toEqual([SEARCH]);
  });

  it('for a repair, the files that the checksums have a line for', async () => {
    const { project, files, asked, at } = await opened();
    await saveProject(project, { repairChecksums: true });
    expect(asked.toSorted()).toEqual([CHECKSUMS, A_TEXT].toSorted());
    const sums = readChecksums(
      new TextDecoder().decode(await files.promises.readFile(at(CHECKSUMS))),
    );
    expect([...sums]).toEqual([
      ['a/content.rtf', checksumOf(await files.promises.readFile(at(A_TEXT)))],
    ]);
  });

  it('no document of an item that it takes out, and removes only the files that are there', async () => {
    const { project, asked, at } = await opened();
    takeOut(project, 'B');
    expect((await saveProject(project)).removed).toEqual([at(B_TEXT)]);
    expect(asked.toSorted()).toEqual([CHECKSUMS, SEARCH].toSorted());
  });

  it('nothing to see whether Scrivener has the project open', async () => {
    const { project, files, asked } = await opened();
    expect(await scrivenerMayHaveIt(project)).toBe(false);
    await files.writeAll([[scrivenerLock(project.dir), textBytes('')]]);
    expect(await scrivenerMayHaveIt(project)).toBe(true);
    expect(asked).toEqual([]);
  });
});

/** Each file of a project with its bytes, for the file system that the project came from. */
async function everyFile({ files }: Awaited<ReturnType<typeof opened>>['project']) {
  const paths = [...files.stamps().keys()];
  return Promise.all(
    paths.map(async (file) => [file, await files.promises.readFile(file)] as const),
  );
}

/** The RTF of a linked image. */
const linked = (file: string) => String.raw`\{$SCRImageLink[w:1;h:1]=${file}\}`;

describe('a linked image, in the search index that a save writes', () => {
  it('is named only where its file is not there, with no read of one that is', async () => {
    const { project, files, asked } = await opened();
    const image = path.join(path.dirname(project.dir), 'here.png');
    await files.writeAll([[image, textBytes('x')]]);
    const { records } = await saveProject(
      project,
      typed(`${linked('here.png')} and ${linked('gone.png')}`),
    );
    expect(records.index.get('A')?.text).toBe('# and MISSING_IMAGE:gone.png');
    expect(asked).not.toContain('../here.png');
  });

  it('is there where the file system that the project came from has it', async () => {
    const { project } = await opened();
    const beside = path.join(path.dirname(project.dir), 'here.png');
    const inside = path.join(project.dir, 'gone.png');
    const fileSystem = await heldCalls([
      ...(await everyFile(project)),
      [beside, textBytes('x')],
      [inside, textBytes('x')],
    ]);
    const { records } = await saveProject(
      { ...project, fileSystem },
      typed(`${linked('here.png')} and ${linked(inside)}`),
    );
    // A file inside the project is there only where the project's files hold it.
    expect(records.index.get('A')?.text).toBe(`# and MISSING_IMAGE:${inside}`);
  });

  it('is there where the image source of the save has it, by its real place', async () => {
    const { project } = await opened();
    const looked: string[] = [];
    const stat = async (file: string) => {
      looked.push(file);
      if (file.endsWith('gone.png')) {
        throw Object.assign(new Error('none'), { code: 'ENOENT' });
      }
      return { isDirectory: () => false };
    };
    const reads = { stat, readFile: async () => textBytes('') };
    const { records } = await saveProject(project, {
      ...typed(`${linked('here.png')} and ${linked('gone.png')}`),
      imageSource: { folder: '/real', reads },
    });
    expect(records.index.get('A')?.text).toBe('# and MISSING_IMAGE:gone.png');
    expect(looked).toEqual(['/real/here.png', '/real/gone.png']);
  });

  it('is there where the look for it fails', async () => {
    const { project } = await opened();
    const held = await heldCalls(await everyFile(project));
    const locked = Object.assign(new Error('locked'), { code: 'EACCES' });
    const fileSystem = withOwn(held, {
      stat: (file) => (file.endsWith('here.png') ? Promise.reject(locked) : held.stat(file)),
    });
    const { records } = await saveProject({ ...project, fileSystem }, typed(linked('here.png')));
    expect(records.index.get('A')?.text).toBe('#');
  });
});

describe('a save whose read fails', () => {
  it.each([A_TEXT, CHECKSUMS, SEARCH])(
    'of %s names the file, and leaves the project and its files as they were',
    async (file) => {
      const { project, files, locked, at } = await opened();
      const fileSystem = await heldCalls(new Map([[at('earlier.txt'), textBytes('was')]]));
      await files.writeAll([[at('earlier.txt'), textBytes('now')]]);
      const before = { stamps: new Map(files.stamps()), modified: project.modified };
      locked.add(file);
      const saving = saveProject({ ...project, fileSystem }, typed('more'));
      await expect(saving).rejects.toThrow(refusalOf(file));
      expect(await fileSystem.readFile(at('earlier.txt'), 'utf8')).toBe('was');
      expect({ stamps: new Map(files.stamps()), modified: project.modified }).toEqual(before);
      expect([...files.takeChanges().written.keys()]).toEqual([at('earlier.txt')]);
    },
  );

  it('of a snapshot writes nothing, and keeps what an earlier call wrote for the next save', async () => {
    const snapshots = 'Snapshots/A.snapshots/index.xml';
    const { project, files, locked, at } = await opened([snapshots, '<Snapshots/>']);
    const fileSystem = await heldCalls([]);
    await files.writeAll([[at('earlier.txt'), textBytes('now')]]);
    takeOut(project, 'A');
    locked.add(snapshots);
    const { modified } = project;
    await expect(saveProject({ ...project, fileSystem })).rejects.toThrow(refusalOf(snapshots));
    await expect(fileSystem.stat(at('earlier.txt'))).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await isThere(files.promises, at(A_TEXT))).toBe(true);
    expect(project.modified).toBe(modified);
    expect([...files.takeChanges().written.keys()]).toEqual([at('earlier.txt')]);
  });

  it('saves the same change once the read works', async () => {
    const { project, locked, at } = await opened();
    locked.add(A_TEXT);
    await expect(saveProject(project, typed('more'))).rejects.toThrow(refusalOf(A_TEXT));
    locked.clear();
    expect((await saveProject(project, typed('more'))).written).toContain(at(A_TEXT));
  });

  it('stops on a project file that is gone', async () => {
    const { project, files } = await opened();
    await files.writeAll([[project.file, undefined]]);
    await expect(saveProject(project)).rejects.toThrow(`No such file: ${project.file}`);
  });
});

describe('an edit made while a save waits for a read', () => {
  it('is in that save, with the records that it needs', async () => {
    const { project, files, at } = await opened();
    const { reached, letGo } = heldCall(files, 'readFile', at(STYLES));
    const saving = saveProject(project);
    await reached;
    setItem(project, itemOf(project, 'A'), { title: 'Edited' });
    letGo();
    expect((await saving).records.index.get('A')?.title).toBe('Edited');
    const saved = await openInMemory(project.dir, files);
    expect(itemOf(saved, 'A').title).toBe('Edited');
  });

  it('keeps a file that it writes after the save read it, and the save writes over it as it is then', async () => {
    // Both projects are in one folder, so this save ends before the held one takes its turn.
    const wanted = await textOfSave();
    const { project, files, at } = await opened();
    const { reached, letGo } = heldCall(files, 'readFile', at(A_TEXT));
    const saving = saveProject(project, typed('more'));
    await reached;
    // The edit puts there what the save is to write, so the save has nothing to change in it.
    await files.writeAll([[at(A_TEXT), wanted]]);
    letGo();
    expect((await saving).written).not.toContain(at(A_TEXT));
    expect(await files.promises.readFile(at(A_TEXT))).toEqual(wanted);
  });

  it('compares the styles with the file as it is then, in that save and the next', async () => {
    const { project, files, at } = await opened();
    const { reached, letGo } = heldCall(files, 'readFile', at(STYLES));
    const saving = saveProject(project);
    await reached;
    await files.writeAll([[at(STYLES), textBytes('<?xml version="1.0"?>\n<Styles/>\n')]]);
    letGo();
    expect((await saving).written).toContain(at(STYLES));
    expect((await saveProject(project)).written).toEqual([]);
    expect((await openInMemory(project.dir, files)).styles).toEqual(project.styles);
  });
});

/** What a save of {@link typed} writes as A's text. */
async function textOfSave() {
  const { project, files, at } = await opened();
  await saveProject(project, typed('more'));
  return await files.promises.readFile(at(A_TEXT));
}

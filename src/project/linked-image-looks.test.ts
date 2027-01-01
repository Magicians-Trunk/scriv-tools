/** The looks for linked images that a save, a search and a replace make, as a share stops answering. */
import type { FileCalls } from '@magicians/filesystem/file-calls';
import * as path from 'pathe';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { fixtureFiles } from '../../test/fixture.ts';
import { projectDocuments, readDocumentText } from '../document/document.ts';
import type { ImageSource } from '../document/image-source.ts';
import { textBytes } from './files.ts';
import { snapshotsFolder } from './item-folders.ts';
import { LinkedImageLooks } from './linked-image-there.ts';
import type { LooksOutside } from './linked-image-there.ts';
import { openInMemory } from './project.ts';
import type { Project } from './project.ts';
import { makeReplace, planReplace } from './project-replace.ts';
import type { ProjectReplace } from './project-replace.ts';
import { searchProject } from './project-search.ts';
import { saveProject } from './save.ts';
import { plainSearch } from './search-settings.ts';
import { addSnapshot } from './snapshots.ts';

/** The most time that the looks of one call take together. */
const LIMIT = 1000;

const TAKEN = '2026-11-12 09:30:00 -0500';

const INDEX = '<SearchIndexes Version="1.0"><Documents></Documents></SearchIndexes>';

const SNAPSHOT_INDEX = `<?xml version="1.0" encoding="UTF-8"?>
<SnapshotIndexes Version="1.0" BinderUUID="A">
    <Snapshot Date="${TAKEN}">
        <Title>Old</Title>
        <Text>word </Text>
    </Snapshot>
</SnapshotIndexes>`;

/** The RTF of linked images, one after another. */
const links = (...files: string[]) =>
  files.map((file) => String.raw`\{$SCRImageLink[w:1;h:1]=${file}\}`).join('');

/** A project in memory, whose items hold these texts. */
async function opened(...texts: string[]) {
  const items = texts.map((text, at) => ({ id: 'ABC'[at]!, title: `Item ${at}`, text }));
  const { dir, files } = fixtureFiles({ items });
  await files.writeAll([[path.join(dir, 'Files/search.indexes'), textBytes(INDEX)]]);
  return await openInMemory(dir, files);
}

const documentsOf = ({ dir, files }: Project) => projectDocuments(dir, files).promises;

const missing = () => Promise.reject(Object.assign(new Error('none'), { code: 'ENOENT' }));

/**
 * Images outside the project: one whose name starts with `hung` gets no answer until `answer`, which
 * then says that it is not there. One whose name starts with `gone` is not there, and each other is.
 */
function outside() {
  const looked: string[] = [];
  const hung: (() => void)[] = [];
  const imageSource: ImageSource = {
    folder: '/real',
    reads: {
      async stat(file) {
        const name = path.basename(file);
        looked.push(name);
        if (name.startsWith('hung')) {
          await new Promise<void>((free) => void hung.push(free));
        }
        return name.startsWith('here') ? { isDirectory: () => false } : await missing();
      },
      readFile: missing,
    },
  };
  return { imageSource, looked, answer: () => hung.forEach((free) => free()) };
}

const typed = (text: string) => ({
  documents: new Map([['A', { content: readDocumentText(`{\\rtf1\\ansi ${text}}`) }]]),
});

/** What a call gives once the looks' time is over. */
async function afterLimit<T>(call: Promise<T>): Promise<T> {
  await vi.advanceTimersByTimeAsync(LIMIT);
  return await call;
}

const words = (search: string) => ({ ...plainSearch(search), operator: 'Exact' as const });

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('a save whose linked images are on a share that stops answering', () => {
  it('ends, counts each image with no answer as there, and names one that is not', async () => {
    const project = await opened('one');
    const { imageSource, answer } = outside();
    const text = links('hung-1.png', 'gone.png', 'hung-2.png');
    const { records } = await afterLimit(saveProject(project, { ...typed(text), imageSource }));
    expect(records.index.get('A')?.text).toBe('#MISSING_IMAGE:gone.png#');
    const index = path.join(project.dir, 'Files/search.indexes');
    const written = (await project.files.promises.readFile(index)).slice();
    answer();
    await vi.runAllTimersAsync();
    expect(await project.files.promises.readFile(index)).toEqual(written);
  });

  it('starts no more looks than two that do not end', async () => {
    const project = await opened('one');
    const { imageSource, looked, answer } = outside();
    const text = links('hung-1.png', 'hung-2.png', 'hung-3.png', 'gone.png');
    const { records } = await afterLimit(saveProject(project, { ...typed(text), imageSource }));
    expect(records.index.get('A')?.text).toBe('####');
    answer();
    await vi.runAllTimersAsync();
    expect(looked).toEqual(['hung-1.png', 'hung-2.png']);
  });

  it('holds up no later save past the same limit', async () => {
    const project = await opened('one');
    const { imageSource } = outside();
    const first = saveProject(project, { ...typed(links('hung-1.png')), imageSource });
    const second = saveProject(project, typed('more'));
    const { records } = await afterLimit(Promise.all([first, second]).then(([, last]) => last));
    expect(records.index.get('A')?.text).toBe('more');
  });
});

/** A project that came from a file system whose own looks fail the test. */
async function onDisk() {
  const project = await opened('one');
  const fileSystem: FileCalls = project.files.copy().promises;
  const stat = vi.spyOn(fileSystem, 'stat');
  return { project: { ...project, fileSystem }, stat };
}

/** A look that answers only as it is told to stop: the second file is not there. */
const heldLook: LooksOutside = (_, stop) =>
  new Promise((resolve) => stop.addEventListener('abort', () => resolve([true, false])));

describe('a save with a look of its own for the images outside the project', () => {
  it('asks it once, for those images alone', async () => {
    const { project, stat } = await onDisk();
    const looksOutside = vi.fn<LooksOutside>(async () => [false, true]);
    const inside = path.join(project.dir, 'gone.png');
    const text = links('/far/gone.png', inside, '/far/here.png');
    const { records } = await saveProject(project, { ...typed(text), looksOutside });
    expect(records.index.get('A')?.text).toBe(
      `MISSING_IMAGE:/far/gone.pngMISSING_IMAGE:${inside}#`,
    );
    expect(looksOutside.mock.calls.map(([files]) => files)).toEqual([
      ['/far/gone.png', '/far/here.png'],
    ]);
    expect(stat.mock.calls.filter(([file]) => file.startsWith('/far'))).toEqual([]);
  });

  it('does not ask it where each image is in the project', async () => {
    const { project } = await onDisk();
    const looksOutside = vi.fn<LooksOutside>();
    const image = path.join(project.dir, 'Files/here.png');
    await project.files.writeAll([[image, textBytes('PNG')]]);
    await saveProject(project, { ...typed(links(image)), looksOutside });
    expect(looksOutside).not.toHaveBeenCalled();
  });

  it('does not ask it for a project in memory', async () => {
    const looksOutside = vi.fn<LooksOutside>();
    await saveProject(await opened('one'), { ...typed(links('/far/a.png')), looksOutside });
    expect(looksOutside).not.toHaveBeenCalled();
  });

  it('tells it to stop as the time is over', async () => {
    const { project } = await onDisk();
    const text = links('/far/hung.png', '/far/gone.png');
    const { records } = await afterLimit(
      saveProject(project, { ...typed(text), looksOutside: heldLook }),
    );
    expect(records.index.get('A')?.text).toBe('#MISSING_IMAGE:/far/gone.png');
  });

  it('asks it no second time, and counts an image that comes later as there', async () => {
    const { project } = await onDisk();
    const looksOutside = vi.fn<LooksOutside>(async (files) => files.map(() => false));
    const looks = new LinkedImageLooks({ project, looksOutside });
    expect(await looks.areThere(['/far/a.png'])).toEqual([false]);
    expect(await looks.areThere(['/far/b.png'])).toEqual([true]);
    expect(looksOutside).toHaveBeenCalledOnce();
  });
});

describe('a search of a text that links to images', () => {
  it('looks for each image once, where the image source has it', async () => {
    const project = await opened(
      `a ${links('here.png', 'gone.png')}`,
      `b ${links('gone.png', 'here.png')}`,
    );
    const { imageSource, looked } = outside();
    const find = (search: string) =>
      searchProject(project, documentsOf(project), words(search), { imageSource });
    expect((await find('MISSING_IMAGE')).map(({ texts }) => texts[1]!.text)).toEqual([
      'a #MISSING_IMAGE:gone.png',
      'b MISSING_IMAGE:gone.png#',
    ]);
    expect(looked).toEqual(['here.png', 'gone.png']);
    expect(await find('here.png')).toEqual([]);
  });

  it('ends where the looks do not, and looks no more after the limit', async () => {
    const project = await opened(
      `a ${links('hung-1.png')}`,
      `b ${links('hung-2.png')}`,
      `c ${links('gone.png')}`,
    );
    const { imageSource, looked } = outside();
    const searching = searchProject(project, documentsOf(project), words('Item'), { imageSource });
    expect(await afterLimit(searching)).toHaveLength(3);
    expect(looked).toEqual(['hung-1.png']);
  });
});

describe('a replace in a snapshot that links to images', () => {
  it('writes the text of the snapshot with no missing image that the image source has', async () => {
    const project = await opened('now');
    const { promises: reads } = project.files;
    const rtf = `{\\rtf1\\ansi word ${links('here.png', 'gone.png')}}`;
    await addSnapshot(project.dir, 'A', { title: 'Old', date: TAKEN }, rtf, reads);
    const index = path.join(snapshotsFolder(project.dir, 'A'), 'snapshot.indexes');
    await project.files.writeAll([[index, textBytes(SNAPSHOT_INDEX)]]);
    const { imageSource } = outside();
    const asked: ProjectReplace = { settings: words('word'), with: 'term', affect: ['Snapshots'] };
    const plan = await planReplace(project, documentsOf(project), asked, { imageSource });
    const done = await makeReplace(project, documentsOf(project), plan, { imageSource });
    await saveProject(project, { documents: done.changes, imageSource });
    const written = new TextDecoder().decode(await reads.readFile(index));
    expect(written).toContain('<Text>term #MISSING_IMAGE:gone.png</Text>');
  });
});

/** The file of a new picture outside a project, as the files in memory let an edit read it. */
import { memoryFileSystem } from '@magicians/filesystem/memory';
import { describe, expect, it } from 'vite-plus/test';
import { pngFile } from '../../test/png-file.ts';
import { memoryFiles } from '../project/memory-files.ts';
import type { OutsideFiles } from '../project/unread-files.ts';
import { EditError } from './edit-pieces.ts';
import { fileSize } from './picture-file.ts';

const SHOT = '/elsewhere/shot.png';

type Reads = OutsideFiles['reads'];

/** A disk with a picture in a folder. */
async function disk() {
  const { promises } = memoryFileSystem();
  await promises.mkdir('/elsewhere');
  await promises.writeFile(SHOT, pngFile(4, 6));
  return promises;
}

/** A read that a test does not expect. */
const noRead = (file: string) => Promise.reject(new Error(`Nothing is to read ${file}.`));

/** Files in memory that hold nothing, from a place where these reads find the files outside. */
function filesFrom(reads?: Reads) {
  const taken = new Set<string>();
  const files = memoryFiles([], [], { read: noRead, ...(reads && { outside: { reads, taken } }) });
  return { files, taken };
}

/** The reads of a disk whose look at a file, or whose read of it, stops with this code. */
async function failing(call: 'stat' | 'readFile', code: string): Promise<Reads> {
  const held = await disk();
  const failed = () => Promise.reject(Object.assign(new Error(code), { code }));
  return {
    stat: call === 'stat' ? failed : (file) => held.stat(file),
    readFile: call === 'readFile' ? failed : held.readFile.bind(held),
  };
}

/** The reads of a disk whose look at the picture gives this. */
async function looking(as: { size?: number; isFile?: () => boolean }): Promise<Reads> {
  const held = await disk();
  return { stat: async (file) => Object.assign(await held.stat(file), as), readFile: noRead };
}

describe('fileSize', () => {
  it('reads a file that the project does not hold from its own disk, and notes it', async () => {
    const { files, taken } = filesFrom(await disk());
    expect(await fileSize(files, SHOT)).toEqual({ width: 4, height: 6 });
    expect([...taken]).toEqual([SHOT]);
  });

  it('refuses a file where the project gives no place to look', async () => {
    const stopped = new EditError(`There is no file at ${SHOT}.`);
    await expect(fileSize(filesFrom().files, SHOT)).rejects.toThrow(stopped);
    await expect(fileSize(memoryFiles(), SHOT)).rejects.toThrow(stopped);
  });

  it.each(['ENOENT', 'EISDIR', 'ENOTDIR', 'ERR_INVALID_ARG_VALUE'])(
    'refuses a path that gives %s, and notes no file',
    async (code) => {
      for (const call of ['stat', 'readFile'] as const) {
        const { files, taken } = filesFrom(await failing(call, code));
        await expect(fileSize(files, SHOT)).rejects.toThrow(`There is no file at ${SHOT}.`);
        expect(taken.size).toBe(0);
      }
    },
  );

  it.each(['stat', 'readFile'] as const)(
    'stops with what stopped the %s of a file that is there',
    async (call) => {
      const { files } = filesFrom(await failing(call, 'EACCES'));
      const stopped = await fileSize(files, SHOT).catch((failed: unknown) => failed);
      expect(stopped).not.toBeInstanceOf(EditError);
      expect(stopped).toMatchObject({ code: 'EACCES' });
    },
  );

  it('says that a link leads back to itself', async () => {
    const held = await disk();
    await held.symlink('/elsewhere/b.png', '/elsewhere/a.png');
    await held.symlink('/elsewhere/a.png', '/elsewhere/b.png');
    await expect(fileSize(filesFrom(held).files, '/elsewhere/a.png')).rejects.toThrow(
      new EditError(
        '/elsewhere/a.png is a link that leads back to itself, so it leads to no file.',
      ),
    );
  });

  it('reads no file without the ending of a picture', async () => {
    await expect(fileSize(filesFrom(await looking({})).files, '/dev/zero')).rejects.toThrow(
      new EditError('/dev/zero does not have the ending of a picture file, such as .png.'),
    );
  });

  it('reads no device or pipe', async () => {
    const { files } = filesFrom(await looking({ isFile: () => false }));
    await expect(fileSize(files, SHOT)).rejects.toThrow(
      new EditError(`${SHOT} is a device or a pipe, not a picture file.`),
    );
  });

  it('reads no file past the largest size', async () => {
    const { files } = filesFrom(await looking({ size: 100_000_001 }));
    await expect(fileSize(files, SHOT)).rejects.toThrow(
      new EditError(`${SHOT} is larger than 100 MB, the most that a new picture can have.`),
    );
  });
});

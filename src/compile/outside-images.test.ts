import * as path from 'node:path';
import { memoryFileSystem } from '@magicians/filesystem/memory';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { fixtureFiles } from '../../test/fixture.ts';
import { isThere } from '../project/file-reads.ts';
import { textBytes } from '../project/files.ts';
import { readModel } from '../project/model.ts';
import { openProject } from '../project/open-project.ts';
import type { CompileWarning } from './compile-contents.ts';
import { compileWithImages } from './compile.ts';
import { ANSWER_LIMIT, NoAnswerError } from './disk-answers.ts';
import type { AsksDisks } from './disk-answers.ts';
import { takeInImageFiles, takeInImages } from './outside-images.ts';

/** The made-up folder in memory that the project and the images beside it are in. */
const WORK = path.join(path.sep, 'work');

/** A project of one document with `text`, from a file system in memory that also holds `beside`. */
async function opened(text: string, beside: readonly string[] = []) {
  const { dir, files } = fixtureFiles(
    { items: [{ id: 'A', title: 'A', text }] },
    path.join(WORK, 'Notes.scriv'),
  );
  const calls = memoryFileSystem().promises;
  const images = beside.map((file) => [file, textBytes(path.basename(file))] as const);
  for (const [file, bytes] of [...files.all(), ...images]) {
    await calls.mkdir(path.dirname(file), { recursive: true });
    await calls.writeFile(file, bytes);
  }
  return { project: await openProject(dir, calls), calls };
}

describe('takeInImages', () => {
  it('gives the compile each image that is there, of any type, and names them in one warning', async () => {
    const linked = path.join(WORK, 'art', 'drawing.svg');
    const named = path.join(WORK, 'shot.png');
    const { project } = await opened(`\\{$SCRImageLink[]=${linked}\\} <$img:shot.png>`, [
      linked,
      named,
    ]);
    const model = await readModel(project);
    await takeInImages(project, model);
    const warnings: CompileWarning[] = [];
    const { text, images } = await compileWithImages(model, {
      onWarning: (warning) => warnings.push(warning),
    });
    expect(text).toContain('![][drawing] ![shot.png](shot.png)');
    expect(images.map(({ file }) => file)).toEqual(['drawing.svg', 'shot.png']);
    expect(warnings).toEqual([
      {
        message: `The compile took files from outside the project: ${linked}, ${named}.`,
        outsideFiles: [linked, named],
      },
    ]);
  });
});

/** A project that includes a.txt beside it, and the text of each file beside it. */
async function including(beside: Record<string, string>) {
  const { project, calls } = await opened('<$include:a.txt>');
  for (const [name, text] of Object.entries(beside)) {
    await calls.writeFile(path.join(WORK, name), textBytes(text));
  }
  return project;
}

describe('takeInImages, of text files', () => {
  it('takes in each file that an included file includes, however deep', async () => {
    const project = await including({
      'a.txt': 'one <$include:b.txt>',
      'b.txt': 'two <$include:c.txt> <$include:gone.txt>',
      'c.txt': 'three',
    });
    const model = await readModel(project);
    await takeInImages(project, model);
    expect((await compileWithImages(model)).text).toContain('one two three <$include:gone.txt>');
  });

  it('stops on files that include each other', async () => {
    const project = await including({ 'a.txt': '<$include:b.txt>', 'b.txt': '<$include:a.txt>' });
    const model = await readModel(project);
    await expect(takeInImages(project, model)).rejects.toThrow('a document that includes itself');
  });
});

describe('takeInImageFiles', () => {
  it('takes in no folder, and nothing where no file can be', async () => {
    const image = path.join(WORK, 'art', 'shot.png');
    const { project, calls } = await opened('one', [image]);
    const readFile = vi.spyOn(calls, 'readFile');
    const none = [path.dirname(image), path.join(image, 'in.png'), path.join(WORK, 'gone.png')];
    await takeInImageFiles(project, none);
    expect(readFile).not.toHaveBeenCalled();
    for (const file of [image, ...none]) {
      expect(await isThere(project.files.promises, file)).toBe(false);
    }
  });

  it.each(['stat', 'readFile'] as const)('stops where the %s of an image fails', async (call) => {
    const image = path.join(WORK, 'locked.png');
    const { project, calls } = await opened('one', [image]);
    const refused = Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
    vi.spyOn(calls, call).mockRejectedValue(refused);
    await expect(takeInImageFiles(project, [image])).rejects.toBe(refused);
  });
});

/** A project beside two images, whose disk answers each look after a time, or never. */
async function onSlowDisk(answersAfter: number | undefined) {
  const images = ['one.png', 'two.png'].map((name) => path.join(WORK, 'share', name));
  const links = images.map((image) => `\\{$SCRImageLink[]=${image}\\}`).join(' ');
  const { project, calls } = await opened(links, images);
  const model = await readModel(project);
  vi.useFakeTimers();
  const looked: string[] = [];
  const stat = calls.stat.bind(calls);
  vi.spyOn(calls, 'stat').mockImplementation(async (file) => {
    if (!images.includes(file)) {
      return await stat(file);
    }
    looked.push(file);
    await new Promise<void>((answer) => {
      if (answersAfter !== undefined) {
        setTimeout(answer, answersAfter);
      }
    });
    return await stat(file);
  });
  return { project, model, images, looked };
}

describe('takeInImages, of images on a disk that is slow or gives no answer', () => {
  afterEach(() => void vi.useRealTimers());

  it('stops at the first image with no answer, and names it', async () => {
    const { project, model, images, looked } = await onSlowDisk(undefined);
    const taken = takeInImages(project, model);
    await Promise.all([
      expect(taken).rejects.toThrow(
        `The disk of ${images[0]} gave no answer in 30 seconds. Connect the disk or change the link, then compile again.`,
      ),
      vi.advanceTimersByTimeAsync(ANSWER_LIMIT),
    ]);
    expect(looked).toEqual([images[0]]);
  });

  it('takes in each image of a disk that takes nearly all the time for each', async () => {
    const { project, model, images } = await onSlowDisk(ANSWER_LIMIT - 1);
    const taken = takeInImages(project, model);
    await vi.runAllTimersAsync();
    await taken;
    for (const image of images) {
      expect(await isThere(project.files.promises, image)).toBe(true);
    }
  });

  it('asks the disks in the way that the options give, and reads nothing without an answer', async () => {
    const { project, model, images, looked } = await onSlowDisk(undefined);
    const asksDisks = vi.fn<AsksDisks>(async (files) => files[1]);
    const stopped = takeInImages(project, model, { asksDisks });
    await expect(stopped).rejects.toThrow(new NoAnswerError(images[1]!));
    expect(asksDisks.mock.calls).toEqual([[images, ANSWER_LIMIT]]);
    expect(looked).toEqual([]);
  });
});

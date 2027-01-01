import { join, relative } from 'node:path';
import { add, init, resolveRef } from 'isomorphic-git';
import { describe, expect, it, vi } from 'vite-plus/test';
import { fixtureFiles } from '../../test/fixture.ts';
import {
  commitFiles,
  fs,
  memory,
  memoryRepo,
  outsideRepo,
  write,
} from '@magicians/test-utils/test-disk';
import { isFailedRead } from '../project/held-files.ts';
import { NoRepositoryError, ProjectNotFoundError } from '../project/project-path.ts';
import { committedProject } from './committed-project.ts';

vi.mock(
  'node:fs/promises',
  async () => (await import('@magicians/test-utils/test-disk')).memory.calls,
);

/** The error that git's read of HEAD meets, where a test gives one. */
const headRead = vi.hoisted((): { error?: Error } => ({}));
/** The error that git's read of a blob meets, where a test gives one. */
const blobRead = vi.hoisted((): { error?: Error } => ({}));

vi.mock('isomorphic-git', async (importOriginal) => {
  const real = await importOriginal<typeof import('isomorphic-git')>();
  return {
    ...real,
    readBlob: (...args: Parameters<typeof real.readBlob>) =>
      blobRead.error === undefined ? real.readBlob(...args) : Promise.reject(blobRead.error),
    resolveRef: (...args: Parameters<typeof real.resolveRef>) =>
      headRead.error === undefined ? real.resolveRef(...args) : Promise.reject(headRead.error),
  };
});

/** A fixture project's files under `folder`, by their paths from `repo`, as text. */
function projectFiles(repo: string, folder: string, title: string): Record<string, string> {
  const { files } = fixtureFiles({ items: [{ id: 'A', title, text: 'Words' }] }, folder);
  const text = new TextDecoder();
  return Object.fromEntries(
    [...files.all()].map(([file, bytes]) => [relative(repo, file), text.decode(bytes)]),
  );
}

/** The title of the first item of a project's Draft folder. */
const firstTitle = (project: Awaited<ReturnType<typeof committedProject>>) =>
  project.binder.find(({ type }) => type === 'DraftFolder')!.children[0]!.title;

describe('committedProject', () => {
  it('opens the project as the last commit holds it, not as the disk does', async () => {
    const repo = await memoryRepo();
    const folder = join(repo, 'docs', 'Notes.scriv');
    await commitFiles(repo, projectFiles(repo, folder, 'Committed'));
    const changed = projectFiles(repo, folder, 'Changed');
    for (const [file, text] of Object.entries(changed)) {
      write(repo, file, text);
    }
    expect(firstTitle(await committedProject(folder))).toBe('Committed');
  });

  it('reads each file from git as a call needs it, from the commit that it opened', async () => {
    const repo = await memoryRepo();
    const folder = join(repo, 'Notes.scriv');
    await commitFiles(repo, projectFiles(repo, folder, 'Committed'));
    const { files } = await committedProject(folder);
    const text = join(folder, 'Files', 'Data', 'A', 'content.rtf');
    expect(files.unread()).toContain(text);
    expect([...files.all().keys()].some((file) => file.endsWith('.scrivx'))).toBe(true);
    await commitFiles(repo, { [relative(repo, text)]: 'another commit' });
    expect(await files.promises.readFile(text, 'utf8')).toContain('Words');
  });

  it('holds each file beside the project as the last commit of its repository has it', async () => {
    const repo = await memoryRepo();
    const folder = join(repo, 'docs', 'Notes.scriv');
    const [beside, top, added] = ['docs/order.json', 'order.json', 'docs/new.json'];
    await commitFiles(repo, {
      ...projectFiles(repo, folder, 'Committed'),
      [beside]: 'committed',
      [top]: 'at the top',
    });
    write(repo, beside, 'changed');
    write(repo, added, 'added');
    const paths = [beside, top, added].map((file) => join(repo, file));
    const { files } = await committedProject(folder, paths);
    expect(await files.promises.readFile(paths[0]!, 'utf8')).toBe('committed');
    expect(await files.promises.readFile(paths[1]!, 'utf8')).toBe('at the top');
    await expect(files.promises.readFile(paths[2]!)).rejects.toThrow('ENOENT');
  });

  it('holds each file of a folder beside the project as the last commit has it', async () => {
    const repo = await memoryRepo();
    const folder = join(repo, 'docs', 'Notes.scriv');
    const kept = { 'docs/kept/one': 'committed', 'docs/kept/in/two': 'too' };
    await commitFiles(repo, { ...projectFiles(repo, folder, 'Committed'), ...kept });
    write(repo, 'docs/kept/one', 'changed');
    write(repo, 'docs/kept/three', 'added');
    const { files } = await committedProject(folder, [join(repo, 'docs/kept')]);
    expect(await files.promises.readFile(join(repo, 'docs/kept/one'), 'utf8')).toBe('committed');
    expect(await files.promises.readFile(join(repo, 'docs/kept/in/two'), 'utf8')).toBe('too');
    await expect(files.promises.readFile(join(repo, 'docs/kept/three'))).rejects.toThrow('ENOENT');
  });

  it('reads no link as a file, in the project or beside it, and opens without it', async () => {
    const repo = await memoryRepo();
    const folder = join(repo, 'docs', 'Notes.scriv');
    await commitFiles(repo, projectFiles(repo, folder, 'Committed'));
    write(repo, 'real', '#!/bin/sh');
    const links = ['docs/Notes.scriv/Files/linked.txt', 'docs/linked', 'docs/kept'];
    for (const link of links) {
      memory.link(join(repo, 'real'), join(repo, link));
      await add({ fs, dir: repo, filepath: link });
    }
    await commitFiles(repo, {});
    const { files } = await committedProject(folder, [
      join(repo, 'docs/linked'),
      join(repo, 'docs/kept'),
    ]);
    for (const link of links) {
      await expect(files.promises.readFile(join(repo, link))).rejects.toThrow(
        `${join(repo, link)} is a link at commit `,
      );
    }
  });

  it('holds no file beside the project that is in no repository, or in one with no commit', async () => {
    const repo = await memoryRepo();
    const folder = join(repo, 'Notes.scriv');
    await commitFiles(repo, projectFiles(repo, folder, 'Committed'));
    const alone = outsideRepo(repo);
    const empty = join(alone, 'empty');
    write(alone, 'order.json', 'alone');
    write(empty, 'order.json', 'uncommitted');
    await init({ fs, dir: empty });
    const paths = [join(alone, 'order.json'), join(empty, 'order.json')];
    const { files } = await committedProject(folder, paths);
    for (const file of paths) {
      await expect(files.promises.readFile(file)).rejects.toThrow('ENOENT');
    }
  });

  it('names the file and the commit of a read that fails, and says when git lacks the object', async () => {
    const repo = await memoryRepo();
    const folder = join(repo, 'Notes.scriv');
    await commitFiles(repo, projectFiles(repo, folder, 'Committed'));
    const commit = await resolveRef({ fs, dir: repo, ref: 'HEAD' });
    const { files } = await committedProject(folder);
    const text = join(folder, 'Files', 'Data', 'A', 'content.rtf');
    blobRead.error = new Error('The disk stopped the read.');
    try {
      await expect(files.promises.readFile(text)).rejects.toThrow(
        `scriv-tools could not read ${text} at commit ${commit}: The disk stopped the read.`,
      );
    } finally {
      delete blobRead.error;
    }
    expect(await files.promises.readFile(text, 'utf8')).toContain('Words');
    const { files: gone } = await committedProject(folder);
    await fs.promises.rm(join(repo, '.git', 'objects'), { recursive: true });
    const stopped = gone.promises.readFile(text);
    await expect(stopped).rejects.toThrow(
      `The git repository does not hold ${text} as commit ${commit} has it. Its object is missing.`,
    );
    expect(isFailedRead(await stopped.catch((failed: unknown) => failed))).toBe(true);
  });

  it('takes the .scrivx file as well as its folder', async () => {
    const repo = await memoryRepo();
    const folder = join(repo, 'Notes.scriv');
    const files = projectFiles(repo, folder, 'Committed');
    await commitFiles(repo, files);
    const scrivx = Object.keys(files).find((file) => file.endsWith('.scrivx'))!;
    expect(firstTitle(await committedProject(join(repo, scrivx)))).toBe('Committed');
  });

  it('stops with its own error when the folder is in no git repository', async () => {
    const folder = join(outsideRepo(await memoryRepo()), 'Notes.scriv');
    const stopped = committedProject(folder);
    await expect(stopped).rejects.toThrow(NoRepositoryError);
    await expect(stopped).rejects.toThrow(
      `${folder} is in no git repository, so it has no last commit.`,
    );
  });

  it('stops when the last commit holds no project there, or there is no commit yet', async () => {
    const repo = join(memory.folder(), 'empty');
    memory.mkdir(repo);
    await init({ fs, dir: repo, defaultBranch: 'main' });
    const missing = join(await memoryRepo(), 'Notes.scriv');
    await expect(committedProject(join(repo, 'Notes.scriv'))).rejects.toThrow(
      `The git repository of ${join(repo, 'Notes.scriv')} has no commit yet, so the project has no last commit.`,
    );
    await expect(committedProject(missing)).rejects.toThrow(ProjectNotFoundError);
    await expect(committedProject(missing)).rejects.toThrow(
      `The last commit holds no project at ${missing}. Commit the project with git add and git commit, then run the command again.`,
    );
  });

  it('stops with the error of a HEAD that git cannot read, not as a repository with no commit', async () => {
    const repo = join(memory.folder(), 'unread');
    memory.mkdir(repo);
    await init({ fs, dir: repo, defaultBranch: 'main' });
    headRead.error = new Error('HEAD could not be read.');
    try {
      await expect(committedProject(join(repo, 'Notes.scriv'))).rejects.toThrow(headRead.error);
    } finally {
      delete headRead.error;
    }
  });
});

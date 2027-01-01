import * as fs from 'node:fs';
import * as path from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { EXIT } from '@magicians/command-line/exit-codes';
import type { Tool } from '@magicians/command-line/tool';
import { streams, told } from '../../test/cli-streams.ts';
import { scratchFolder } from '../../test/disk-repos.ts';
import { fixtureOnDisk } from '../../test/fixture.ts';

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);

const run = vi.hoisted(() => ({ command: undefined as Tool | undefined }));

beforeAll(async () => {
  run.command = (await import('./main.ts')).tool;
  // The command line loads each group of commands as it first runs one, which no test is to wait for.
  await Promise.all([import('./whole.ts'), import('./binder.ts')]);
});

/** A project whose text includes a text file and names an image, both in a folder elsewhere. */
function reaching() {
  const elsewhere = scratchFolder('elsewhere');
  const [secret, picture] = ['secret.txt', 'shot.png'].map((name) => path.join(elsewhere, name));
  fs.writeFileSync(secret!, 'my secret');
  fs.writeFileSync(picture!, 'bytes');
  const text = `<$include:${secret}> <$img:${picture}>`;
  return { dir: fixtureOnDisk({ items: [{ id: 'A', title: 'A', text }] }), secret, picture };
}

describe('a compile whose text names files outside the project', () => {
  it('takes the files, and names each of them', async () => {
    const { dir, secret, picture } = reaching();
    const { stdout, stderr, exit } = await streams(run.command!, ['project', 'compile', dir]);
    expect(exit).toBe(EXIT.done);
    expect(stdout).toContain('my secret');
    expect(stderr).toContain(
      `The compile took files from outside the project: ${secret}, ${picture}.\n`,
    );
  });

  it.each([
    ['project', 'compile'],
    ['item', 'read'],
  ])('stops %s %s on the first of them with --refuse-outside-files', async (group, name) => {
    const { dir, secret } = reaching();
    const item = name === 'read' ? ['id:A'] : [];
    const command = [group, name, dir, ...item, '--refuse-outside-files'];
    expect(await told(run.command!, command, EXIT.failed)).toContain(
      `Unsupported: the file ${secret}, from outside the project`,
    );
  });

  it('stops too where the file is not there, so each machine gives one answer', async () => {
    const dir = fixtureOnDisk({ items: [{ id: 'A', title: 'A', text: '<$include:/none.txt>' }] });
    const command = ['project', 'compile', dir, '--refuse-outside-files'];
    expect(await told(run.command!, command, EXIT.failed)).toContain('the file /none.txt');
  });
});

/** A project one of whose files is a link to a file elsewhere, by the path of the link in the project. */
function linkedOut(link: string, text: string) {
  const secret = path.join(scratchFolder('elsewhere'), 'secret');
  fs.writeFileSync(secret, link.endsWith('.rtf') ? '{\\rtf1\\ansi my secret}' : 'my secret');
  const dir = fixtureOnDisk({ items: [{ id: 'A', title: 'A', text }] });
  const at = path.join(dir, link);
  fs.rmSync(at, { force: true });
  fs.symlinkSync(secret, at);
  return { dir, at, secret };
}

/** A project whose text includes a file of its own, which is a link out. */
function included() {
  const held = linkedOut('in.txt', 'x');
  const text = `{\\rtf1\\ansi <$include:${path.basename(held.dir)}/in.txt>}`;
  fs.writeFileSync(path.join(held.dir, 'Files', 'Data', 'A', 'content.rtf'), text);
  return held;
}
/** A project where the text of an item is a link out. */
const page = () => linkedOut(path.join('Files', 'Data', 'A', 'content.rtf'), 'x');

describe('a project with a file that is a link out of it', () => {
  it.each([
    ['a text file that the text includes', included],
    ['the text of an item', page],
  ])('names the file that %s leads to', async (_, make) => {
    const { dir, at, secret } = make();
    const { stdout, stderr, exit } = await streams(run.command!, ['project', 'compile', dir]);
    expect(exit).toBe(EXIT.done);
    expect(stdout).toContain('my secret');
    expect(stderr).toContain(
      `The project holds a link to a file outside it: ${at} leads to ${secret}.\n`,
    );
  });

  it('names each of two such files, with where it leads', async () => {
    const { dir, at, secret } = included();
    const other = path.join(dir, 'other.txt');
    fs.symlinkSync(secret, other);
    const { stderr, exit } = await streams(run.command!, ['project', 'compile', dir]);
    expect(exit).toBe(EXIT.done);
    expect(stderr).toContain(
      `The project holds links to files outside it: ${at} leads to ${secret}, ${other} leads to ${secret}.\n`,
    );
  });

  it.each([
    ['project compile', included],
    ['project compile', page],
    ['item read', included],
    ['item read', page],
    ['item read --notes', page],
    ['item export', included],
    ['item export', page],
  ])('stops %s with --refuse-outside-files, and prints nothing', async (name, make) => {
    const { dir, at, secret } = make();
    const output = path.join(scratchFolder('refused'), 'A');
    const item = name === 'project compile' ? [] : ['id:A'];
    const [group, verb, ...options] = name.split(' ');
    const to = name === 'item export' ? ['-o', output] : [];
    const command = [group!, verb!, dir, ...item, ...options, ...to, '--refuse-outside-files'];
    const { stdout, stderr, exit } = await streams(run.command!, command);
    expect(exit).toBe(EXIT.failed);
    expect(stdout).toBe('');
    expect(stderr).toContain(
      `Unsupported: ${at}, a link that leads out of the project to ${secret}`,
    );
    expect(fs.existsSync(`${output}.md`)).toBe(false);
  });

  it('takes a link to a file of the project as any other file', async () => {
    const { dir, at } = included();
    fs.rmSync(at);
    fs.writeFileSync(path.join(dir, 'own.txt'), 'my own');
    fs.symlinkSync('own.txt', at);
    const command = ['project', 'compile', dir, '--refuse-outside-files'];
    const { stdout, stderr } = await streams(run.command!, command);
    expect(stdout).toContain('my own');
    expect(stderr).not.toContain('outside');
  });
});

import { describe, expect, it } from 'vite-plus/test';
import { fixtureProject } from '../../test/fixture.ts';
import { readForEditing } from '../edit/editable.ts';
import {
  hexBytes,
  hexOf,
  isOutside,
  latin1Bytes,
  latin1Text,
  textBytes,
  readTextAsync,
} from './files.ts';
import { diskCalls, machineDevice } from './local-files-browser.ts';
import { memoryFiles } from './memory-files.ts';
import { openProject } from './open-project.ts';
import { isThere, isFolderThere } from './file-reads.ts';

const files = () => memoryFiles([['/p/a/one.txt', textBytes('one')]]);

describe('Latin-1 and hexadecimal', () => {
  it('keeps every byte, which Windows-1252 would not', () => {
    const bytes = Uint8Array.from({ length: 256 }, (_, at) => at);
    expect(latin1Bytes(latin1Text(bytes))).toEqual(bytes);
    expect(latin1Text(Uint8Array.of(0x80))).toBe('\u0080');
    expect(latin1Text(Uint8Array.of(0x41, 0xa0, 0xe9, 0xff))).toBe('A\u00a0\u00e9\u00ff');
  });

  it('reads bytes it wrote as the text they were written from, as reading them anew does', () => {
    const text = 'A\u00e9\u0085{\\rtf1}';
    const bytes = latin1Bytes(text);
    expect(latin1Text(bytes)).toBe(text);
    expect(latin1Text(bytes.slice())).toBe(text);
  });

  it('reads bytes of text past Latin-1 as the bytes say, not as the text they came from', () => {
    const bytes = latin1Bytes('A\u0141');
    expect(latin1Text(bytes)).toBe('AA');
  });

  it('reads more than one chunk', () => {
    expect(latin1Text(new Uint8Array(20_000).fill(0x85))).toBe('\u0085'.repeat(20_000));
  });

  it('writes hexadecimal both ways', () => {
    expect(hexOf(Uint8Array.of(0, 15, 255))).toBe('000fff');
    expect(hexBytes('000fff')).toEqual(Uint8Array.of(0, 15, 255));
  });
});

describe('memoryFiles', () => {
  it('reads files, and folders from the paths inside them', async () => {
    const held = files();
    expect(await readTextAsync(held.promises, '/p/a/one.txt')).toBe('one');
    expect(await isThere(held.promises, '/p/a')).toBe(true);
    expect(await isThere(held.promises, '/p/b')).toBe(false);
    expect(await isFolderThere(held.promises, '/p/a')).toBe(true);
    expect(await isFolderThere(held.promises, '/p/a/one.txt')).toBe(false);
    expect(await held.promises.readdir('/p')).toEqual(['a']);
    await expect(held.promises.readFile('/p/none')).rejects.toThrow(/ENOENT.*'\/p\/none'/u);
  });

  it('keeps what changed until it is taken, the last change winning', async () => {
    const held = files();
    await held.writeAll([['/p/two.txt', textBytes('two')]]);
    await held.writeAll([['/p/a/one.txt', undefined]]);
    await held.writeAll([['/p/none', undefined]]);
    await held.writeAll([['/p/three.txt', textBytes('three')]]);
    await held.writeAll([['/p/three.txt', undefined]]);
    const { written, removed } = held.takeChanges();
    expect([...written.keys()]).toEqual(['/p/two.txt']);
    expect([...removed]).toEqual(['/p/a/one.txt', '/p/three.txt']);
    await held.writeAll([['/p/a/one.txt', textBytes('back')]]);
    await held.writeAll([['/p/two.txt', undefined]]);
    const next = held.takeChanges();
    expect([...next.written.keys()]).toEqual(['/p/a/one.txt']);
    expect(held.takeChanges().written.size).toBe(0);
    expect(held.all().size).toBe(1);
  });

  it('takes a file in as no change to write back, while an edited one still is', async () => {
    const held = files();
    held.takeIn('/p/index.xml', textBytes('theirs'));
    await held.writeAll([['/p/a/one.txt', textBytes('edited')]]);
    expect(await readTextAsync(held.promises, '/p/index.xml')).toBe('theirs');
    expect([...held.takeChanges().written.keys()]).toEqual(['/p/a/one.txt']);
    // A change that the model has not taken goes once the file is taken in as it is there.
    await held.writeAll([['/p/index.xml', textBytes('mine')]]);
    await held.writeAll([['/p/a/one.txt', undefined]]);
    held.takeIn('/p/index.xml', textBytes('theirs again'));
    held.takeIn('/p/a/one.txt', textBytes('back'));
    const { written, removed } = held.takeChanges();
    expect([written.size, removed.size]).toEqual([0, 0]);
    expect(await readTextAsync(held.promises, '/p/a/one.txt')).toBe('back');
  });

  it('takes a file gone from where it came from as gone, and no change to write back', async () => {
    const held = files();
    await held.writeAll([['/p/index.xml', textBytes('mine')]]);
    held.takeIn('/p/index.xml', undefined);
    held.takeIn('/p/a/one.txt', undefined);
    expect([
      await isThere(held.promises, '/p/index.xml'),
      await isThere(held.promises, '/p/a/one.txt'),
    ]).toEqual([false, false]);
    const { written, removed } = held.takeChanges();
    expect([written.size, removed.size]).toEqual([0, 0]);
  });

  it('writes back over what was removed', async () => {
    const held = files();
    await held.writeAll([['/p/a/one.txt', undefined]]);
    await held.writeAll([['/p/a/one.txt', textBytes('again')]]);
    expect([...held.takeChanges().removed]).toEqual([]);
  });
});

describe('editing a project already open', () => {
  it('reads it as it is, without opening it again', async () => {
    const project = await fixtureProject({ items: [{ id: 'A', title: 'A', text: 'one' }] });
    expect((await readForEditing(project)).project).toBe(project);
  });
});

describe('a browser with no files given', () => {
  it('has no disk calls, and says so as a promise', async () => {
    const message = 'A browser has no disk: open the project with its files.';
    await expect(diskCalls.readFile('/p/a.md')).rejects.toThrow(message);
    await expect(diskCalls.open('/p/a.md', 'w')).rejects.toThrow(message);
    await expect(openProject('/p', diskCalls)).rejects.toThrow(message);
  });

  it('has no machine name to give a new project', async () => {
    await expect(machineDevice()).rejects.toThrow('A browser has no machine name');
  });
});

describe('isOutside', () => {
  it('counts the folder and each path in it as inside, a name with two dots first too', () => {
    expect(isOutside('/p', '/p')).toBe(false);
    expect(isOutside('/p', '/p/..x.png')).toBe(false);
    expect(isOutside('/p', '/p/a/b.png')).toBe(false);
  });

  it('counts the folder above and each path beside it as outside, on another drive too', () => {
    expect(isOutside('/p/q', '/p')).toBe(true);
    expect(isOutside('/p', '/r/a.png')).toBe(true);
    expect(isOutside('C:/p', 'D:/p/a.png')).toBe(true);
  });
});

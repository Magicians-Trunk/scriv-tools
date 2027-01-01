import { fileSystemOf } from '@magicians/filesystem/memory';
import { memoryFs } from '@magicians/test-utils/memory-fs';
import { describe, expect, it } from 'vite-plus/test';
import { linkOutOf } from './leaving-link.ts';

/** A `.grimspec` on a disk in memory with links, and a folder outside it. */
function clone() {
  const disk = memoryFs();
  for (const folder of ['/clone/p.grimspec/kept/in', '/other/agents']) {
    disk.mkdir(folder);
  }
  const files = fileSystemOf(disk.syncCalls).promises;
  const leaves = (at: string, folder = '/clone/p.grimspec') => linkOutOf(files, folder, at);
  return { disk, leaves };
}

describe('linkOutOf', () => {
  it('gives the first link that leads out of the folder, and where it leads', async () => {
    const { disk, leaves } = clone();
    disk.link('/other/agents', '/clone/p.grimspec/scripts');
    const found = { link: '/clone/p.grimspec/scripts', to: '/other/agents' };
    expect(await leaves('/clone/p.grimspec/scripts')).toEqual(found);
    expect(await leaves('/clone/p.grimspec/scripts/a/b')).toEqual(found);
  });

  it('gives a link to nothing, by the path that it names', async () => {
    const { disk, leaves } = clone();
    disk.link('../../other/none', '/clone/p.grimspec/scripts');
    expect(await leaves('/clone/p.grimspec/scripts')).toEqual({
      link: '/clone/p.grimspec/scripts',
      to: '/other/none',
    });
  });

  it('gives none for a path that stays in the folder, is not there yet, or is the folder', async () => {
    const { disk, leaves } = clone();
    disk.link('kept', '/clone/p.grimspec/proposals');
    disk.link('/clone/p.grimspec', '/other/q.grimspec');
    for (const at of ['proposals/in', 'proposals/new/a', 'new/a', '']) {
      expect(await leaves(`/clone/p.grimspec/${at}`)).toBeUndefined();
      expect(await leaves(`/other/q.grimspec/${at}`, '/other/q.grimspec')).toBeUndefined();
    }
    expect(await leaves('/gone/a', '/gone')).toBeUndefined();
  });
});

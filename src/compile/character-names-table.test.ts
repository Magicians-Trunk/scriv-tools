import { join } from 'node:path';
import { describe, expect, it, vi } from 'vite-plus/test';
import {
  CHARACTER_NAMES_FILE,
  CHARACTER_NAMES_MODULE,
  CHARACTER_NAMES_URL_MODULE,
  characterNamesPlugin,
} from './character-names-plugin.ts';
import * as bundled from './character-names-table-browser.ts';
import { characterNamesTable } from './character-names-table.ts';
import { frontCodedNames } from './front-coded-names.ts';

type Plugin = ReturnType<typeof characterNamesPlugin>;
/** How the dev server takes a handler, as the plugin gives one. */
type Handler = Parameters<
  Parameters<NonNullable<Plugin['configureServer']>>[0]['middlewares']['use']
>[0];
/** How a build writes a file, as the plugin calls it. */
type EmitFile = (file: { type: 'asset'; name: string; source: string }) => string;

/** What the plugin loads for `id`, as a build calls it, with `emitFile` to write its files. */
const loadIn = (plugin: Plugin, id: string, emitFile = vi.fn<EmitFile>(() => 'REF')) =>
  ({ ...plugin, emitFile }).load(id);

describe("Unicode's character names", () => {
  it('name each character with a name, and no control or private use character', () => {
    const table = characterNamesTable();
    expect(table.size).toBe(159_801);
    expect(table.get(0x41)).toBe('LATIN CAPITAL LETTER A');
    expect(table.get(0xac00)).toBe('HANGUL SYLLABLE GA');
    expect([0x00, 0x0a, 0x7f, 0xe000].map((code) => table.get(code))).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
  });

  it("are in a bundle as Node's table holds them", () => {
    expect(bundled.characterNamesTable()).toEqual(characterNamesTable());
  });
});

describe('characterNamesPlugin', () => {
  it('serves the module of names, and leaves every other module to the build', () => {
    const plugin = characterNamesPlugin();
    const resolved = plugin.resolveId(CHARACTER_NAMES_MODULE)!;
    expect(loadIn(plugin, resolved)).toMatch(/^export default "\[32,1,0,1,.+";$/s);
    expect(plugin.resolveId('./a.ts')).toBeUndefined();
    expect(loadIn(plugin, './a.ts')).toBeUndefined();
  });

  it("takes the bundle's table in place of Node's, only where scriv-tools imports it", () => {
    const plugin = characterNamesPlugin();
    // Before the build's own resolver, which would find Node's table first.
    expect(plugin.enforce).toBe('pre');
    const here = import.meta.dirname;
    expect(plugin.resolveId('./character-names-table.ts', join(here, 'character-names.ts'))).toBe(
      join(here, 'character-names-table-browser.ts'),
    );
    expect(plugin.resolveId('./character-names-table.js', join(here, 'character-names.js'))).toBe(
      join(here, 'character-names-table-browser.js'),
    );
    expect(
      plugin.resolveId('./character-names-table.ts', join(here, 'character-names.js')),
    ).toBeUndefined();
    expect(
      plugin.resolveId('./character-names-table.ts', join(here, '..', 'character-names.ts')),
    ).toBeUndefined();
    expect(
      plugin.resolveId('./character-names-table.ts', join(here, 'icu-pattern.ts')),
    ).toBeUndefined();
    expect(plugin.resolveId('./character-names-table.ts')).toBeUndefined();
  });
});

describe('characterNamesPlugin with the names in a file', () => {
  const here = import.meta.dirname;
  const names = frontCodedNames(characterNamesTable());

  it("takes the table that asks for the file in place of Node's", () => {
    const plugin = characterNamesPlugin({ inFile: true });
    expect(plugin.resolveId('./character-names-table.ts', join(here, 'character-names.ts'))).toBe(
      join(here, 'character-names-table-request.ts'),
    );
    expect(plugin.resolveId('./character-names-table.js', join(here, 'character-names.js'))).toBe(
      join(here, 'character-names-table-request.js'),
    );
  });

  it("writes the file in the build, and gives its URL from the worker's own", () => {
    const plugin = characterNamesPlugin({ inFile: true });
    const emitFile = vi.fn<EmitFile>(() => 'REF');
    const url = loadIn(plugin, plugin.resolveId(CHARACTER_NAMES_URL_MODULE)!, emitFile);
    expect(emitFile).toHaveBeenCalledWith({
      type: 'asset',
      name: 'character-names.txt',
      source: names,
    });
    expect(url).toBe('export default import.meta.ROLLUP_FILE_URL_REF;');
  });

  it("serves the file from a page's dev server, and keeps the names in the page's bundle", () => {
    const plugin = characterNamesPlugin({ servesFile: true });
    expect(plugin.resolveId('./character-names-table.ts', join(here, 'character-names.ts'))).toBe(
      join(here, 'character-names-table-browser.ts'),
    );
    plugin.configResolved!({ base: '/_nuxt/' });
    let serve: Handler | undefined;
    plugin.configureServer!({ middlewares: { use: (handle) => (serve = handle) } });
    const fromServer = (url: string) => {
      const answer = {
        setHeader: vi.fn<(name: string, value: string) => void>(),
        end: vi.fn<(body: string) => void>(),
      };
      const next = vi.fn<() => void>();
      serve!({ url }, answer, next);
      return { answer, next };
    };
    const { answer } = fromServer(`/_nuxt/${CHARACTER_NAMES_FILE}?import`);
    expect(answer.setHeader).toHaveBeenCalledWith('Content-Type', 'text/plain; charset=utf-8');
    expect(answer.end).toHaveBeenCalledWith(names);
    expect(fromServer('/_nuxt/other.txt').next).toHaveBeenCalledOnce();
    expect(fromServer(CHARACTER_NAMES_FILE).next).toHaveBeenCalledOnce();
  });

  it('gives no hooks of a dev server unless it serves the file', () => {
    const hooks = ['name', 'enforce', 'resolveId', 'load'];
    expect(Object.keys(characterNamesPlugin())).toEqual(hooks);
    expect(Object.keys(characterNamesPlugin({ inFile: true }))).toEqual(hooks);
  });
});

/**
 * A build plugin for a bundle of scriv-tools, such as an app's pages or the release's
 * command line. It writes Unicode's character names into the bundle as text, which
 * `character-names-table-browser.ts` imports, and takes that module in place of Node's table. The
 * bundle then holds no Node module to load them, and needs no installed package beside it.
 *
 * A worker's bundle can hold the names in a file of their own instead. The names are 1.5 MB of text, and only a pattern that names a character, `\N{…}`,
 * reads them. So the plugin takes `character-names-table-request.ts` in place of Node's table,
 * which asks for the file when a pattern first names one, and gives it the file's URL. That table
 * makes a synchronous request, which a worker may make and a page should not. So a page's bundle
 * always holds the names, and its plugin can only have the dev server serve the file.
 */
import { basename, dirname, join } from 'node:path';
import { characterNamesTable } from './character-names-table.ts';
import { frontCodedNames } from './front-coded-names.ts';

/** The module that holds the names, as `character-names-table-browser.ts` imports it. */
export const CHARACTER_NAMES_MODULE = 'virtual:scriv-tools/character-names';
/** The module's id once resolved: the `\0` keeps other plugins from reading it as a file. */
const RESOLVED = `\0${CHARACTER_NAMES_MODULE}`;
/** The module that gives the file's URL, as `character-names-table-request.ts` imports it. */
export const CHARACTER_NAMES_URL_MODULE = 'virtual:scriv-tools/character-names-url';
const RESOLVED_URL = `\0${CHARACTER_NAMES_URL_MODULE}`;
/** The file of names, which the dev server serves under its base. */
export const CHARACTER_NAMES_FILE = '@scriv-tools/character-names.txt';

/** How `character-names.ts` imports Node's table, in the source and in the build. */
const NODE_TABLE = /^\.\/character-names-table\.(ts|js)$/;

/** How the bundle holds the names. */
export interface CharacterNamesOptions {
  /**
   * In a file of their own, which the build writes, and which a worker's table asks for on first
   * use. Only a worker's build takes it, as the request is synchronous.
   */
  inFile?: boolean;
  /**
   * In the bundle, while Vite's dev server serves the file of names under its base. A page's
   * plugin takes it, so that the dev server serves the file and no page makes the request.
   */
  servesFile?: boolean;
}

/** The part of Vite's settings that the plugin reads. */
interface BuildSettings {
  base: string;
}

/** The part of a request to the dev server that the plugin reads. */
interface Asked {
  url?: string;
}

/** The part of an answer from the dev server that the plugin writes. */
interface Answer {
  setHeader(name: string, value: string): void;
  end(body: string): void;
}

/** The part of the dev server that the plugin adds to. */
interface DevServer {
  middlewares: { use(handle: (asked: Asked, answer: Answer, next: () => void) => void): void };
}

/** The part of a build's plugin context that the plugin uses, to write the file of names. */
interface Emitting {
  emitFile(file: { type: 'asset'; name: string; source: string }): string;
}

/**
 * The part of a build plugin this one uses, which Vite, Nuxt's Vite and the pack all take. Only
 * Vite's dev server takes the hooks that serve the file of names.
 */
interface CharacterNamesPlugin {
  name: string;
  enforce: 'pre';
  configResolved?(settings: BuildSettings): void;
  configureServer?(server: DevServer): void;
  resolveId(id: string, importer?: string): string | undefined;
  load(this: Emitting, id: string): string | undefined;
}

/**
 * Whether scriv-tools' own `character-names.ts` imports Node's table. A Node bundle takes no
 * `browser` field, so the plugin makes the swap that field makes for a page.
 *
 * @returns The extension it imports it with, or nothing when it is another import.
 */
function tableExtension(id: string, importer: string | undefined): string | undefined {
  const [, extension] = NODE_TABLE.exec(id) ?? [];
  if (
    extension === undefined ||
    importer === undefined ||
    dirname(importer) !== import.meta.dirname ||
    basename(importer) !== `character-names.${extension}`
  ) {
    return undefined;
  }
  return extension;
}

/**
 * The build plugin, which serves the module of names, and the bundle's table in place of Node's.
 * It runs before the build's own resolver, which would find Node's table first.
 *
 * @param options - How the bundle holds the names: in the bundle, unless `inFile`, and whether
 *   the dev server serves the file, with `servesFile`.
 * @returns A plugin for Vite or the pack. It reads the names in Node, as the build starts it.
 */
export function characterNamesPlugin({
  inFile = false,
  servesFile = false,
}: CharacterNamesOptions = {}): CharacterNamesPlugin {
  let names: string | undefined;
  const namesText = () => (names ??= frontCodedNames(characterNamesTable()));
  let base = '/';
  const servedAt = () => `${base}${CHARACTER_NAMES_FILE}`;
  /** Vite's hooks: the dev server's base, and its answer for the file. */
  const serverHooks: Pick<CharacterNamesPlugin, 'configResolved' | 'configureServer'> = {
    configResolved: (resolved) => {
      ({ base } = resolved);
    },
    configureServer: ({ middlewares }) => {
      middlewares.use((asked, answer, next) => {
        if (asked.url?.split('?')[0] !== servedAt()) {
          next();
          return;
        }
        answer.setHeader('Content-Type', 'text/plain; charset=utf-8');
        answer.end(namesText());
      });
    },
  };
  return {
    name: 'scriv-tools:character-names',
    enforce: 'pre',
    ...(servesFile ? serverHooks : {}),
    resolveId: (id, importer) => {
      if (id === CHARACTER_NAMES_MODULE) {
        return RESOLVED;
      }
      if (id === CHARACTER_NAMES_URL_MODULE) {
        return RESOLVED_URL;
      }
      const extension = tableExtension(id, importer);
      if (extension === undefined) {
        return undefined;
      }
      const table = inFile ? 'request' : 'browser';
      return join(import.meta.dirname, `character-names-table-${table}.${extension}`);
    },
    load(id) {
      if (id === RESOLVED) {
        return `export default ${JSON.stringify(namesText())};`;
      }
      if (id !== RESOLVED_URL) {
        return undefined;
      }
      const file = this.emitFile({
        type: 'asset',
        name: 'character-names.txt',
        source: namesText(),
      });
      return `export default import.meta.ROLLUP_FILE_URL_${file};`;
    },
  };
}

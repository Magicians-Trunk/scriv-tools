/**
 * A build plugin for a bundle of scriv-tools, such as an app's pages or the release's command line.
 * It writes the number words of Unicode's CLDR into the bundle, and takes
 * `number-word-rules-browser.ts` in place of the module that reads them from the installed package.
 * It keeps the path of each language's file as the ID of its module, so a build that lists the
 * packages it holds finds `cldr-rbnf` and its licence.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { RULES_FILE, rulesFolder } from './number-word-rules.ts';
import { counterRules } from './number-word-sets.ts';

/** The module of the languages, as `number-word-rules-browser.ts` imports it. */
export const NUMBER_WORDS_MODULE = 'virtual:scriv-tools/number-word-rules';
/** The module's ID once resolved: the `\0` keeps other plugins from reading it as a file. */
const RESOLVED = `\0${NUMBER_WORDS_MODULE}`;

/** What marks the file of a language as a module of this plugin. */
const AS_MODULE = '?number-words';

/** How `number-words.ts` imports the module for Node, in the source and in the build. */
const NODE_RULES = /^\.\/number-word-rules\.(ts|js)$/;

/** How the bundle holds the number words. */
export interface NumberWordsOptions {
  /**
   * Each language in a file of its own, which the bundle loads when a compile first writes words in
   * it. A bundle of one file, such as a command line, takes them all.
   */
  perLanguage?: boolean;
}

/** The part of a build plugin that this one uses, which Vite, Nuxt's Vite and the pack all take. */
interface NumberWordsPlugin {
  name: string;
  enforce: 'pre';
  resolveId(id: string, importer?: string): string | undefined;
  load(id: string): string | undefined;
}

/** The module for a bundle, in place of the one for Node that `number-words.ts` imports. */
function bundledRules(id: string, importer = ''): string | undefined {
  const [, extension] = NODE_RULES.exec(id) ?? [];
  const isOurs =
    dirname(importer) === import.meta.dirname && basename(importer) === `number-words.${extension}`;
  return isOurs ? join(import.meta.dirname, `number-word-rules-browser.${extension}`) : undefined;
}

/** The module of the languages: what loads the rules of each, by its ID. */
function languagesModule(perLanguage: boolean): string {
  const files = readdirSync(rulesFolder()).filter((file) => file.endsWith(RULES_FILE));
  const ids = files.map((file) => file.slice(0, -RULES_FILE.length));
  const paths = files.map((file) => JSON.stringify(join(rulesFolder(), `${file}${AS_MODULE}`)));
  const imports = perLanguage
    ? []
    : paths.map((path, at) => `import * as rules${at} from ${path};`);
  const languages = ids.map((id, at) => {
    const load = perLanguage ? `import(${paths[at]})` : `Promise.resolve(rules${at})`;
    return `  ${JSON.stringify(id)}: () => ${load},`;
  });
  return [...imports, 'export default {', ...languages, '};'].join('\n');
}

/**
 * The build plugin, which serves the number words to the bundle.
 *
 * @param options - How the bundle holds them.
 * @returns A plugin for Vite or the pack.
 */
export function numberWordsPlugin({
  perLanguage = false,
}: NumberWordsOptions = {}): NumberWordsPlugin {
  return {
    name: 'scriv-tools:number-words',
    enforce: 'pre',
    resolveId: (id, importer) => {
      if (id === NUMBER_WORDS_MODULE) {
        return RESOLVED;
      }
      // A dev server and Vitest's cache name a file as `/@fs/...`, or from the root of the package.
      // Their own resolver gives such a file its whole path.
      const isLanguage = id.startsWith(rulesFolder()) && id.endsWith(`${RULES_FILE}${AS_MODULE}`);
      return isLanguage ? id : bundledRules(id, importer);
    },
    load(id) {
      if (id === RESOLVED) {
        return languagesModule(perLanguage);
      }
      if (!id.endsWith(AS_MODULE)) {
        return undefined;
      }
      const rules = counterRules(readFileSync(id.slice(0, -AS_MODULE.length), 'utf8'));
      return `export default ${JSON.stringify(rules)};`;
    },
  };
}

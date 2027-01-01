/**
 * A build plugin for a bundle of scriv-tools, such as an app's pages or the release's command line.
 * It writes Unicode's short names of the time zones into the bundle, and takes
 * `zone-short-names-browser.ts` in place of the module that reads them from the installed package.
 * It keeps the path of their file as the ID of their module, so a build that lists the packages it
 * holds finds `cldr-bcp47` and its licence.
 */
import { basename, dirname, join } from 'node:path';
import { zoneFile, zoneShortNames } from './zone-short-names.ts';

/** The module of the names, as `zone-short-names-browser.ts` imports it. */
export const ZONE_NAMES_MODULE = 'virtual:scriv-tools/zone-short-names';

/** What marks the file of the time zones as the module of this plugin. */
const AS_MODULE = '?zone-short-names';

/** What a dev server puts before the path of a file, which its own resolver takes off again. */
const SERVED = '/@fs/';

/** How `zone-fields.ts` imports the module for Node, in the source and in the build. */
const NODE_NAMES = /^\.\/zone-short-names\.(ts|js)$/;

/** The part of a build plugin that this one uses, which Vite, Nuxt's Vite and the pack all take. */
interface ZoneNamesPlugin {
  name: string;
  enforce: 'pre';
  resolveId(id: string, importer?: string): string | undefined;
  /** The names as JSON, which the build makes a module of by the file's own extension. */
  load(id: string): { code: string; moduleType: 'json' } | undefined;
}

/** The module for a bundle, in place of the one for Node that `zone-fields.ts` imports. */
function bundledNames(id: string, importer = ''): string | undefined {
  const [, extension] = NODE_NAMES.exec(id) ?? [];
  const isOurs =
    dirname(importer) === import.meta.dirname && basename(importer) === `zone-fields.${extension}`;
  return isOurs ? join(import.meta.dirname, `zone-short-names-browser.${extension}`) : undefined;
}

/** The build plugin, which serves the short names of the time zones to the bundle. */
export function zoneNamesPlugin(): ZoneNamesPlugin {
  return {
    name: 'scriv-tools:zone-names',
    enforce: 'pre',
    resolveId: (id, importer) => {
      if (id === ZONE_NAMES_MODULE) {
        return `${zoneFile()}${AS_MODULE}`;
      }
      const isNames = id.endsWith(AS_MODULE) && !id.startsWith(SERVED);
      return isNames ? id : bundledNames(id, importer);
    },
    load: (id) =>
      id.endsWith(AS_MODULE)
        ? { code: JSON.stringify(zoneShortNames()), moduleType: 'json' }
        : undefined,
  };
}

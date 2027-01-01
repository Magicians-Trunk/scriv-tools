import * as path from 'node:path';
import { defineConfig } from 'vite-plus';
import type { OxlintConfig } from 'vite-plus/lint';
import { buildFromEmptyDist, checkTasks } from '@magicians/config/check-tasks';
import { fmt } from '@magicians/config/format';
import { LIVE_CHECK_FILES, TEST_FILES, lint } from '@magicians/config/lint';
import { releasePack } from '@magicians/config/release';
import { COMPARED_PRODUCTS } from './src/cli/compared-products.ts';
import { characterNamesPlugin } from './src/compile/character-names-plugin.ts';
import { numberWordsPlugin } from './src/document/number-words-plugin.ts';
import { zoneNamesPlugin } from './src/xml/zone-names-plugin.ts';

/** What every package's lint refuses to import, which this package's own options would replace. */
const [, baseImports] = lint.rules['no-restricted-imports'];

/** Keeps GrimSpec and its tools out of this package, in a test too: they use scriv-tools, and it never uses them. */
const boundaryRule = [
  'error',
  {
    ...baseImports,
    patterns: [
      ...baseImports.patterns,
      {
        group: [
          '@magicians/grim-tools',
          '@magicians/grim-tools/**',
          '**/grim-tools/**',
          '**/grimspec',
          '**/grimspec/**',
        ],
        message:
          'scriv-tools knows only the .scriv format. What is of GrimSpec goes in grim-tools.',
      },
    ],
  },
] satisfies NonNullable<OxlintConfig['rules']>[string];

/** This package's checks, as Vite Tasks cached on what they read, and its lint and format rules. */
export default defineConfig({
  lint: {
    ...lint,
    rules: {
      ...lint.rules,
      'no-restricted-imports': boundaryRule,
      'magicians/no-import-types-from': ['error', ['grim-tools', 'grimspec']],
    },
    overrides: [
      ...lint.overrides,
      // The help and output of the command line say what a command does, and never compare it
      // with Scrivener or VS Code.
      {
        files: ['src/cli/**/*.ts'],
        excludeFiles: [...TEST_FILES, ...LIVE_CHECK_FILES],
        rules: { 'magicians/no-product-comparisons': ['error', COMPARED_PRODUCTS] },
      },
      // Unicode's table of full case folding is code points and nothing else.
      {
        files: ['src/compile/full-case-folding.ts'],
        rules: { 'magicians/no-magic-numbers': 'off' },
      },
    ],
  },
  fmt: {
    ...fmt,
    // Scrivener wrote the fixtures, and the compiled output must stay byte for byte.
    ignorePatterns: [...fmt.ignorePatterns, 'test/fixtures/'],
  },
  // The release's self-contained command line: `src/cli.ts` with every dependency bundled in, so it
  // runs on Node alone. `scripts/release.ts` builds it into the release folder it is given.
  pack: {
    ...releasePack('scriv-tools'),
    // Unicode's character names: Node loads the package's table with a require() the pack cannot
    // bundle, so the command line holds the names as text, as a browser bundle does. It
    // holds Unicode's number words and names of time zones as text too.
    alias: {
      './character-names-table.ts': path.join(
        import.meta.dirname,
        'src/compile/character-names-table-browser.ts',
      ),
    },
    plugins: [characterNamesPlugin(), numberWordsPlugin(), zoneNamesPlugin()],
    // Beside the command line goes the licence of Unicode's character names, number words and names of
    // time zones, which it holds.
    copy: (config) => [{ from: 'LICENSE-UNICODE', to: config.outDir }],
  },
  run: {
    tasks: {
      ...checkTasks(import.meta.dirname, {
        typecheck: 'tsc -p .',
        test: {},
        lint: 'vp lint',
      }),
      build: buildFromEmptyDist('tsc -p tsconfig.build.json'),
    },
  },
});

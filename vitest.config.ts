import { availableParallelism } from 'node:os';
import { createVitestConfig } from '@magicians/config/vitest';
import { characterNamesPlugin } from './src/compile/character-names-plugin.ts';
import { numberWordsPlugin } from './src/document/number-words-plugin.ts';
import { zoneNamesPlugin } from './src/xml/zone-names-plugin.ts';

/**
 * How these tests share the machine. A run takes 8 test files at the same time, or one fewer than the
 * machine's cores where that is less, which is Vitest's own default. More workers finish the whole
 * suite no sooner. They slow each other, until the longest tests time out. Projects of one group must
 * take the same count, so these have a group of their own, which a run from the repository's root
 * starts after the other packages and GrimSpec.
 */
const SHARED_MACHINE = {
  maxWorkers: Math.min(8, Math.max(availableParallelism() - 1, 1)),
  sequence: { groupOrder: 2 },
};

export default createVitestConfig({
  // The modules of character names, number words and names of time zones, which the tests of a bundle's tables import.
  // Each language loads when a test first writes words in it.
  plugins: [characterNamesPlugin(), numberWordsPlugin({ perLanguage: true }), zoneNamesPlugin()],
  test: {
    ...SHARED_MACHINE,
    // Adds the test of the skills plugin, which sits in the plugin's folder, to the default folders.
    include: ['skills-plugin/*.test.ts'],
    // A public repository installs the built packages. A test's mock of citty or of node:fs does not
    // reach them there, unless Vitest takes them in as its own.
    server: {
      deps: {
        inline: [
          '@magicians/command-line',
          '@magicians/filesystem',
          '@magicians/git-repository',
          '@magicians/test-utils',
        ],
      },
    },
    setupFiles: [
      'test/no-host-calls.ts',
      'test/no-host-installs.ts',
      'test/no-disk-waits.ts',
      'test/no-machine-locks.ts',
      'test/us-english.ts',
    ],
  },
});

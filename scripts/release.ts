/**
 * Makes a release of scriv-tools: `vp run release <folder>`. The release holds the package's npm
 * tarball and `bin/scriv-tools.mjs`, the command line that runs on Node alone. `scriv-tools link`
 * then links the release's command line into a bin folder.
 */
import * as path from 'node:path';
import { runRelease } from '@magicians/config/release';

runRelease(
  { packageDir: path.join(import.meta.dirname, '..'), tool: 'scriv-tools' },
  process.argv.slice(2),
);

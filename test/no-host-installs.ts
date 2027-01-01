/**
 * No test finds the `scriv-tools` that is installed on the computer it runs on, so a test that passes
 * here passes where none is installed: no folder on PATH holds one. A test that wants one brings its
 * own, in a temporary folder.
 */
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';

/** Whether a PATH folder holds an installed `scriv-tools`, rather than a test's own. */
const installed = (folder: string) =>
  !resolve(folder).startsWith(resolve(tmpdir())) && existsSync(join(folder, 'scriv-tools'));

process.env.PATH = (process.env.PATH ?? '')
  .split(delimiter)
  .filter((folder) => !installed(folder))
  .join(delimiter);

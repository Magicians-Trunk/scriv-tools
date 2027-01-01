/**
 * No CLI a test starts waits for the disk itself, as no test does (see `no-disk-waits.ts`): given
 * to `node --import` ahead of the CLI, it makes a file or folder a save syncs count as synced at
 * once. A save's syncs can take seconds on an external disk other runs are writing to.
 */
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';

fs.fsyncSync = () => {};
syncBuiltinESMExports();

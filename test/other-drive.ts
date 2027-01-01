/**
 * A second disk in memory, for a test that reads a file from another drive than its project's. A
 * test file puts it under the first one, in the place of `node:fs` and `node:fs/promises`:
 *
 *   nodeFs(driveFs(await real()))
 */
import { MemoryDisk } from '@magicians/test-utils/memory-disk';

/** The made-up folder where the system shows the other drive, with a space in its name. */
export const OTHER_DRIVE = '/Volumes/Other Drive';

const drive = new MemoryDisk(OTHER_DRIVE);

/** `node:fs`, with each call in {@link OTHER_DRIVE} answered by the second disk. */
export const driveFs = (real: typeof import('node:fs')) => drive.sync(real);

/** `node:fs/promises`, with each call in {@link OTHER_DRIVE} answered by the second disk. */
export const drivePromises = (real: typeof import('node:fs/promises')) => drive.promises(real);

/**
 * The made-up folder of a fixture project in memory. It imports no module of the library's, so a
 * test file can load it while it mocks one.
 */
import * as path from 'node:path';

/** The made-up folder that holds a test's files in memory, a fixture project's among them. */
export const MEMORY_FOLDER = path.join(path.sep, 'memory');

/** The made-up `.scriv` folder that holds a fixture project in memory. */
export const FIXTURE_FOLDER = path.join(MEMORY_FOLDER, 'Fixture.scriv');

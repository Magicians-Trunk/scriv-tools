/**
 * No test waits for the disk itself: a file or folder a save syncs counts as synced at once. What
 * a sync is for, a save that lasts through a power cut, is nothing a test can see, and waiting for
 * it is most of the time a save takes. A test of the syncing itself puts its own stand-in over
 * the system's calls, which takes the place of this one.
 */
import { vi } from 'vite-plus/test';

vi.mock('node:fs', async (original) => {
  const real = await original<typeof import('node:fs')>();
  return { ...real, fsyncSync: () => {} };
});

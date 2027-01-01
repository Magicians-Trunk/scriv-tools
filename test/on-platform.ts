/** A test run as on another system, as `process.platform` names it. */

/** Runs `run` as on `platform`, and puts the real one back after, whatever `run` did. */
export async function onPlatform<T>(platform: NodeJS.Platform, run: () => T): Promise<Awaited<T>> {
  const real = Object.getOwnPropertyDescriptor(process, 'platform')!;
  Object.defineProperty(process, 'platform', { value: platform });
  try {
    return await run();
  } finally {
    Object.defineProperty(process, 'platform', real);
  }
}

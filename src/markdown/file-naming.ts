/** The name of a file in what stops the work on it. */

/** Runs the work on one file, and names the file in what stops it. */
export function naming<Made>(file: string, work: () => Made): Made {
  try {
    return work();
  } catch (failed) {
    const why = failed instanceof Error ? failed.message : String(failed);
    throw new Error(`${file}: ${why}`, { cause: failed });
  }
}

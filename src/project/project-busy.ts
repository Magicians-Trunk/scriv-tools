/** The stop of a write to a project that another process writes. */

/** Another process still wrote a project after some seconds, so the write to it did not start. */
export class ProjectBusyError extends Error {
  /** The project's `.scriv` folder. */
  readonly project: string;
  /** The process that has the project. None where the system does not say. */
  readonly pid: number | undefined;
  /** What the same work wrote elsewhere before it stopped. */
  readonly written: readonly string[];

  /**
   * @param project - The project's `.scriv` folder.
   * @param pid - The process that has it, if the system says.
   * @param written - What the same work wrote elsewhere before.
   */
  constructor(project: string, pid?: number, written: readonly string[] = []) {
    const who = pid === undefined ? 'Another program' : `Another program, process ${pid},`;
    const left =
      written.length === 0
        ? 'so nothing was written.'
        : `so this did not change it. It wrote these before: ${written.join(', ')}.`;
    super(`${who} writes ${project} now, ${left} Wait until it is done, then try again.`);
    this.name = 'ProjectBusyError';
    this.project = project;
    this.pid = pid;
    this.written = written;
  }
}

/**
 * Does a step of work that wrote something before, so that a stop at a busy project says what.
 *
 * @param written - What the work wrote before this step.
 * @param step - The step.
 * @returns What the step gives.
 * @throws {@link ProjectBusyError} With all that was written, where the step stops at a busy project.
 */
export async function afterWriting<T>(
  written: readonly string[],
  step: () => Promise<T>,
): Promise<T> {
  try {
    return await step();
  } catch (failed) {
    if (failed instanceof ProjectBusyError) {
      throw new ProjectBusyError(failed.project, failed.pid, [...written, ...failed.written]);
    }
    throw failed;
  }
}

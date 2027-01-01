/** A browser has no other process that writes a project, so there the work goes on at once. */
import type * as Lock from './project-lock.ts';

/** Does the work: a browser reaches no disk that another process writes. */
export const holdProjects: typeof Lock.holdProjects = (_dirs, work) => work();

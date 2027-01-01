/** A project over a copy of its files, for a save that must write nothing back. */
import type { Project } from './project.ts';

/**
 * A project over a copy of its files in memory. A save of it writes nothing to the file system that the
 * project came from.
 */
export function copyInMemory(project: Project): Project {
  const { fileSystem: _, ...held } = project;
  return { ...held, files: project.files.copy() };
}

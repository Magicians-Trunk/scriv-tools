import { writeScrivx } from '../src/project/scrivx.ts';
import type { Scrivx } from '../src/project/scrivx.ts';

/**
 * A project file as Scrivener writes it on a machine, naming `device` as the machine it was saved
 * on.
 *
 * @param project - The project file's model.
 * @param device - The machine it names.
 * @returns The file's text.
 */
export const writtenOn = (project: Scrivx, device: string): string =>
  writeScrivx({ ...project, device });

/** The machine a test makes its projects on, by the name Scrivener gives it. */
export const MACHINE = 'Adas-MacBook-Pro';

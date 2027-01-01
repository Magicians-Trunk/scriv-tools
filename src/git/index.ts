/**
 * `scriv-tools/git`: the setup of a git repository for Scrivener projects, as `scriv-tools git
 * setup` makes it, and the files that moved in a repository since its last commit. It runs on Node
 * alone.
 */
export { NotARepositoryError, setUpGit } from './merge-rules.ts';
export type { GitSetupOptions, KeyFailure, SetupWritten } from './merge-rules.ts';
export { driverMissing, gitSetupNeeds } from './setup-needs.ts';
export type { DriverProblem, GitSetupNeeds, SetupDifference, SetupFile } from './setup-needs.ts';
export { isProjectTop } from './rule-standings.ts';
export { INSTALL_DRIVER } from './driver-program.ts';
export type { DriverKey } from './setup-rules.ts';
export type { IgnoreRule, SetupTool } from './ignore-rules.ts';
export { pageTitles } from './page-conflict.ts';
export { movedFiles, movedSinceCommit } from './moved-files.ts';
export type { MovedFiles } from './moved-files.ts';
export type { MovedFilesSettings } from './moved-files-settings.ts';
export { movedFilesSettings } from './moved-files-settings.ts';
export type { FileCopies, FileMove } from './file-likeness.ts';
export { NoRepositoryError } from '../project/project-path.ts';

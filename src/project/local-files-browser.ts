/** A browser has no disk to fall back on: a project there opens from the files its caller gives. */
import type { FileCalls } from '@magicians/filesystem/file-calls';
import type * as Local from './local-files.ts';

function refuse(): never {
  throw new Error('A browser has no disk: open the project with its files.');
}

/** Refuses: a browser has no disk to write a file to. */
export const writeFileWhole: (
  file: string,
  content: string | Uint8Array,
  temporary?: string,
) => void = refuse;

/** Refuses: a browser has no machine name, so the caller names the device a new project says. */
export const machineDevice: typeof Local.machineDevice = async () => {
  throw new Error('A browser has no machine name: name the device a new project says.');
};

/** Refuses, as a promise. */
const refuseLater = async (): Promise<never> => refuse();

/** A browser has no disk: each call refuses, so a project opens from the file system its caller gives. */
export const diskCalls: FileCalls = {
  readFile: refuseLater,
  writeFile: refuseLater,
  appendFile: refuseLater,
  readdir: refuseLater,
  stat: refuseLater,
  lstat: refuseLater,
  realpath: refuseLater,
  mkdir: refuseLater,
  rename: refuseLater,
  rm: refuseLater,
  rmdir: refuseLater,
  unlink: refuseLater,
  open: refuseLater,
  copyFile: refuseLater,
  access: refuseLater,
  readlink: refuseLater,
  symlink: refuseLater,
  chmod: refuseLater,
  constants: { COPYFILE_EXCL: 1 },
};

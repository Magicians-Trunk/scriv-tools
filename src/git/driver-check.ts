/**
 * The check of the merge and diff drivers a repository's git config names: each driver's line read as a
 * shell reads it, its scriv-tools command looked up, and the driver run as git runs it.
 */
import { randomUUID } from 'node:crypto';
import { basename, join } from 'node:path';
import type { CommandDef } from 'citty';
import { resolve as resolveCommand } from '@magicians/command-line/commands';
import type { Repository } from '@magicians/git-repository';
import { readConfig } from '@magicians/git-repository/config';
import type { GitConfig } from '@magicians/git-repository/config';
import { runDriver } from './git-cli.ts';
import { driverProgram } from './driver-program.ts';
import { quoted } from './shell-quote.ts';
import { diffKeys, DRIVER_STOP, driverKeys } from './setup-rules.ts';

/**
 * One driver that runs scriv-tools, and a file it takes: one that a merge driver merges cleanly
 * when all three sides are the same.
 */
export interface DriverSample {
  /** The name of the driver, as the attribute gives it. */
  driver: string;
  /** The key of the git config that holds the driver's line. */
  key: string;
  /** The file's path in a repository, given as `%P` to a merge driver. */
  path: string;
  text: string;
  /** Whether git adds the file to the end of the line, as it does for a `textconv` line. */
  addsFile?: true;
}

/** The merge drivers that run scriv-tools. */
export const mergeSamples: readonly DriverSample[] = [
  {
    driver: 'scrivx',
    key: 'merge.scrivx.driver',
    path: 'a.scriv/a.scrivx',
    text: '<?xml version="1.0" encoding="UTF-8"?>\n<ScrivenerProject Version="2.0"><Binder/></ScrivenerProject>\n',
  },
  {
    driver: 'scriv-checksums',
    key: 'merge.scriv-checksums.driver',
    path: 'a.scriv/Files/Data/docs.checksum',
    text: 'a/content.rtf=1\n',
  },
  {
    driver: 'scriv-page',
    key: 'merge.scriv-page.driver',
    path: 'a.scriv/Files/Data/A/content.rtf',
    text: '{\\rtf1\\ansi one}\n',
  },
  {
    driver: 'scriv-styles',
    key: 'merge.scriv-styles.driver',
    path: 'a.scriv/Files/styles.xml',
    text: '<?xml version="1.0" encoding="UTF-8"?>\n<Styles/>\n',
  },
];

/** The diff driver, which runs scriv-tools. */
export const diffSample: DriverSample = {
  driver: 'scriv',
  key: 'diff.scriv.textconv',
  path: 'a.scriv/Files/Data/A/content.rtf',
  text: '{\\rtf1\\ansi one}\n',
  addsFile: true,
};

/** Whether one driver git would run works. */
export type DriverCheck =
  | { key: string; state: 'ready'; command: string }
  | { key: string; state: 'not set' }
  /** It runs scriv-tools, with a command that this scriv-tools does not have. */
  | { key: string; state: 'unknown'; command: string }
  /** It is not the line that `git setup` writes, so the check does not run it. */
  | { key: string; state: 'other'; command: string }
  /** Its line is not one the check can read as words, so the check does not run it. */
  | { key: string; state: 'unreadable'; command: string }
  | { key: string; state: 'fails'; command: string; reason: string };

/**
 * One piece of a shell's command line: a single-quoted part, a double-quoted part, a character
 * after a backslash, a run of plain characters, or the blanks between words. A plain character is
 * one that the shell gives no meaning: no quote, operator, variable, pattern or comment.
 */
const LINE_PIECE =
  /'(?<single>[^']*)'|"(?<double>(?:[^"\\$`]|\\[^\n])*)"|\\(?<escaped>[^\n])|(?<plain>[^\s'"\\;&|<>()$`*?[\]#~{}]+)|(?<blank>[ \t]+)/y;

/** A backslash inside double quotes, before one of the characters that it keeps as they are. */
const DOUBLE_QUOTED_ESCAPE = /\\(["\\$`])/g;

/** A variable a shell sets for the command after it: a name, then `=`, with no quote before it. */
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;

/** The shell's commands that run the program after them, which the check would not look up. */
const RUNNERS = new Set(['exec', 'command', 'env']);

/**
 * The words of a driver's line, as a shell splits a command and its arguments: blanks part them,
 * and quotes and a backslash keep what they hold in one word. None for a line that is more than a
 * command and its words, such as one with a pipe, a variable, a pattern or a quote left open, or
 * one that sets a variable or runs `exec`, `command` or `env` before its program.
 */
function driverWords(line: string): string[] | undefined {
  const words: string[] = [];
  let word: string | undefined;
  LINE_PIECE.lastIndex = 0;
  while (LINE_PIECE.lastIndex < line.length) {
    const piece = LINE_PIECE.exec(line)?.groups;
    if (piece === undefined) {
      return undefined;
    }
    if (piece.blank !== undefined) {
      if (word !== undefined) {
        words.push(word);
      }
      word = undefined;
      continue;
    }
    if (words.length === 0 && word === undefined && ASSIGNMENT.test(piece.plain ?? '')) {
      return undefined;
    }
    const double = piece.double?.replace(DOUBLE_QUOTED_ESCAPE, '$1');
    word = (word ?? '') + (piece.single ?? double ?? piece.escaped ?? piece.plain!);
  }
  if (word !== undefined) {
    words.push(word);
  }
  return RUNNERS.has(words[0]!) ? undefined : words;
}

/** A driver's line without the end that `git setup` gives it, which stops a merge. */
const withoutStop = (line: string): string =>
  line.endsWith(DRIVER_STOP) ? line.slice(0, -DRIVER_STOP.length) : line;

/**
 * The line that `git setup` writes for a driver. A git config can come with a folder from anyone, and
 * its line can name any program, or a file for scriv-tools to write over. A line with the same words can
 * still differ in its quotes, and a path that git puts between those can then run as a command.
 */
const ownLine = (key: string): string =>
  withoutStop([...driverKeys(), ...diffKeys()].find((each) => each.key === key)!.value);

/**
 * Whether the words after the program name a command that `commandLine` has.
 */
async function namesOwnCommand(
  words: readonly string[],
  commandLine: CommandDef,
): Promise<boolean> {
  let command = commandLine;
  for (const word of words) {
    const next = command.subCommands && (await resolveCommand(command.subCommands))[word];
    if (!next) {
      break;
    }
    command = await resolveCommand(next);
  }
  return command.run !== undefined;
}

/**
 * Runs one driver as git would, on its sample in `folder`, once its line is the one that `git setup`
 * writes, and this scriv-tools has its command. It runs no other line.
 */
async function checkDriver(
  repository: Repository,
  config: GitConfig,
  folder: string,
  sample: DriverSample,
  commandLine: CommandDef,
): Promise<DriverCheck> {
  const { key } = sample;
  const line = config.get(key);
  if (line === undefined) {
    return { key, state: 'not set' };
  }
  const configured = withoutStop(line);
  const words = driverWords(configured);
  if (words === undefined) {
    return { key, state: 'unreadable', command: configured };
  }
  const [program, ...rest] = words;
  if (program === driverProgram && !(await namesOwnCommand(rest, commandLine))) {
    return { key, state: 'unknown', command: configured };
  }
  const own = ownLine(key);
  if (configured !== own) {
    return { key, state: 'other', command: configured };
  }
  if (sample.addsFile) {
    const file = join(folder, basename(sample.path));
    await repository.fs.promises.writeFile(file, sample.text);
    return checkRun(repository, key, own, `${own} ${quoted(file)}`);
  }
  const files = { '%O': 'base', '%A': 'ours', '%B': 'theirs' };
  const paths = new Map([['%P', sample.path]]);
  for (const [placeholder, name] of Object.entries(files)) {
    const file = join(folder, `${sample.driver}-${name}`);
    await repository.fs.promises.writeFile(file, sample.text);
    paths.set(placeholder, file);
  }
  // One pass, since the path of a folder can hold a placeholder of its own.
  const command = own.replaceAll(/%[OABP]/g, (placeholder) => quoted(paths.get(placeholder)!));
  return checkRun(repository, key, own, command);
}

/** Runs `command`, the line `own` of `key` with its files, and says whether it worked. */
async function checkRun(
  repository: Repository,
  key: string,
  own: string,
  command: string,
): Promise<DriverCheck> {
  const ran = await runDriver(repository.top, command);
  if (ran.ok) {
    return { key, state: 'ready', command: own };
  }
  return { key, state: 'fails', command: own, reason: ran.err || ran.out };
}

/**
 * Runs each driver of `samples`, as git would, on files of its kind: three identical ones for a
 * merge driver, and one for the diff driver. The files are in a folder of the repository's shared git folder, which it removes after. A driver works
 * when the `scriv-tools` it runs is there and has its command.
 *
 * @param repository - The repository, whose config names the drivers.
 * @param commandLine - The scriv-tools command line, whose commands a driver must name.
 * @param samples - The drivers to run, each with its file. The merge drivers by default.
 */
export async function checkDrivers(
  repository: Repository,
  commandLine: CommandDef,
  samples: readonly DriverSample[] = mergeSamples,
): Promise<DriverCheck[]> {
  const calls = repository.fs.promises;
  const folder = join(repository.common, `scriv-driver-check-${randomUUID()}`);
  await calls.mkdir(folder);
  try {
    const checks: DriverCheck[] = [];
    const config = await readConfig(repository);
    for (const sample of samples) {
      checks.push(await checkDriver(repository, config, folder, sample, commandLine));
    }
    return checks;
  } finally {
    const left: string[] = await calls.readdir(folder);
    for (const name of left) {
      await calls.unlink(join(folder, name));
    }
    await calls.rmdir(folder);
  }
}

/** Whether every driver ran. */
export const driversReady = (checks: readonly DriverCheck[]): boolean =>
  checks.every(({ state }) => state === 'ready');

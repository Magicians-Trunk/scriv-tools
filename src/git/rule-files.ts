/**
 * git's rule files as they apply to one path: the `.gitattributes` or `.gitignore` in each folder
 * on its way, from the worktree or from a commit, and the git folder's own file of each kind. Their
 * lines are read as git reads them, and matched as git matches them.
 */
import { nameMatcher } from '../compile/name-pattern.ts';
import { readBlob } from 'isomorphic-git';
import { join, posix, relative } from 'node:path';
import { at } from '@magicians/git-repository';
import type { Repository } from '@magicians/git-repository';

/** One line of a rule file, with where it is. */
export interface RuleLine {
  /** The file, from the worktree's top, such as `.gitignore` or `.git/info/exclude`. */
  file: string;
  /** The line's number in the file, from 1. */
  number: number;
  /** The line as the file holds it. */
  text: string;
  /** The folder the file is in, from the top, whose paths its patterns match: `''` for the top. */
  folder: string;
}

/** The kinds of rule file: the name in each folder, and the name in the git folder's `info`. */
export const RULE_FILES = {
  attributes: { name: '.gitattributes', info: 'attributes' },
  ignore: { name: '.gitignore', info: 'exclude' },
} as const;

type RuleKind = keyof typeof RULE_FILES;

/**
 * Whether a file of the worktree is a link. Git reads no rules through one, and a write through it can
 * land outside the repository.
 */
export const isLink = ({ fs, top }: Repository, path: string): Promise<boolean> =>
  fs.promises.lstat(join(top, path)).then(
    (stats: { isSymbolicLink: () => boolean }) => stats.isSymbolicLink(),
    () => false,
  );

/** The text of the file at `path` from the top, in the worktree or in `commit`, or none. */
async function textOf(repository: Repository, path: string, commit?: string) {
  if (commit === undefined) {
    if (await isLink(repository, path)) {
      return undefined;
    }
    const read: string | undefined = await repository.fs.promises
      .readFile(join(repository.top, path), 'utf8')
      .catch(() => undefined);
    return read;
  }
  const blob = await readBlob({ ...at(repository), oid: commit, filepath: path }).catch(
    () => undefined,
  );
  return blob && new TextDecoder().decode(blob.blob);
}

/** The lines of a rule file that hold a rule: none blank, and no comment. */
function ruleLines(file: string, folder: string, text: string): RuleLine[] {
  return text.split('\n').flatMap((line, index) => {
    const rule = line.replace(/\r$/, '');
    if (rule.trim() === '' || rule.startsWith('#')) {
      return [];
    }
    return [{ file, number: index + 1, text: rule, folder }];
  });
}

/** The folders on the way to `path`, from the top: `''`, then each one deeper. */
function foldersTo(path: string): string[] {
  const parts = path.split('/').slice(0, -1);
  return ['', ...parts.map((_, index) => parts.slice(0, index + 1).join('/'))];
}

/**
 * The lines of each `kind` file on the way to `path`, the top's first, from the worktree or from
 * `commit`, then those of the git folder's own file of that kind.
 */
export async function linesFor(
  repository: Repository,
  kind: RuleKind,
  path: string,
  commit?: string,
): Promise<{ folders: RuleLine[]; info: RuleLine[] }> {
  const { name, info } = RULE_FILES[kind];
  const folders: RuleLine[] = [];
  for (const folder of foldersTo(path)) {
    const file = folder === '' ? name : `${folder}/${name}`;
    const text = await textOf(repository, file, commit);
    if (text !== undefined) {
      folders.push(...ruleLines(file, folder, text));
    }
  }
  const infoFile = join(repository.common, 'info', info);
  const infoText = await repository.fs.promises.readFile(infoFile, 'utf8').catch(() => undefined);
  const shown = relative(repository.top, infoFile);
  return { folders, info: infoText === undefined ? [] : ruleLines(shown, '', infoText) };
}

/** `path` from `folder`, both from the top. */
export const pathFrom = (folder: string, path: string) =>
  folder === '' ? path : posix.relative(folder, path);

/**
 * Whether a `.gitattributes` pattern matches `path`, from the pattern's folder. A pattern with no
 * slash matches the name at any depth, and one with a slash matches from the folder. A pattern
 * that ends in a slash matches only folders, so it gives no file an attribute.
 */
export function attributePatternMatches(pattern: string, path: string): boolean {
  if (pattern.endsWith('/')) {
    return false;
  }
  const anchored = pattern.startsWith('/') ? pattern.slice(1) : pattern;
  const matches = nameMatcher([anchored], { dot: true });
  return anchored.includes('/') || pattern.startsWith('/')
    ? matches(path)
    : matches(posix.basename(path));
}

/** The pattern of a `.gitattributes` line, and the attributes it gives. */
export function lineParts(text: string): { pattern: string; given: string[] } {
  const [pattern = '', ...given] = text.split(/\s+/).filter((part) => part !== '');
  return { pattern, given };
}

/**
 * Whether one of a `.gitattributes` line's attributes is about `attribute`: sets it, unsets it,
 * gives it a value, or leaves it unspecified.
 */
export const isAbout = (given: string, attribute: string): boolean =>
  [attribute, `-${attribute}`, `!${attribute}`].includes(given) ||
  given.startsWith(`${attribute}=`);

/** What git's own macro `binary` gives. */
const BINARY = ['-diff', '-merge', '-text'];

/** The attributes of `line` that are about `attribute`, when its pattern matches `path`. */
function givenTo(line: RuleLine, attribute: string, path: string): string[] {
  const { pattern, given } = lineParts(line.text);
  if (!attributePatternMatches(pattern, pathFrom(line.folder, path))) {
    return [];
  }
  return given
    .flatMap((one) => (one === 'binary' ? BINARY : [one]))
    .filter((one) => isAbout(one, attribute));
}

/**
 * The value of `attribute` that the lines give `path`: `set`, `unset`, its value, or `unspecified`.
 * A later line wins over an earlier one.
 */
export function attributeValue(lines: readonly RuleLine[], attribute: string, path: string) {
  let value = 'unspecified';
  for (const line of lines) {
    for (const one of givenTo(line, attribute, path)) {
      if (one === attribute) {
        value = 'set';
      } else if (one === `-${attribute}`) {
        value = 'unset';
      } else if (one === `!${attribute}`) {
        value = 'unspecified';
      } else {
        value = one.slice(attribute.length + 1);
      }
    }
  }
  return value;
}

/**
 * The line that `attribute`'s value for `path` comes from: the last that is about it.
 *
 * @param lines - The rule lines, in the order git reads them.
 * @param attribute - The attribute.
 * @param path - The path, from the top.
 * @returns The line, or none where no line is about the attribute for the path.
 */
export const attributeLine = (
  lines: readonly RuleLine[],
  attribute: string,
  path: string,
): RuleLine | undefined => lines.findLast((line) => givenTo(line, attribute, path).length > 0);

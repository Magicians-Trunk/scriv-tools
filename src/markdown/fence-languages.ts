/**
 * A code block's language, kept as a paragraph style of its own beside the project's code block
 * style: `Code Block ts` beside `Code Block`. A compile format matches a project's style by name
 * alone. So each of the project's own formats that has a style for code blocks gets one for the
 * language too. That style writes the language right after its fence. A format whose code block is
 * MultiMarkdown's code blocks style writes a tab indent, with no fence for a language to follow. So
 * the CLI refuses it. For a format whose code block is both fenced and that style, the language's
 * style gets the fence and the language but not the tab. That style is one per format, and a tab
 * before a fence would make Markdown read an indented code block that holds a literal fence.
 */
import { formatFiles, readFormatFile } from '../compile/compile-format.ts';
import type { FoundFormat } from '../compile/compile-format.ts';
import { readFormatDesign } from '../compile/format-design.ts';
import type { StyleDesign } from '../compile/format-design.ts';
import { lastUsedFormat } from '../compile/format-request.ts';
import { freeId } from '../project/project-ids.ts';
import type { Project } from '../project/project.ts';
import type { ProjectStyle } from '../project/project-styles.ts';
import { unreadList } from '../xml/xml-codec.ts';
import { XmlFormatError } from '../xml/xml.ts';
import { addHeldFormats } from './held-formats.ts';
import type { Code } from 'mdast';
import { codeShape, fenceLineStyle, fenceWords } from './fence-words.ts';
import type { BlockShape, StyleRoles } from './style-mapping.ts';

/**
 * The characters a language may have: an ASCII letter, A-Z or a-z, an ASCII digit, 0-9, `+`, `-`,
 * `_`, `.` or `#`. Its name becomes a style's, in Scrivener's menus and a compile prefix, so a
 * letter or digit is one of those alone: `é` is not, nor `e` with a mark on it, nor `٣`.
 */
const LANGUAGE = /^[A-Za-z0-9+\-_.#]*$/;

/** Whether a language has only the characters a language may have. */
export const isLanguage = (language: string) => LANGUAGE.test(language);

/** A fence's characters: three backticks or more, or three tildes or more. */
export const FENCE_CHARACTERS = '(`{3,}|~{3,})';

/**
 * A fence's characters, alone on a line of a format style's prefix, which they end with a line
 * break. The compile writes a prefix right at the start of the styled text. So a fence with no line
 * break after it has the code on its line.
 */
export const FENCE = new RegExp(`^${FENCE_CHARACTERS}\\n`, 'm');

/**
 * Whether a code blocks style with this prefix takes no tab, as its fence is on a line of its own. A
 * tab before that line would make Markdown read the fence as code.
 */
export const hasFenceLine = (prefix: string): boolean => FENCE.test(prefix);

/** A fence's characters alone on the last line of a prefix: the code would go on its line. */
const BARE_FENCE = new RegExp(`(?:^|\\n)${FENCE_CHARACTERS}$`);

/** Whether a style's prefix opens a code fence: one alone on a line, with a line break or not. */
export const opensFence = (prefix: string) => FENCE.test(prefix) || BARE_FENCE.test(prefix);

/** The paragraph style that keeps code in a language. */
export const languageStyle = (roles: StyleRoles, language: string) => `${roles.code} ${language}`;

/** The language a paragraph style's name holds, if it holds one, whatever the style is. */
export function styleLanguage(
  style: string | undefined,
  roles: Pick<StyleRoles, 'code'>,
): string | undefined {
  const start = `${roles.code} `;
  if (!style?.startsWith(start)) {
    return undefined;
  }
  const language = style.slice(start.length);
  return language !== '' && isLanguage(language) ? language : undefined;
}

/**
 * Whether a style's name is one for code whose fence says something: a language, or the words of the
 * first line.
 */
export const isFencedName = (style: string, roles: Pick<StyleRoles, 'code'>): boolean =>
  style === fenceLineStyle(roles) || styleLanguage(style, roles) !== undefined;

/**
 * Whether a project style named for a language is one to keep code in that language. Such a style
 * has no shortcut, and takes itself as its next style. It is of its style for code blocks' type, as
 * the style an import makes for a language is. The check does not compare its look, so a new look
 * for the code block style leaves it one. The name is all a compile goes by, and the compile writes
 * what a format's prefix says. So a name alone would give a fence to any style so named, "Code
 * Block Wide" too. A project style the format does not list keeps its own formatting, so one that
 * fails this stays a styled paragraph. "This Style" as its next style is what code blocks are for.
 */
const keepsLanguage = (style: ProjectStyle, code: ProjectStyle | undefined) =>
  style.shortcut === undefined && style.next === style.id && style.type === code?.type;

/**
 * The project's styles whose names hold a language, or say that the first line is what the fence
 * says, each with whether it keeps such code. A name it does not list is a style the project does not have.
 */
export function languageStyles(
  styles: ProjectStyle[],
  roles: Pick<StyleRoles, 'code'>,
): Record<string, boolean> {
  const code = styles.find(({ name }) => name === roles.code);
  return Object.fromEntries(
    styles
      .filter(({ name }) => isFencedName(name, roles))
      .map((style) => [style.name, keepsLanguage(style, code)]),
  );
}

/** The language a paragraph style keeps code in, if it is a style for one. */
export const fencedLanguage = (style: string | undefined, roles: StyleRoles) =>
  style !== undefined && roles.languages[style] === true ? styleLanguage(style, roles) : undefined;

/** Whether a paragraph style is one for code whose fence says a language or more. */
export const isFencedStyle = (style: string | undefined, roles: StyleRoles): boolean =>
  style !== undefined && roles.languages[style] === true;

/** Whether a paragraph style is one for code whose first line is what its fence says. */
export const hasFenceWords = (style: string | undefined, roles: StyleRoles): boolean =>
  style === fenceLineStyle(roles) && isFencedStyle(style, roles);

/** What a code block's fence says, where a project holds it as the first line of the block. */
export const fenceLineOf = (code: Pick<Code, 'lang' | 'meta'>): string | undefined =>
  codeShape(code, isLanguage).fenceLine ? fenceWords(code) : undefined;

/**
 * What stops the CLI from keeping what a code fence says, if anything: a project style of the name
 * that such code takes that is not one for it.
 */
export function fenceRefusal(name: string, says: string, roles: StyleRoles): string | undefined {
  if (roles.languages[name] !== false) {
    return undefined;
  }
  return `Its code fence is tagged "${says}", and the project's "${name}" style is not one for code in it. A style for code has no shortcut, takes itself as its next style and is of "${roles.code}"'s type. Take the tag off the fence to import its code without it.`;
}

/**
 * Why two code fences in one language, or both in none, cannot follow one another. A project keeps
 * their lines as paragraphs of one style. A compile format writes a style's prefix at the start of
 * its run of text and its suffix at the very end. So it writes one fence for them. So the two would
 * become one.
 */
export const joinedFences = ({ language, fenceLine }: Extract<BlockShape, { kind: 'code' }>) =>
  `Two of its code fences ${fenceLine ? 'with words after their language' : language === undefined ? 'with no language' : `tagged "${language}"`} come one right after the other. A project keeps their lines in one style, so they would compile as one fence. Join them into one, or put a paragraph between them.`;

/** What it takes off the fence to go on. */
const TAKE_OFF = 'take the language off the fence to import its code without it.';

/** A format with a style for code blocks, its design, and the place of its fence in that style. */
export interface FencedFormat {
  found: FoundFormat;
  styles: StyleDesign[];
  code: StyleDesign;
  fenceEnd: number;
}

/** Why no language can follow a format's code block fence, and what an import says of it. */
interface NoFence {
  /** What in the format stops a language. */
  reason: string;
  /** The reason, with what to change for an import to go on. */
  refusal: string;
}

/** A reason that the format's fence takes no language: an import takes the language off. */
const takeOff = (reason: string): NoFence => ({ reason, refusal: `${reason}: ${TAKE_OFF}` });

/** A project format's style for code blocks with a fence, or why a language cannot follow it. */
function fencedFormat(found: FoundFormat, roles: StyleRoles): FencedFormat | NoFence | undefined {
  const design = readFormatDesign(found);
  const code = design.styles.find(({ name }) => name === roles.code);
  if (!code) {
    return undefined;
  }
  const fence = FENCE.exec(code.prefix);
  const indent = design.codeBlockStyle === code.id;
  const name = `The compile format "${found.name}"`;
  const bare = fence ? undefined : BARE_FENCE.exec(code.prefix)?.[1];
  if (bare !== undefined) {
    return noLineBreak(name, bare, code, roles);
  }
  if (indent && !fence) {
    return takeOff(
      `${name} indents its "${roles.code}" by a tab, as its code blocks style, with no fence for a language to follow`,
    );
  }
  if (!fence) {
    return takeOff(
      `${name} writes no fence on a line of its own before its "${roles.code}" for a language to follow`,
    );
  }
  return { found, styles: design.styles, code, fenceEnd: fence.index + fence[1]!.length };
}

/**
 * Why a language cannot go after a fence with no line break after it, and what to change in the
 * format so it can: a line break after the fence in the prefix, and one before it in the suffix
 * when the suffix has none. scriv-tools adds no line breaks of its own.
 */
function noLineBreak(name: string, fence: string, code: StyleDesign, roles: StyleRoles): NoFence {
  const suffix = code.suffix.includes(`\n${fence}`)
    ? ''
    : `, and one before ${fence} in its suffix`;
  const reason = `${name}: its "${roles.code}" prefix has no line break after the fence, so no language can follow it`;
  return {
    reason,
    refusal: `${reason}. In the compile format, add a line break after ${fence} in the "${roles.code}" style's prefix${suffix}.`,
  };
}

/** Whether a format's style for code blocks takes a language after its fence. */
const isFenced = (format: FencedFormat | NoFence | undefined): format is FencedFormat =>
  format !== undefined && 'found' in format;

/** The languages' styles among these that a format's styles do not have, each once. */
const unheld = (styles: StyleDesign[], names: string[], roles: StyleRoles) =>
  [...new Set(names)].filter(
    (name) => isFencedName(name, roles) && !styles.some((style) => style.name === name),
  );

/**
 * Why the CLI cannot give a format the styles of these languages that it does not have, if it
 * cannot: the format holds what scriv-tools does not know, which a write of it would lose.
 */
function unwritable(
  { found, styles }: FencedFormat,
  names: string[],
  roles: StyleRoles,
): NoFence | undefined {
  const held = unreadList(found.unsupported);
  if (held.length === 0 || unheld(styles, names, roles).length === 0) {
    return undefined;
  }
  return takeOff(
    `The compile format "${found.name}" holds ${held.join(', ')}, which scriv-tools does not know. A write of the format would lose it, so scriv-tools cannot give it a language's style`,
  );
}

/**
 * Whether a compile format of the project is the one that the project compiles with. A format whose
 * file does not read has no ID.
 */
export type IsUsed = (
  found: Pick<FoundFormat, 'file'> & Partial<Pick<FoundFormat, 'id'>>,
) => boolean;

/** The format that the project last compiled with. Each one could be it where the project names none. */
export function isLastUsed(project: Pick<Project, 'compileSettings'>): IsUsed {
  const last = lastUsedFormat(project);
  return ({ id }) => last === undefined || id === last.id;
}

/** The project's formats, and what is wrong with the file of each one that does not read. */
export interface ReadFormats {
  read: FoundFormat[];
  damaged: string[];
}

/**
 * Reads the project's formats. A file that is no compile format stops only where it is the format
 * that the project compiles with, or where it may be, since no other one is.
 */
export async function readFormats(project: Project, isUsed: IsUsed): Promise<ReadFormats> {
  const read: FoundFormat[] = [];
  const damaged: { file: string; error: XmlFormatError }[] = [];
  for (const file of await formatFiles(project)) {
    try {
      read.push(await readFormatFile(file, project.files.promises));
    } catch (error) {
      if (!(error instanceof XmlFormatError)) {
        throw error;
      }
      damaged.push({ file, error });
    }
  }
  const isElsewhere = read.some(isUsed);
  const stop = damaged.find(({ file }) => !isElsewhere || isUsed({ file }));
  if (stop) {
    throw stop.error;
  }
  return { read, damaged: damaged.map(({ error }) => error.message) };
}

/**
 * Why a format cannot take the styles of these languages, if it cannot: no language can follow the
 * fence of its code blocks, or it lacks a language's style and the CLI cannot write it.
 */
function takesNone(found: FoundFormat, names: string[], roles: StyleRoles): NoFence | undefined {
  const format = fencedFormat(found, roles);
  return isFenced(format) ? unwritable(format, names, roles) : format;
}

/**
 * Why the CLI cannot make the styles of these languages, if it cannot: a format of the project
 * cannot take them. Only the format that the project compiles with stops them. The CLI knows this
 * before it makes any edit.
 */
export async function noLanguages(
  project: Project,
  roles: StyleRoles,
  names: string[],
  isUsed: IsUsed,
): Promise<NoFence | undefined> {
  const { read } = await readFormats(project, isUsed);
  return read
    .filter(isUsed)
    .map((found) => takesNone(found, names, roles))
    .find((refused) => refused !== undefined);
}

/** Why code gets no fence from a format that has no style for code blocks, and what to do. */
export const noCodeStyle = (format: string, roles: Pick<StyleRoles, 'code'>): string =>
  takeOff(
    `The compile format "${format}" has no "${roles.code}" style, so it writes no fence for a language to follow`,
  ).refusal;

/** The names of styles, each in quotes. */
const quoted = (names: string[]) => names.map((name) => `"${name}"`).join(', ');

/** What a person must know of a format that takes no style for these languages, as it lacks them. */
function withoutStyles(reason: string, left: string[]): string {
  const styles = quoted(left);
  return `${reason}. So it has no ${styles}, and code in ${left.length === 1 ? 'that style' : 'those styles'} compiles with no fence.`;
}

/**
 * What to know of each of the project's formats that cannot take a style for each of these
 * languages, and that lacks one, or whose file does not read: it keeps what it has.
 */
export async function formatsWithout(
  project: Project,
  roles: StyleRoles,
  names: string[],
  isUsed: IsUsed,
): Promise<string[]> {
  const { read, damaged } = await readFormats(project, isUsed);
  const said = damaged.map(
    (wrong) => `${wrong} So it takes no ${quoted(names)} style${names.length === 1 ? '' : 's'}.`,
  );
  for (const found of read) {
    const refused = takesNone(found, names, roles);
    const left = refused ? unheld(readFormatDesign(found).styles, names, roles) : [];
    if (refused && left.length > 0) {
      said.push(withoutStyles(refused.reason, left));
    }
  }
  return said;
}

/**
 * The project's own formats that can take a style for each of these languages: each with a fence a
 * language can follow, which the CLI can write. A language's style the project already has goes
 * to these, so a format that lacks it gets it too. A format that cannot take one keeps what it
 * has, since the import makes no new style for it to refuse.
 */
export const writableFormats = (
  formats: readonly FoundFormat[],
  roles: StyleRoles,
  names: string[],
): FencedFormat[] =>
  formats
    .map((found) => fencedFormat(found, roles))
    .filter(isFenced)
    .filter((format) => unwritable(format, names, roles) === undefined);

/**
 * Gives each format a style for each of these languages' styles it does not have: its style for
 * code blocks with the language right after its fence, and all else as it is. That includes the
 * formatting, as a new style in the format's Styles pane takes the formatting of the style chosen
 * in the list.
 */
export function addLanguageFormats(
  formats: FencedFormat[],
  names: string[],
  roles: StyleRoles,
): FoundFormat[] {
  return formats.flatMap(({ found, styles, code, fenceEnd }) => {
    const wanted = unheld(styles, names, roles);
    if (wanted.length === 0) {
      return [];
    }
    const models = found.model.styles!;
    const at = models.findIndex(({ id }) => id === code.id);
    const [fence, after] = [code.prefix.slice(0, fenceEnd), code.prefix.slice(fenceEnd)];
    const made = wanted.map((name) => ({
      ...structuredClone(models[at]!),
      id: freeId(name, new Set(models.map((style) => style.id))),
      name,
      // The words of a fence stand as they are, on its line. The line break after them is the text's.
      ...(name === fenceLineStyle(roles)
        ? { rawMarkup: true, prefix: fence }
        : { prefix: `${fence}${styleLanguage(name, roles)}${after}` }),
    }));
    models.splice(at + 1, 0, ...made);
    return [found];
  });
}

/**
 * Gives a format of the project's own a style for each of the project's styles for code in a
 * language that it does not have. An import gives the project's formats one in the same way. A
 * format matches styles by name alone. So a format made after a language's style compiles that code
 * with its language too. A format with no style for code blocks gets none, as import gives it none.
 *
 * @returns What to know when the format's code blocks take no language, as import refuses one, and
 *   it lacks a language's style: it gets none, so it compiles that code with the formatting the
 *   project gives the style and no fence.
 */
export function giveLanguageStyles(
  project: Project,
  found: FoundFormat,
  roles: StyleRoles,
): string | undefined {
  const refused = giveCodeStyles(project, found, roles);
  addHeldFormats(
    [found],
    project.styles.map(({ name }) => name),
  );
  return refused;
}

/** Gives a format its styles for code in a language, as {@link giveLanguageStyles} says. */
function giveCodeStyles(
  project: Project,
  found: FoundFormat,
  roles: StyleRoles,
): string | undefined {
  const format = fencedFormat(found, roles);
  const names = Object.keys(roles.languages).filter((name) => roles.languages[name]);
  if (isFenced(format)) {
    addLanguageFormats([format], names, roles);
    return undefined;
  }
  if (format === undefined) {
    return undefined;
  }
  const left = unheld(readFormatDesign(found).styles, names, roles);
  return left.length === 0 ? undefined : withoutStyles(format.reason, left);
}

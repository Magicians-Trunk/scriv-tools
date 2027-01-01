/**
 * The fence of each style for code in a language, which follows its format's style for code blocks.
 * A language's style is that style with the language right after its fence. So a new fence for that
 * style is a new fence for each of them.
 */
import type { FoundFormat } from '../compile/compile-format.ts';
import { readFormatDesign } from '../compile/format-design.ts';
import type { FormatDesign, StyleDesign } from '../compile/format-design.ts';
import { setDesign } from '../compile/format-edit.ts';
import { EditError } from '../edit/edit-pieces.ts';
import type { Project } from '../project/project.ts';
import {
  FENCE,
  FENCE_CHARACTERS,
  fencedLanguage,
  hasFenceWords,
  isFencedStyle,
} from './fence-languages.ts';
import { isListFenceName, LIST_FENCE_LINE } from './fence-words.ts';
import { heldIndent, heldStyle } from './held-styles.ts';
import type { StyleRoles } from './style-mapping.ts';

/** A line of a style's suffix that is a fence alone, which closes the fence. */
const CLOSING_FENCE = new RegExp(`^${FENCE_CHARACTERS}$`);

/** A line of a language style's prefix: a fence, and what follows it on its line. */
const OPENING_LINE = new RegExp(`^${FENCE_CHARACTERS}(.*)$`);

/** The fence a style's prefix opens on a line of its own, and its suffix's line that closes it. */
interface StyleFence {
  opens: string | undefined;
  closes: string | undefined;
}

/** The fence of a style for code blocks: its prefix's opening line and its suffix's closing one. */
const fenceOf = ({ prefix, suffix }: StyleDesign): StyleFence => ({
  opens: FENCE.exec(prefix)?.[1],
  closes: suffix.split('\n').findLast((line) => CLOSING_FENCE.test(line)),
});

/** The fence of the line of a language style's prefix that opens it, with the language after it. */
function languageOpens({ prefix }: StyleDesign, language: string): string | undefined {
  for (const line of prefix.split('\n')) {
    const [, fence, after] = OPENING_LINE.exec(line) ?? [];
    if (after === language) {
      return fence;
    }
  }
  return undefined;
}

/** Text with each line that is `from` made `to`, when both are given. */
function swapLine(text: string, from: string | undefined, to: string | undefined): string {
  if (from === undefined || to === undefined) {
    return text;
  }
  return text
    .split('\n')
    .map((line) => (line === from ? to : line))
    .join('\n');
}

/** A language style's opening line: the fence, with the language right after it. */
const openingLine = (fence: string | undefined, language: string) =>
  fence === undefined ? undefined : `${fence}${language}`;

/**
 * A language style with the new fence in place of the old, its language kept after it. When the
 * style for code blocks had no fence before, the old fence is the language style's own. Of code in a
 * list item whose first line is its fence's, one style opens the fence and another closes it.
 */
function refenced(style: StyleDesign, roles: StyleRoles, was: StyleFence, now: StyleFence) {
  if (style.name === LIST_FENCE_LINE) {
    return { ...style, prefix: swapLine(style.prefix, was.opens, now.opens) };
  }
  if (isListFenceName(style.name)) {
    const indent = heldIndent(heldStyle(style.name)!.level);
    const closing = (fence: string | undefined) => fence && `${indent}${fence}`;
    return { ...style, suffix: swapLine(style.suffix, closing(was.closes), closing(now.closes)) };
  }
  // The words of a fence are in the text, so nothing follows the fence in the prefix of their style.
  const language = hasFenceWords(style.name, roles) ? '' : fencedLanguage(style.name, roles);
  if (language === undefined) {
    return style;
  }
  const opens = was.opens ?? languageOpens(style, language);
  return {
    ...style,
    prefix: swapLine(style.prefix, openingLine(opens, language), openingLine(now.opens, language)),
    suffix: swapLine(style.suffix, was.closes ?? fenceOf(style).closes, now.closes),
  };
}

/** A tab before each line of a style: the indent that makes Markdown read code. */
const TAB_INDENT = /^\t/;

/** Whether a style indents each line by a tab, with no fence before or after it. */
function tabIndents(style: StyleDesign) {
  const { opens, closes } = fenceOf(style);
  return opens === undefined && closes === undefined && TAB_INDENT.test(style.paraPrefix);
}

/**
 * Whether a format's style for code blocks indents each line by a tab, with no fence. A save of
 * such a format gives each of its language styles that indent too, so a longer fence for a
 * language style would not last.
 */
export function indentsCodeBlocks({ styles }: FormatDesign, roles: StyleRoles): boolean {
  const code = styles.find(({ name }) => name === roles.code);
  return code !== undefined && tabIndents(code);
}

/** A language style with the tab indent of the style for code blocks, and no fence of its own. */
const tabIndented = (style: StyleDesign, code: StyleDesign) =>
  style.prefix === code.prefix &&
  style.suffix === code.suffix &&
  style.paraPrefix === code.paraPrefix
    ? style
    : { ...style, prefix: code.prefix, suffix: code.suffix, paraPrefix: code.paraPrefix };

/** A change that would leave a style's opening and closing fences different. */
export class DifferentFencesError extends EditError {}

/**
 * Why a style's fences differ, when its prefix opens a fence on a line of its own and its suffix
 * closes it with another, such as `~~~` before the code and three backticks after it. A fence
 * closes only with its own mark, so the code block would not close. A language after the opening
 * fence, as in a language's style, is no difference.
 */
export function differentFences(style: StyleDesign): string | undefined {
  const opens = style.prefix
    .split('\n')
    .map((line) => OPENING_LINE.exec(line)?.[1])
    .find((fence) => fence !== undefined);
  const { closes } = fenceOf(style);
  if (opens === undefined || closes === undefined || opens === closes) {
    return undefined;
  }
  return `The "${style.name}" style opens the fence ${opens} before its text, but closes it with ${closes} after its text. The fences differ, so the code block would not close, and nothing changed. Give the style the matching closing fence, ${opens}, after its text.`;
}

/**
 * Gives each of a format's styles for code in a language the fence its style for code blocks now
 * has. It runs when a change gave that style a new one, such as `~~~` in place of three backticks.
 * A language's style is the style for code blocks with the language after its fence, so it follows
 * that style's fence. A language style whose fence was not the old one keeps its own. A change that
 * takes the fence off leaves each as it is, and one that puts a fence back gives each the new one.
 * A change can give the style for code blocks a tab indent in place of its fence. Each language
 * style then takes that indent too, with no fence or language, since Markdown's indented code takes
 * none.
 *
 * @param project - The project.
 * @param found - The format, as the change left it.
 * @param roles - Which style is for code blocks, and which are for languages.
 * @param was - The format's design before the change.
 * @returns What the person should know, when it gave language styles the tab indent.
 */
export function refenceLanguageStyles(
  project: Project,
  found: FoundFormat,
  roles: StyleRoles,
  was: FormatDesign,
): string | undefined {
  const { styles } = readFormatDesign(found);
  const before = was.styles.find(({ name }) => name === roles.code);
  const after = styles.find(({ name }) => name === roles.code);
  if (!before || !after) {
    return undefined;
  }
  if (tabIndents(after)) {
    return indentLanguageStyles(project, found, roles, after);
  }
  const old = fenceOf(before);
  const now = fenceOf(after);
  if (old.opens === now.opens && old.closes === now.closes) {
    return undefined;
  }
  setDesign(project, found, {
    styles: styles.map((style) => refenced(style, roles, old, now)),
  });
  return undefined;
}

/**
 * Gives each of a format's styles for code in a language the tab indent of its style for code
 * blocks.
 *
 * @returns What the person should know: the styles it changed, when it changed any.
 */
function indentLanguageStyles(
  project: Project,
  found: FoundFormat,
  roles: StyleRoles,
  code: StyleDesign,
): string | undefined {
  const { styles } = readFormatDesign(found);
  const indented = styles.map((style) =>
    isFencedStyle(style.name, roles) ? tabIndented(style, code) : style,
  );
  const changed = indented
    .filter((style, index) => style !== styles[index])
    .map(({ name }) => name);
  if (changed.length === 0) {
    return undefined;
  }
  setDesign(project, found, { styles: indented });
  const list = changed.map((name) => `"${name}"`).join(', ');
  return `The compile format "${found.name}" indents its "${roles.code}" by a tab, so ${changed.length === 1 ? 'this style takes' : 'these styles take'} the tab indent too, with no fence or language: ${list}.`;
}

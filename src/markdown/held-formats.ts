/**
 * The styles of blocks that list items hold, as the project and its compile formats have them. An
 * ingest makes each one that a file needs from the style that the block has outside a list.
 */
import type { FoundFormat } from '../compile/compile-format.ts';
import { readFormatDesign } from '../compile/format-design.ts';
import type { FormatStyleModel } from '../compile/scrformat-layouts.ts';
import { NO_STYLE } from '../document/paragraph-styles.ts';
import type { StyleFunctions } from '../document/paragraph-styles.ts';
import { plainDocument } from '../document/document.ts';
import { LEVEL_INDENT } from '../edit/edit-lists.ts';
import { stockFenceLine } from '../project/blank/blank-styles.ts';
import { freeId, idsOf } from '../project/project-ids.ts';
import type { Project } from '../project/project.ts';
import { SAMPLE_TEXT } from '../project/project-styles.ts';
import type { ProjectStyle } from '../project/project-styles.ts';
import { unreadList } from '../xml/xml-codec.ts';
import { isFenceLineName, LIST_FENCE_LINE } from './fence-words.ts';
import { heldStyle, heldTexts, lastFence } from './held-styles.ts';
import { isRawName } from './raw-names.ts';
import { addRawStyle } from './raw-style.ts';

/** Names of styles, each name of a block in a list item after the style that it is like. */
export const withLikes = (names: readonly string[]): string[] =>
  names.flatMap((name) => [heldStyle(name)?.of ?? [], name].flat());

/** What a raw markup style is like: no style, at no level. */
const RAW = { of: undefined, level: 0 };

/** The names among these of blocks in list items, and of raw markup, that some styles do not have, each once. */
const lacking = (styles: readonly { name: string }[], names: readonly string[]) =>
  [...new Set(names)]
    .filter((name) => !styles.some((style) => style.name === name))
    .map((name) => ({ name, held: isRawName(name) ? RAW : heldStyle(name) }))
    .flatMap(({ name, held }) => (held === undefined ? [] : [{ name, ...held }]));

/** A paragraph style of plain text, whose sample is one paragraph. */
const plainStyle = (name: string, id: string): ProjectStyle => ({
  name,
  id,
  type: 'Para',
  format: plainDocument(SAMPLE_TEXT),
});

/**
 * Adds to the project each of these styles of blocks in list items that it does not have: the style
 * that it is like, as far in as the text of the item and with no space around it, since the compile
 * writes that space with no mark of a quote. The next paragraph takes the style again where
 * it does so outside a list. One that is like no style of the project gets none.
 */
export function addHeldStyles(project: Project, names: readonly string[]): void {
  const { styles } = project;
  for (const { name, of, level } of lacking(styles, names)) {
    const at = styles.findIndex((style) => style.name === of);
    const like = styles[at];
    if (of !== undefined && like === undefined) {
      continue;
    }
    const id = freeId(name, new Set(styles.map((style) => style.id)));
    const { shortcut: _shortcut, ...style } = structuredClone(like ?? plainStyle(name, id));
    const made = { ...style, name, id, ...(like?.next === like?.id ? { next: id } : {}) };
    for (const { format } of made.format.paragraphs) {
      format.leftIndent = (format.leftIndent ?? 0) + LEVEL_INDENT * level;
      delete format.spaceBefore;
      delete format.spaceAfter;
    }
    styles.splice(like === undefined ? styles.length : at + 1, 0, made);
    if (isFenceLineName(name) && !styles.some((each) => each.name === LIST_FENCE_LINE)) {
      styles.push({ ...stockFenceLine(idsOf(project)), name: LIST_FENCE_LINE });
    }
  }
}

/** The styles of a format that MultiMarkdown gives a meaning, by name. */
function functionsOf(found: FoundFormat): StyleFunctions {
  const { styles, blockQuoteStyle, codeBlockStyle } = readFormatDesign(found);
  const nameOf = (id: string | undefined) => styles.find((style) => style.id === id)?.name;
  const [quote, code] = [nameOf(blockQuoteStyle), nameOf(codeBlockStyle)];
  return {
    ...(quote === undefined ? {} : { blockQuoteStyle: quote }),
    ...(code === undefined ? {} : { codeBlockStyle: code }),
  };
}

/**
 * Gives each format each of these styles of blocks in list items that it does not have: the style that
 * it is like, with the indent of the item before each line that it writes. A format gets none that is
 * like a style it lacks, and none where a write of it would lose what scriv-tools does not know.
 *
 * @returns The formats that changed.
 */
export const addHeldFormats = (
  formats: readonly FoundFormat[],
  names: readonly string[],
): FoundFormat[] =>
  formats.filter((found) => unreadList(found.unsupported).length === 0 && takesHeld(found, names));

/** Gives one format these styles, and says whether it got any. */
function takesHeld(found: FoundFormat, names: readonly string[]): boolean {
  const wanted = lacking(found.model.styles ?? [], names);
  if (wanted.length === 0) {
    return false;
  }
  const functions = functionsOf(found);
  const models = (found.model.styles ??= []);
  const before = models.length;
  for (const { name, of, level } of wanted) {
    if (isRawName(name)) {
      addRawStyle(found, name);
      continue;
    }
    const at = models.findIndex((style) => style.name === of);
    const like = models[at];
    const { prefix, suffix, paraPrefix } = { ...NO_STYLE, ...like };
    const texts = heldTexts(of ?? '', { prefix, suffix, paraPrefix }, functions, level);
    if ((of !== undefined && like === undefined) || texts === undefined) {
      continue;
    }
    const id = freeId(name, new Set(models.map((style) => style.id)));
    const made: FormatStyleModel = {
      ...structuredClone(like ?? { type: 'Para' }),
      name,
      id,
      ...texts,
    };
    if (of !== undefined && of === functions.codeBlockStyle) {
      made.rawMarkup = true;
    }
    models.splice(like === undefined ? models.length : at + 1, 0, made);
    const fence = isFenceLineName(name) ? lastFence(prefix) : undefined;
    if (fence !== undefined && !models.some((style) => style.name === LIST_FENCE_LINE)) {
      addRawStyle(found, LIST_FENCE_LINE, 'Char');
      models.at(-1)!.prefix = fence;
    }
  }
  return models.length > before;
}

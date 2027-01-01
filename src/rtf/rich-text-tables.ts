import type { RtfGroup, RtfToken } from './rtf-syntax.ts';
import type {
  Color,
  Font,
  ListDefinition,
  ListLevel,
  ListOverride,
  RichDocument,
} from './rich-text.ts';
import {
  codePageReader,
  decodeByte,
  firstWord,
  groupText,
  numberOf,
  settingOf,
  tableText,
} from './rtf-text.ts';
import type { UnicodeState } from './rtf-text.ts';
import { SPACE } from '../project/files.ts';

/** A byte of a level's text below this is a level number, from 0 to 8. */
const LEVEL_NUMBERS = 10;

/** The groups that hold a document's tables, which come before its text. */
export const TABLE_GROUPS = new Set([
  'fonttbl',
  'colortbl',
  'expandedcolortbl',
  'listtable',
  'listoverridetable',
]);

/**
 * The fonts of a `{\\fonttbl…}`, in order, and by the number text names them with. A name reads a
 * `\'hh` in its font's own `\fcharset`, and a `\u` as its character, without the fallback after
 * it that `\uc` sets (RTF 1.9.1, Font Table, and Unicode RTF).
 */
function readFonts(table: RtfGroup): { fonts: Font[]; numbers: Map<number, Font> } {
  const fonts: Font[] = [];
  const numbers = new Map<number, Font>();
  const readByte = codePageReader();
  const state: UnicodeState = { unicodeSkip: 1, skipping: 0 };
  // Entries are either `\f0\fswiss Helvetica;` in a row, or each in a group of its own.
  let font: Font | undefined;
  let number = 0;
  const entry = (tokens: RtfToken[]) => {
    for (const token of tokens) {
      const text = font && tableText(token, state, (byte) => readByte(byte, font!.charset));
      if (token.kind === 'group') {
        // A group's `\uc` ends with it.
        const { unicodeSkip } = state;
        entry(token.tokens);
        state.unicodeSkip = unicodeSkip;
      } else if (font && text !== undefined) {
        const [name, ...rest] = text.split(';');
        // The space between the entry's words and its name is not the name's.
        font.name += font.name === '' ? name!.trimStart() : name!;
        if (rest.length > 0) {
          numbers.set(number, font);
          fonts.push(font);
          font = undefined;
        }
      } else if (token.kind === 'control') {
        if (token.word === 'f') {
          number = token.parameter ?? 0;
          font = { name: '', family: 'nil' };
        } else if (font && token.word.startsWith('f') && FAMILIES.has(token.word.slice(1))) {
          font.family = token.word.slice(1);
        } else if (font && token.word === 'fcharset') {
          font.charset = token.parameter ?? 0;
        } else if (font && token.word !== 'fonttbl') {
          (font.other ??= {})[token.word] = token.parameter ?? true;
        }
      }
    }
  };
  entry(table.tokens);
  return { fonts, numbers };
}

/** The colours of a `{\\colortbl…}`, `null` for the automatic colour's empty entry. */
function readColors(table: RtfGroup): (Color | null)[] {
  const colors: (Color | null)[] = [];
  let color: Partial<Color> = {};
  for (const token of table.tokens.slice(1)) {
    if (
      token.kind === 'control' &&
      (token.word === 'red' || token.word === 'green' || token.word === 'blue')
    ) {
      color[token.word] = token.parameter ?? 0;
    } else if (token.kind === 'text') {
      for (const _ of token.text.matchAll(/;/g)) {
        colors.push(
          Object.keys(color).length === 0
            ? null
            : { red: color.red ?? 0, green: color.green ?? 0, blue: color.blue ?? 0 },
        );
        color = {};
      }
    }
  }
  return colors;
}

/** Each colour's exact colour space and values, from a `{\\*\\expandedcolortbl…}`, by number. */
function readExpandedColors(table: RtfGroup): Color['expanded'][] {
  const entries: Color['expanded'][] = [];
  let space: string | undefined;
  let values: number[] = [];
  for (const token of table.tokens.slice(1)) {
    if (token.kind === 'control' && token.word === 'c') {
      values.push(token.parameter ?? 0);
    } else if (token.kind === 'control') {
      space = token.word;
    } else if (token.kind === 'text') {
      for (const _ of token.text.matchAll(/;/g)) {
        entries.push(space === undefined ? undefined : { space, values });
        space = undefined;
        values = [];
      }
    }
  }
  return entries;
}

const FAMILIES = new Set(['nil', 'swiss', 'roman', 'modern', 'script', 'decor', 'tech', 'bidi']);

/** A list's definition, or nothing for a token that is not one. */
function listDefinition(token: RtfToken): ListDefinition[] {
  if (token.kind !== 'group' || firstWord(token) !== 'list') {
    return [];
  }
  const list: ListDefinition = { id: 0, hybrid: false, name: '', levels: [] };
  for (const part of token.tokens.slice(1)) {
    if (part.kind === 'group' && firstWord(part) === 'listlevel') {
      list.levels.push(readLevel(part));
    } else if (part.kind === 'group' && firstWord(part) === 'listname') {
      list.name = groupText(part).replace(/;$/, '').trim();
    } else if (part.kind === 'control') {
      if (part.word === 'listid') {
        list.id = numberOf(part);
      } else if (part.word === 'listtemplateid') {
        list.templateId = numberOf(part);
      } else if (part.word === 'listhybrid') {
        list.hybrid = true;
      } else {
        (list.other ??= {})[part.word] = settingOf(part);
      }
    }
  }
  return [list];
}

/** The lists of a `{\*\listtable…}`. */
function readLists(table: RtfGroup): ListDefinition[] {
  return table.tokens.flatMap(listDefinition);
}

/** One `{\listlevel…}`. */
function readLevel(group: RtfGroup): ListLevel {
  const level: ListLevel = { numberFormat: 0, text: { parts: [] } };
  const numbers: Record<string, keyof ListLevel> = {
    levelnfcn: 'numberFormatN',
    leveljc: 'justification',
    leveljcn: 'justificationN',
    levelfollow: 'follow',
    levelstartat: 'startAt',
    levelspace: 'space',
    levelindent: 'indent',
    fi: 'firstIndent',
    li: 'leftIndent',
    lin: 'lineIndent',
  };
  for (const part of group.tokens.slice(1)) {
    if (part.kind === 'control') {
      const value = numberOf(part);
      const key = numbers[part.word];
      if (part.word === 'levelnfc') {
        level.numberFormat = value;
      } else if (key !== undefined) {
        Object.assign(level, { [key]: value });
      } else {
        (level.other ??= {})[part.word] = settingOf(part);
      }
    } else if (part.kind === 'group') {
      const word = firstWord(part);
      if (word === 'levelmarker') {
        level.marker = groupText(part).replace(/^ /, '');
      } else if (word === 'leveltext') {
        level.text = readLevelText(part);
      }
    }
  }
  return level;
}

/** A byte of a level's text: below 32, the text's length or a level number, not a character. */
const levelByte = (value: number) =>
  value < SPACE ? String.fromCharCode(value) : decodeByte(value);

/** A level's `{\leveltext…}`: its length, then text with a byte below 10 for each level number. */
function readLevelText(group: RtfGroup): ListLevel['text'] {
  const text: ListLevel['text'] = { parts: [] };
  let written = '';
  const state: UnicodeState = { unicodeSkip: 1, skipping: 0 };
  for (const token of group.tokens.slice(1)) {
    if (token.kind === 'control' && token.word === 'leveltemplateid') {
      text.templateId = numberOf(token);
    } else {
      written += tableText(token, state, levelByte) ?? '';
    }
  }
  const length = written.charCodeAt(0);
  for (const char of written.slice(1, 1 + length)) {
    const code = char.charCodeAt(0);
    const last = text.parts.at(-1);
    if (code < LEVEL_NUMBERS) {
      text.parts.push({ level: code });
    } else if (typeof last === 'string') {
      text.parts[text.parts.length - 1] = last + char;
    } else {
      text.parts.push(char);
    }
  }
  return text;
}

/** A list's override, or nothing for a token that is not one. */
function listOverride(token: RtfToken): ListOverride[] {
  if (token.kind !== 'group' || firstWord(token) !== 'listoverride') {
    return [];
  }
  const override: ListOverride = { listId: 0, count: 0, override: 0 };
  for (const part of token.tokens) {
    if (part.kind !== 'control') {
      continue;
    }
    if (part.word === 'listid') {
      override.listId = numberOf(part);
    } else if (part.word === 'listoverridecount') {
      override.count = numberOf(part);
    } else if (part.word === 'ls') {
      override.override = numberOf(part);
    }
  }
  return [override];
}

/** The overrides of a `{\*\listoverridetable…}`. */
function readListOverrides(table: RtfGroup): ListOverride[] {
  return table.tokens.flatMap(listOverride);
}

/**
 * Reads a group that holds one of a document's tables into the document, with each font by its
 * number. Whether the group holds one.
 */
export function readTableGroup(
  word: string | undefined,
  group: RtfGroup,
  document: RichDocument,
  fontNumbers: Map<number, Font>,
): boolean {
  if (word === 'fonttbl') {
    const { fonts, numbers } = readFonts(group);
    document.fonts.push(...fonts);
    for (const [number, font] of numbers) {
      fontNumbers.set(number, font);
    }
    return true;
  }
  if (word === 'colortbl') {
    document.colors.push(...readColors(group));
    return true;
  }
  if (word === 'expandedcolortbl') {
    readExpandedColors(group).forEach((expanded, index) => {
      const color = document.colors[index];
      if (color && expanded) {
        color.expanded = expanded;
      }
    });
    return true;
  }
  if (word === 'listtable') {
    document.lists.push(...readLists(group));
    return true;
  }
  if (word === 'listoverridetable') {
    document.listOverrides.push(...readListOverrides(group));
    return true;
  }
  return false;
}

/**
 * Sets the number of a document's default font to its place in the font table, since the writer
 * numbers the fonts by their order.
 *
 * @param document - The document, whose `deff` still has the number that its RTF gives.
 * @param numbers - The document's fonts, by the numbers that its RTF gives them.
 */
export function orderDefaultFont(
  { settings, fonts }: RichDocument,
  numbers: ReadonlyMap<number, Font>,
): void {
  const font = typeof settings.deff === 'number' && numbers.get(settings.deff);
  if (font) {
    settings.deff = fonts.indexOf(font);
  }
}

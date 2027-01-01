/** The words that set a character's formatting in RTF, in the groups and the order of macOS. */
import { colorIndex, fontIndex } from './rich-text-header.ts';
import type { Tables } from './rich-text-header.ts';
import { inFace } from './font-faces.ts';
import { same } from './rich-text.ts';
import type { CharacterFormat, DrawnLine } from './rich-text.ts';

/**
 * The words that take the character formatting from `current` to `format`, each in its face, as
 * Scrivener writes them: `\n\f1\b `, or `\cf2 ` with text either side.
 */
export function characterChange(
  current: CharacterFormat,
  format: CharacterFormat,
  tables: Tables,
): string {
  const { field: _, ...wanted } = inFace(format, tables.faces);
  const { field: __, ...from } = inFace(current, tables.faces);
  if (same(wanted, from)) {
    return '';
  }
  // RTF cannot unset a word, only start over: so where something set is no longer, `\plain`.
  const restart = loses(from, wanted);
  const [font, ...rest] = characterGroups(wanted, restart ? {} : from, tables);
  // As Scrivener writes it, a change to the font, its look or its size starts a line.
  const line = restart || font !== '' ? '\n' : '';
  return `${line}${restart ? '\\plain ' : ''}${font}${rest.join('')}`;
}

/** The formats whose parts the writer can set one at a time, and so leave unset one at a time. */
const PARTED = new Set(['underline', 'strike', 'stroke', 'other']);

/** A line's part that says only the form of its word, `\striked1`, and so sets nothing. */
const WRITTEN_AS: keyof DrawnLine = 'parameter';

/** Whether a change from `current` to `wanted` leaves unset something `current` sets. */
function loses(current: object, wanted: object): boolean {
  const wantedEntries = new Map<string, unknown>(Object.entries(wanted));
  return Object.entries(current).some(([key, value]) => {
    const next = wantedEntries.get(key);
    if (next === undefined) {
      return key !== WRITTEN_AS;
    }
    if (!PARTED.has(key) || typeof value !== 'object' || value === null) {
      return false;
    }
    return typeof next === 'object' && next !== null && loses(value, next);
  });
}

/** Whether a format's part has another value than in another. */
type Changed = (key: keyof CharacterFormat) => boolean;

/** Words as RTF, together, and what ends them. */
const together = (words: string[], end = ' ') =>
  words.length === 0 ? '' : `${words.map((word) => `\\${word}`).join('')}${end}`;

/**
 * The words that set what changed in `format` from `from`, in groups as Scrivener writes them,
 * each group's words together and a space after its last: the font with its look and size
 * (`\f1\b\fs36 `), its colours (`\cf0 `), kerning, then each other word a group of its own
 * (`\ul \ulc0 `). The first is the font's group, empty where none of it changed.
 */
function characterGroups(format: CharacterFormat, from: CharacterFormat, tables: Tables): string[] {
  const changed: Changed = (key) => !same(format[key], from[key]);
  const color = (value: Parameters<typeof colorIndex>[1]) => colorIndex(tables, value);
  const groups = [fontGroup(format, changed, tables)];
  const add = (word: string) => groups.push(together([word]));
  if (format.color !== undefined && changed('color')) {
    add(`cf${color(format.color)}`);
  }
  if (format.background !== undefined && changed('background')) {
    add(`cb${color(format.background)}`);
  }
  if (format.highlight !== undefined && changed('highlight')) {
    add(`highlight${color(format.highlight)}`);
  }
  groups.push(kerningGroup(format, changed));
  if (format.underline && changed('underline')) {
    add(format.underline.style === 'none' ? 'ulnone' : format.underline.style);
    if (format.underline.color !== undefined) {
      add(`ulc${color(format.underline.color)}`);
    }
  }
  if (format.strike && changed('strike')) {
    const { style, parameter, color: strikeColor } = format.strike;
    add(style === 'none' ? 'strike0' : `${style}${parameter ?? ''}`);
    if (strikeColor !== undefined) {
      add(`strikec${color(strikeColor)}`);
    }
  }
  if (format.baseline !== undefined && changed('baseline')) {
    add(format.baseline < 0 ? `dn${-format.baseline}` : `up${format.baseline}`);
  }
  if (format.script && changed('script')) {
    add(format.script === 'none' ? 'nosupersub' : format.script);
  }
  // Each part of the stroke is its own word, written only where it changed, as Scrivener writes a
  // link's colour in `\strokec3` alone after the text's `\strokewidth0 \strokec2`. The outline and
  // the stroke's width set at once are one group, `\outl0\strokewidth0 `, as Scrivener writes them.
  const { width, color: strokeColor } = format.stroke ?? {};
  groups.push(
    together([
      ...(format.outline !== undefined && changed('outline')
        ? [format.outline ? 'outl' : 'outl0']
        : []),
      ...(width !== undefined && width !== from.stroke?.width ? [`strokewidth${width}`] : []),
    ]),
  );
  if (strokeColor !== undefined && !same(strokeColor, from.stroke?.color)) {
    add(`strokec${color(strokeColor)}`);
  }
  if (format.shadow !== undefined && changed('shadow')) {
    add(format.shadow ? 'shad' : 'shad0');
  }
  for (const [name, value] of Object.entries(format.other ?? {})) {
    if (from.other?.[name] !== value) {
      add(`${name}${value === true ? '' : value}`);
    }
  }
  return groups;
}

/**
 * The font, its look and its size, as Scrivener writes them, italic before bold:
 * `\f1\i\b\fs29\fsmilli14700 `.
 */
function fontGroup(format: CharacterFormat, changed: Changed, tables: Tables): string {
  const words: string[] = [];
  if (format.font && changed('font')) {
    words.push(`f${fontIndex(tables, format.font)}`);
  }
  if (format.italic !== undefined && changed('italic')) {
    words.push(format.italic ? 'i' : 'i0');
  }
  if (format.bold !== undefined && changed('bold')) {
    words.push(format.bold ? 'b' : 'b0');
  }
  if (format.size !== undefined && changed('size')) {
    const half = format.size * 2;
    if (Number.isInteger(half)) {
      words.push(`fs${half}`);
    } else {
      words.push(`fs${Math.round(half)}`, `fsmilli${Math.round(format.size * 1000)}`);
    }
  }
  return together(words);
}

/**
 * Expansion and kerning, as Scrivener writes them: where either changes, both, as they are now.
 * Kerning turned off goes after the expansion, and the line ends (`\expnd0\expndtw0\kerning0`).
 * Kerning turned on goes before it, with a space after (`\kerning1\expnd0\expndtw0 `), but the
 * line ended after an expansion that is not none.
 */
function kerningGroup(format: CharacterFormat, changed: Changed): string {
  if (!changed('expand') && !changed('kerning')) {
    return '';
  }
  const { expand, kerning } = format;
  const expandWords = expand ? [`expnd${expand.quarterPoints}`, `expndtw${expand.twips}`] : [];
  const kerningWords = kerning === undefined ? [] : [`kerning${kerning}`];
  const off = kerning === 0;
  const expanded = expand !== undefined && (expand.quarterPoints !== 0 || expand.twips !== 0);
  const words = off ? [...expandWords, ...kerningWords] : [...kerningWords, ...expandWords];
  return together(words, expand && (off || expanded) ? '\n' : ' ');
}

/** The words of RTF that set a paragraph's formatting, or a run's. */
import type { CharacterFormat, Color, Font, ParagraphFormat } from './rich-text.ts';

/** The size of text with no size word, in points (RTF 1.9.1, Font (Character) Formatting Properties). */
export const DEFAULT_SIZE = 12;

/** The size of an `\fsmilli` with no number, in thousandths of a point. */
const DEFAULT_MILLIPOINTS = DEFAULT_SIZE * 1000;

/**
 * How far an `\up` or a `\dn` with no number moves text, in half-points (RTF 1.9.1, Font
 * (Character) Formatting Properties).
 */
const DEFAULT_SHIFT = 6;

const UNDERLINES = new Set([
  'ul',
  'uld',
  'uldash',
  'uldashd',
  'uldashdd',
  'uldb',
  'ulth',
  'ulw',
  'ulwave',
  'ulhwave',
  'ululdbwave',
  'ulthd',
  'ulthdash',
]);

/** Sets a paragraph word into `format`. False when the word is not one. */
export function paragraphWord(
  format: ParagraphFormat,
  word: string,
  parameter: number | undefined,
): boolean {
  const value = parameter ?? 0;
  switch (word) {
    case 'ql':
    case 'qc':
    case 'qr':
    case 'qj':
      format.alignment = ({ ql: 'left', qc: 'center', qr: 'right', qj: 'justified' } as const)[
        word
      ];
      return true;
    case 'pardeftab':
      format.defaultTab = value;
      return true;
    case 'li':
      format.leftIndent = value;
      return true;
    case 'fi':
      format.firstIndent = value;
      return true;
    case 'ri':
      format.rightIndent = value;
      return true;
    case 'sb':
      format.spaceBefore = value;
      return true;
    case 'sa':
      format.spaceAfter = value;
      return true;
    case 'sl':
      format.lineSpacing = { twips: value, multiple: format.lineSpacing?.multiple ?? 0 };
      return true;
    case 'slmult':
      format.lineSpacing = { twips: format.lineSpacing?.twips ?? 0, multiple: value };
      return true;
    case 'pardirnatural':
      format.naturalDirection = true;
      return true;
    case 'partightenfactor':
      format.tightenFactor = value;
      return true;
    case 'ls':
      format.list = { override: value, level: format.list?.level ?? 0 };
      return true;
    case 'ilvl':
      format.list = { override: format.list?.override ?? 0, level: value };
      return true;
    case 'intbl':
      format.table = { depth: format.table?.depth ?? 1, inTable: true };
      return true;
    case 'itap':
      format.table = { depth: value, inTable: format.table?.inTable ?? false };
      return true;
    default:
      return false;
  }
}

/**
 * Sets a word of the text's colours, its underline, its strike or its stroke into `format`. It
 * says whether the word is one of those.
 */
function lineOrColorWord(
  format: CharacterFormat,
  word: string,
  parameter: number | undefined,
  colors: (Color | null)[],
): boolean {
  const on = parameter !== 0;
  const color = (index: number | undefined) => colors[index ?? 0] ?? null;
  switch (word) {
    case 'ulnone':
      format.underline = { style: 'none' };
      return true;
    case 'ulc':
      format.underline = { style: format.underline?.style ?? 'ul', color: color(parameter) };
      return true;
    case 'strike':
    case 'striked':
      if (on) {
        const number = parameter === undefined ? {} : { parameter };
        format.strike = { style: word, ...number, ...pick(format.strike) };
      } else {
        // `\strike0` turns a strike off. A double one may turn off by its own word, `\striked0`.
        format.strike = word === 'striked' ? { style: word, parameter: 0 } : { style: 'none' };
      }
      return true;
    case 'strikec':
      format.strike = { style: 'strike', ...format.strike, color: color(parameter) };
      return true;
    case 'cf':
      format.color = color(parameter);
      return true;
    case 'cb':
      format.background = color(parameter);
      return true;
    case 'highlight':
      format.highlight = color(parameter);
      return true;
    case 'strokewidth':
      format.stroke = { ...format.stroke, width: parameter ?? 0 };
      return true;
    case 'strokec':
      format.stroke = { ...format.stroke, color: color(parameter) };
      return true;
    default:
      if (!UNDERLINES.has(word)) {
        return false;
      }
      format.underline = on ? { style: word, ...pick(format.underline) } : { style: 'none' };
      return true;
  }
}

/** Sets a character word into `format`. */
export function characterWord(
  format: CharacterFormat,
  word: string,
  parameter: number | undefined,
  fonts: Map<number, Font>,
  colors: (Color | null)[],
): void {
  const on = parameter !== 0;
  switch (word) {
    case 'f': {
      const number = parameter ?? 0;
      const font = fonts.get(number);
      // A font the table does not list stays as its number.
      if (font) {
        format.font = font;
      } else {
        (format.other ??= {}).f = number;
      }
      return;
    }
    case 'fs':
      format.size = (parameter ?? 24) / 2;
      return;
    case 'fsmilli':
      format.size = (parameter ?? DEFAULT_MILLIPOINTS) / 1000;
      return;
    case 'b':
      format.bold = on;
      return;
    case 'i':
      format.italic = on;
      return;
    case 'expnd':
      format.expand = { quarterPoints: parameter ?? 0, twips: format.expand?.twips ?? 0 };
      return;
    case 'expndtw':
      format.expand = { quarterPoints: format.expand?.quarterPoints ?? 0, twips: parameter ?? 0 };
      return;
    case 'kerning':
      format.kerning = parameter ?? 0;
      return;
    case 'up':
      format.baseline = parameter ?? DEFAULT_SHIFT;
      return;
    case 'dn':
      format.baseline = -(parameter ?? DEFAULT_SHIFT);
      return;
    case 'super':
    case 'sub':
      format.script = word;
      return;
    case 'nosupersub':
      format.script = 'none';
      return;
    case 'outl':
      format.outline = on;
      return;
    case 'shad':
      format.shadow = on;
      return;
    default:
      if (lineOrColorWord(format, word, parameter, colors)) {
        return;
      }
      (format.other ??= {})[word] = parameter ?? true;
  }
}

const pick = (line: CharacterFormat['underline']) =>
  line?.color === undefined ? {} : { color: line.color };

/** A copy of the format with nothing empty in it, to compare and to keep. */
export function cleanCharacter(format: CharacterFormat): CharacterFormat {
  const copy: CharacterFormat = { ...format };
  if (copy.other) {
    copy.other = { ...copy.other };
  }
  return copy;
}

export function cleanParagraph(format: ParagraphFormat): ParagraphFormat {
  const copy: ParagraphFormat = { ...format };
  if (copy.tabs) {
    copy.tabs = [...copy.tabs];
  }
  return copy;
}

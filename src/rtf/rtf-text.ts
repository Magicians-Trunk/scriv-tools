/** The read and write of text in RTF: its symbols, its code page, and its escapes. */
import type { RtfControl, RtfGroup, RtfToken } from './rtf-syntax.ts';
import { DELETE, FIRST_NON_ASCII, HEX_RADIX, SPACE } from '../project/files.ts';

/** The mask of a number's low byte. */
const LOW_BYTE = 0xff;

/** The raw byte that Scrivener read as `U`, not Windows-1252's `Ü`. */
const READ_AS_U = 0xdc;

/** The tab, which `escapeText` writes as it is, as it does each printable ASCII character. */
const TAB = 9;

/** The largest UTF-16 unit that a `\uN` writes as it is. Past it, `N` is the unit less `CODE_UNITS`. */
const LARGEST_SIGNED_UNIT = 32_767;

/** How many UTF-16 units there are, which a negative `\uN` adds back to its `N`. */
export const CODE_UNITS = 65_536;

export const SYMBOL_WORDS: Record<string, string> = {
  emdash: '—',
  endash: '–',
  emspace: ' ',
  enspace: ' ',
  bullet: '•',
  lquote: '‘',
  rquote: '’',
  ldblquote: '“',
  rdblquote: '”',
};

export const CONTROL_SYMBOLS: Record<string, string> = {
  '\\': '\\',
  '{': '{',
  '}': '}',
  '~': ' ',
  '-': '­',
  _: '‑',
  '\t': '\t',
};

/** Each Windows-1252 byte's character, decoded once. */
const CP1252 = Array.from({ length: 256 }, (_, byte) =>
  new TextDecoder('windows-1252').decode(new Uint8Array([byte])),
);

export const decodeByte = (byte: number) => CP1252[byte & LOW_BYTE]!;

/** The code page each `\\fcharset` other than the document's names, as the RTF spec lists them. */
const CHARSET_ENCODINGS: Record<number, string> = {
  77: 'macintosh',
  128: 'shift_jis',
  129: 'euc-kr',
  134: 'gbk',
  136: 'big5',
  161: 'windows-1253',
  162: 'windows-1254',
  163: 'windows-1258',
  177: 'windows-1255',
  178: 'windows-1256',
  186: 'windows-1257',
  204: 'windows-1251',
  222: 'windows-874',
  238: 'windows-1250',
};

/** The `\\fcharset`s whose code page takes two bytes for a character. */
const DOUBLE_BYTE = new Set([128, 129, 134, 136]);

/** Each single-byte code page's characters, by byte, decoded once each. */
const singleByte = new Map<string, string[]>();

/** `encoding`'s character for each byte. */
function pageOf(encoding: string): string[] {
  if (!singleByte.has(encoding)) {
    const decoder = new TextDecoder(encoding);
    singleByte.set(
      encoding,
      Array.from({ length: 256 }, (_, byte) => decoder.decode(Uint8Array.of(byte))),
    );
  }
  return singleByte.get(encoding)!;
}

/**
 * Text written as raw bytes, in the font's character set `charset`. RTF keeps text to 7 bits,
 * and writes the rest as `\\'hh`. A raw byte past ASCII reads as that escape would, in the font's
 * code page, or Windows-1252 where the font names none. Scrivener read a raw 0xDC as `U`, not
 * Windows-1252's `Ü`, so that byte reads as `U` there. A font whose code page takes two bytes
 * for a character keeps one character a byte, each its Latin-1 one and the 0xDC `U`, since an
 * edit written in place counts one character for each byte of raw text.
 */
export function rawText(text: string, charset = 0): string {
  const encoding = DOUBLE_BYTE.has(charset) ? undefined : CHARSET_ENCODINGS[charset];
  return text.replaceAll(/[\u0080-\u00ff]/g, (char) => {
    const byte = char.charCodeAt(0);
    if (encoding) {
      return pageOf(encoding)[byte]!;
    }
    if (byte === READ_AS_U) {
      return 'U';
    }
    return DOUBLE_BYTE.has(charset) ? char : CP1252[byte]!;
  });
}

/**
 * Reads bytes one at a time, each in its font's code page, and gives what it completes: a character
 * of two bytes comes with the second. Returns a reader that holds any first byte between calls.
 */
export function codePageReader() {
  const readers = new Map<number, (byte: number) => string>();
  return (byte: number, charset = 0): string => {
    const encoding = CHARSET_ENCODINGS[charset];
    if (encoding === undefined) {
      return decodeByte(byte);
    }
    if (!readers.has(charset)) {
      const decoder = new TextDecoder(encoding);
      readers.set(charset, (next) => decoder.decode(Uint8Array.of(next), { stream: true }));
    }
    return readers.get(charset)!(byte);
  };
}

/** Whether `escapeText` writes a character code as it is. */
const asIs = (code: number) => code === TAB || (code >= SPACE && code < DELETE);

/**
 * A UTF-16 unit's byte in the code page of the font's `\fcharset`, which a `\'hh` gives it as
 * the reader reads it: Windows-1252 where the font names none, or one the reader does not know.
 * -1 where the code page has no byte for it, and always in a code page of two bytes a character,
 * as the reader joins a byte to the next one there.
 */
function byteOf(unit: string, charset = 0): number {
  if (DOUBLE_BYTE.has(charset)) {
    return -1;
  }
  const encoding = CHARSET_ENCODINGS[charset];
  return (encoding === undefined ? CP1252 : pageOf(encoding)).indexOf(unit);
}

/** Whether `escapeText` writes any of the text, in a font of `charset`, as `\uN`, which needs `\uc0` in effect. */
export const needsUnicode = (text: string, charset?: number) =>
  text
    .split('')
    .some((unit) => !asIs(unit.charCodeAt(0)) && byteOf(unit, charset) < FIRST_NON_ASCII);

/**
 * Where `escapeText` sets `\uc0` (no fallback character after a `\uN`). Before each `\uN`, as
 * macOS writes a list marker. Before the first, as Scrivener writes a paragraph's text. Or
 * nowhere, where it is already in effect.
 */
export type UnicodeSkip = 'each' | 'first' | 'none';

/**
 * Text as RTF, in a font of `charset`: braces and backslashes escaped, a character its code page
 * has past ASCII as `\'hh`, and the rest as `\uN`, with `\uc0` set before them as `skip` says.
 * The RTF spec reads a `\'hh` in the character set of the font's `\fcharset` (RTF 1.9.1, Special
 * Characters, and Font Table).
 */
export function escapeText(text: string, skip: UnicodeSkip = 'none', charset?: number): string {
  let written = '';
  let stated = skip === 'none';
  for (const char of text) {
    for (const unit of char.length > 1 ? [char[0]!, char[1]!] : [char]) {
      const code = unit.charCodeAt(0);
      if (unit === '\\' || unit === '{' || unit === '}') {
        written += `\\${unit}`;
      } else if (asIs(code)) {
        written += unit;
      } else {
        const byte = byteOf(unit, charset);
        const signed = `\\u${code > LARGEST_SIGNED_UNIT ? code - CODE_UNITS : code} `;
        if (skip !== 'each' && byte >= FIRST_NON_ASCII) {
          written += `\\'${byte.toString(HEX_RADIX).padStart(2, '0')}`;
          continue;
        }
        written += stated ? signed : `\\uc0${signed}`;
        stated = skip !== 'each';
      }
    }
  }
  return written;
}

/** Where a table's text is in a `\u` and the fallback characters after it, as `\uc` sets them. */
export interface UnicodeState {
  /** How many fallback characters follow each `\u`: RTF's `\uc`, 1 where none sets it. */
  unicodeSkip: number;
  /** How many fallback characters are still to skip. */
  skipping: number;
}

/**
 * The text a token adds to a table's text, such as a font's or a list's name: its text, a symbol,
 * a `\'hh` as `byte` reads it, or a `\u`'s character, with the fallback characters after a `\u`
 * left out. A `\uc` sets how many there are, and adds nothing. Undefined for any other token.
 */
export function tableText(
  token: RtfToken,
  state: UnicodeState,
  byte: (value: number) => string = decodeByte,
): string | undefined {
  if (token.kind === 'control' && token.word === 'uc') {
    state.unicodeSkip = numberOf(token, 1);
    return '';
  }
  if (token.kind === 'control' && token.word === 'u') {
    const code = numberOf(token);
    state.skipping = state.unicodeSkip;
    return String.fromCharCode(code < 0 ? code + CODE_UNITS : code);
  }
  let text: string;
  if (token.kind === 'text') {
    text = token.text;
  } else if (token.kind === 'hex') {
    text = byte(token.byte);
  } else if (token.kind === 'symbol') {
    text = CONTROL_SYMBOLS[token.symbol] ?? '';
  } else {
    return undefined;
  }
  const skipped = skipFallback(text, state.skipping);
  state.skipping = skipped.skipping;
  return skipped.kept;
}

/**
 * The text of tokens that hold a name or an address, with that of the groups in them. A `\uc` in a
 * group ends with the group.
 *
 * @param tokens - The tokens.
 * @param unicodeSkip - The `\uc` in effect before them.
 * @param byte - Reads a `\'hh`.
 */
export function nestedText(
  tokens: readonly RtfToken[],
  unicodeSkip: number,
  byte?: (value: number) => string,
): string {
  const state: UnicodeState = { unicodeSkip, skipping: 0 };
  return tokens
    .map((token) =>
      token.kind === 'group'
        ? nestedText(token.tokens, state.unicodeSkip, byte)
        : (tableText(token, state, byte) ?? ''),
    )
    .join('');
}

/** The text of a table's group, such as `{\listname …}`, its first word left out. */
export function groupText(group: RtfGroup): string {
  const state: UnicodeState = { unicodeSkip: 1, skipping: 0 };
  return group.tokens
    .slice(1)
    .map((token) => tableText(token, state) ?? '')
    .join('');
}

/** A word's number, or `fallback` when it has none. */
export const numberOf = (word: RtfControl, fallback = 0) => word.parameter ?? fallback;

/** A word as a setting: its number, or `true` when it has none. */
export const settingOf = (word: RtfControl): number | true => word.parameter ?? true;

/**
 * Text after a `\u`, without the fallback characters the `\uc` before it said stand in for it:
 * what stays, and how many fallback characters are still to skip.
 */
export function skipFallback(text: string, skipping: number): { kept: string; skipping: number } {
  const skipped = Math.min(skipping, text.length);
  return { kept: text.slice(skipped), skipping: skipping - skipped };
}

/** The word a group starts with, if it starts with one. */
export function firstWord(group: RtfGroup): string | undefined {
  const [first] = group.tokens;
  return first?.kind === 'control' ? first.word : undefined;
}

/** A control word at the end of RTF, which what follows it may run on into. */
const ENDING_WORD = /\\[a-z]+(-?\d+)?$/i;

/**
 * RTF and what follows it, with a space between where RTF needs one: where the first ends in a
 * control word and the next would run on into it, as text does. As Scrivener writes them, words
 * go together (`\ls2\ilvl0\cf2 `), with a space only before text.
 */
export function joinRtf(rtf: string, next: string): string {
  return ENDING_WORD.test(rtf) && /^[a-z\d -]/i.test(next) ? `${rtf} ${next}` : rtf + next;
}

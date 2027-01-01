/**
 * What an RTF document holds that the reader does not take into the model. The reader passes over it
 * with no word, so a new write from the model would lose it.
 */
import { PICTURE_GROUPS } from './rich-text-pictures.ts';
import { SKIPPED } from './rich-text-reader.ts';
import { TABLE_GROUPS } from './rich-text-tables.ts';
import type { RichDocument } from './rich-text.ts';
import { readRtfSyntax } from './rtf-syntax.ts';
import type { RtfGroup, RtfToken } from './rtf-syntax.ts';
import { CONTROL_SYMBOLS, firstWord, nestedText } from './rtf-text.ts';

/** The words that the reader takes from each part of a table where it takes only some. */
const COLOR_WORDS = new Set(['colortbl', 'red', 'green', 'blue']);
const LEVEL_TEXT_WORDS = new Set(['leveltext', 'leveltemplateid', 'uc', 'u']);
const OVERRIDE_WORDS = new Set(['listoverride', 'listid', 'listoverridecount', 'ls']);
const INSTRUCTION_WORDS = new Set(['fldinst', 'uc', 'u']);

/** The groups that the reader takes from a list, and from one of its levels. */
const LIST_GROUPS = new Set(['listlevel', 'listname']);
const LEVEL_GROUPS = new Set(['levelmarker', 'leveltext', 'levelnumbers']);

/** A symbol that ends a paragraph, as macOS writes one. */
const LINE_ENDS = new Set(['\n', '\r']);

/** A group by its first word, as RTF writes the word. */
const nameOf = (group: RtfGroup) => `\\${firstWord(group) ?? '*'}`;

/** Text of a table that is more than what ends an entry or a line. */
const isWords = (token: RtfToken) => token.kind === 'text' && /[^;\s]/.test(token.text);

/** Whether tokens hold something that the reader takes as text, such as a letter or a picture. */
const holdsText = (tokens: RtfToken[]): boolean =>
  tokens.some(
    (token) =>
      (token.kind === 'group' &&
        (PICTURE_GROUPS.has(firstWord(token)) || holdsText(token.tokens))) ||
      (token.kind === 'control' && token.word === 'u') ||
      nestedText([token], 1).trim() !== '' ||
      (token.kind === 'text' && token.text.includes(' ')),
  );

/** Notes each thing that the reader leaves out, by its name in RTF. */
class LeftOut {
  readonly names = new Set<string>();
  readonly #colors: RichDocument['colors'];

  constructor(colors: RichDocument['colors']) {
    this.#colors = colors;
  }

  /** The document's text, and each group in it. */
  text(tokens: RtfToken[]): void {
    for (const token of tokens) {
      if (token.kind === 'group') {
        this.#group(token);
      } else if (token.kind === 'symbol') {
        const { symbol } = token;
        if (CONTROL_SYMBOLS[symbol] === undefined && !LINE_ENDS.has(symbol)) {
          this.names.add(`\\${symbol}`);
        }
      }
    }
  }

  #group(group: RtfGroup): void {
    const word = firstWord(group);
    if (word !== undefined && TABLE_GROUPS.has(word)) {
      this.#table(word, group);
    } else if (word === 'field') {
      this.#field(group);
    } else if (PICTURE_GROUPS.has(word)) {
      return;
    } else if (word !== 'listtext' && (group.ignorable || SKIPPED.has(String(word)))) {
      this.names.add(nameOf(group));
    } else {
      this.text(group.tokens);
    }
  }

  /** A field: its instruction, and the text that it shows. One that shows none is not in the model. */
  #field({ tokens }: RtfGroup): void {
    let shows = false;
    for (const token of tokens) {
      const word = token.kind === 'group' ? firstWord(token) : undefined;
      if (token.kind === 'group' && word === 'fldrslt') {
        shows ||= holdsText(token.tokens);
        this.text(token.tokens);
      } else if (token.kind === 'group' && word === 'fldinst') {
        this.#instruction(token.tokens);
      } else if (token.kind === 'group') {
        this.names.add(nameOf(token));
      } else if (token.kind === 'control' && token.word !== 'field') {
        this.names.add(`\\${token.word}`);
      }
    }
    if (!shows) {
      this.names.add('\\field with no text');
    }
  }

  #instruction(tokens: RtfToken[]): void {
    this.#words(tokens, INSTRUCTION_WORDS);
    for (const token of tokens) {
      if (token.kind === 'group') {
        this.#instruction(token.tokens);
      }
    }
  }

  /** Notes each word of a group that is not one of those that the reader takes. */
  #words(tokens: RtfToken[], taken: ReadonlySet<string>): void {
    for (const token of tokens) {
      if (token.kind === 'control' && !taken.has(token.word)) {
        this.names.add(`\\${token.word}`);
      }
    }
  }

  /** The groups of a group: notes each that the reader does not take, and gives those that it does. */
  #groups({ tokens }: RtfGroup, taken: ReadonlySet<string>): RtfGroup[] {
    const groups = tokens.filter((token) => token.kind === 'group');
    for (const group of groups.filter((each) => !taken.has(String(firstWord(each))))) {
      this.names.add(nameOf(group));
    }
    return groups.filter((each) => taken.has(String(firstWord(each))));
  }

  #table(word: string, group: RtfGroup): void {
    if (group.tokens.some(isWords) && word !== 'fonttbl') {
      this.names.add(`the words in \\${word}`);
    }
    if (word === 'fonttbl') {
      this.#fonts(group);
    } else if (word === 'colortbl') {
      this.#words(group.tokens, COLOR_WORDS);
      this.#groups(group, new Set());
    } else if (word === 'expandedcolortbl') {
      this.#exactColors(group);
    } else if (word === 'listtable') {
      for (const list of this.#groups(group, new Set(['list']))) {
        for (const level of this.#groups(list, LIST_GROUPS)) {
          this.#level(level);
        }
      }
    } else {
      for (const override of this.#groups(group, new Set(['listoverride']))) {
        this.#words(override.tokens, OVERRIDE_WORDS);
        this.#groups(override, new Set());
      }
    }
  }

  /** A font can be in a group of its own. A group in that one, such as `\falt`, is not taken. */
  #fonts(table: RtfGroup): void {
    for (const font of this.#groups(table, new Set(['f']))) {
      this.#groups(font, new Set());
    }
  }

  /** The exact colors: the reader takes one space and its values for each color of the table. */
  #exactColors({ tokens }: RtfGroup): void {
    this.#groups({ kind: 'group', ignorable: false, tokens }, new Set());
    let at = 0;
    let space: string | undefined;
    for (const token of tokens.slice(1)) {
      if (token.kind === 'text') {
        at += token.text.split(';').length - 1;
        space = token.text.includes(';') ? undefined : space;
      } else if (token.kind === 'control' && token.word !== 'c') {
        if (space !== undefined || !this.#colors[at]) {
          this.names.add(`\\${token.word}`);
        }
        space = token.word;
      }
    }
  }

  #level(level: RtfGroup): void {
    if (firstWord(level) !== 'listlevel') {
      return;
    }
    for (const group of this.#groups(level, LEVEL_GROUPS)) {
      if (firstWord(group) === 'leveltext') {
        this.#words(group.tokens, LEVEL_TEXT_WORDS);
      }
    }
  }
}

/**
 * What RTF holds that the reader does not take, each by its name in RTF, such as `\footnote`.
 *
 * @param source - The RTF.
 * @param document - The document that the reader read from it.
 */
export function leftOut(source: string, { colors }: RichDocument): string[] {
  const found = new LeftOut(colors);
  const tokens = readRtfSyntax(source);
  const [first] = tokens;
  found.text(first?.kind === 'group' ? [...first.tokens, ...tokens.slice(1)] : tokens);
  return [...found.names];
}

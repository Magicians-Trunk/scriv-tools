/**
 * The style of text that more than one style, or no style, could make. Some styles leave nothing
 * in the compiled text that tells them apart. A list style is one: a list's marker comes from the
 * paragraph's list, so a list item with no style compiles to the same text. Styles whose text
 * starts alike are another. The uncompile decides such text by two settings of the Source step.
 */
import { EditError } from '../edit/edit-pieces.ts';
import type { SourceSettings } from '../steps/source-settings.ts';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';

/** How the uncompile decides the style of text that more than one style, or no style, makes. */
export interface StyleFits {
  /**
   * Text that a style fits that writes no text, such as a list item and the project's list style,
   * comes back in that style. Off, it comes back in no style.
   */
  fitting: boolean;
  /** Map to style of original: text that edits or replaces a paragraph keeps its style, where it fits. */
  original: boolean;
  /** The styles that the format writes text for. Any other style writes nothing of its own. */
  marked: ReadonlySet<string>;
  /** The styles whose own spacing in the format writes no empty line, whatever a paragraph's is. */
  tight: ReadonlySet<string>;
  /** A list style ends its list, so a list with both bullets and numbers takes no list style. */
  endsLists: boolean;
  /** What the person picked for the texts of the file that several styles fit. */
  picked: readonly StyleAnswer[];
  /** What names the text that the uncompile reads, where that is not the item's own. */
  owner?: string;
  /** The texts that several styles fit, of the text that the uncompile reads now. */
  texts?: OpenTexts;
}

/** Which text of a compiled file it is, of those that several styles fit. */
export interface TextKey {
  /** The binder ID of the item that the text is in, or what names a new document or an item's notes. */
  in: string;
  /** The words of the text, or of its first paragraph. */
  words: string;
  /** How many such texts with the same words come before it there. */
  nth: number;
}

/** The style that the person picks for a text of a compiled file that several styles fit. */
export interface StyleAnswer extends TextKey {
  /** The compiled file, by its path now. */
  file: string;
  /** The style, one of those that fit. */
  style: string;
}

/** A text that several styles fit: a paragraph, or a run of them, which take one style. */
export interface OpenText extends TextKey {
  /** How many paragraphs of the run come after the first. */
  more: number;
  /** The styles that fit, each one a fix to choose. */
  styles: string[];
}

/** Whether two keys name one text. */
export const sameText = (a: TextKey, b: TextKey) =>
  a.in === b.in && a.words === b.words && a.nth === b.nth;

/** The settings for one file, with what the person picked for its texts. */
export const styleAnswered = (
  fits: StyleFits,
  file: string,
  answers: readonly StyleAnswer[],
): StyleFits => ({ ...fits, picked: answers.filter((each) => each.file === file) });

/** The texts of one item that several styles fit, as the read of its blocks in order meets them. */
export class OpenTexts {
  /** The texts that no answer gives a style. */
  readonly open: OpenText[] = [];
  readonly #owner: string;
  readonly #picked: readonly StyleAnswer[];
  /** How many texts start with each words. */
  readonly #counts = new Map<string, number>();
  #block = 0;
  /** The last text, with its style and the block that it ends at. */
  #last: { text: OpenText; style: string; block: number } | undefined;

  constructor(owner: string, picked: readonly StyleAnswer[] = []) {
    this.#owner = owner;
    this.#picked = picked;
  }

  /** Goes on to the next block. */
  next(): void {
    this.#block += 1;
  }

  /**
   * The style of the block, one of those that fit it: that of the run it goes on in, or what the
   * person picked, or else the first, until a pick.
   */
  styleOf(alike: readonly string[], words: string): string {
    const last = this.#last;
    if (last?.block === this.#block - 1 && alike.includes(last.style)) {
      last.block = this.#block;
      last.text.more += 1;
      return last.style;
    }
    const nth = this.#counts.get(words) ?? 0;
    this.#counts.set(words, nth + 1);
    const text: OpenText = { in: this.#owner, words, nth, more: 0, styles: [...alike] };
    const picked = this.#picked.find((each) => sameText(each, text) && alike.includes(each.style));
    if (picked === undefined) {
      this.open.push(text);
    }
    const style = picked?.style ?? alike[0]!;
    this.#last = { text, style, block: this.#block };
    return style;
  }
}

/**
 * The Source step's settings for the style of text, with what the format says of its styles. Each
 * setting is on where the settings do not turn it off, as in a compile with no Source settings.
 */
export function styleFitsIn(
  source: SourceSettings | undefined,
  format: Pick<StyleFits, 'marked' | 'tight' | 'endsLists'>,
): StyleFits {
  return {
    fitting: source?.fittingStyle ?? true,
    original: source?.originalStyle ?? true,
    ...format,
    picked: [],
  };
}

/** Texts that several styles fit, with no original to copy: no style wins. */
export class SeveralStylesError extends EditError {
  /** The texts, each with the styles that fit it. */
  readonly texts: readonly OpenText[];

  constructor(texts: readonly OpenText[]) {
    super(`The text fits the styles ${texts[0]!.styles.join(', ')}, and none of them wins.`);
    this.texts = texts;
  }
}

/**
 * What a read of a text now gives, where each text in it that several styles fit has its style.
 *
 * @param fits - The settings.
 * @param item - The binder ID of the item that the text is in.
 * @param read - Reads the text with the settings.
 * @throws {@link SeveralStylesError} Which names each text that no answer gives a style.
 */
export function withStylesPicked<T>(
  fits: StyleFits,
  item: string,
  read: (fits: StyleFits) => T,
): T {
  const texts = new OpenTexts(fits.owner ?? item, fits.picked);
  const made = read({ ...fits, texts });
  if (texts.open.length > 0) {
    throw new SeveralStylesError(texts.open);
  }
  return made;
}

/**
 * The style of a block that more than one style, or no style, could make. Those are the styles
 * whose text starts it alike, or else the style its Markdown means where that style writes no text,
 * which no style makes alike too. While Map to style of original is on, a block that edits or
 * replaces a paragraph keeps that paragraph's style where it is one of those. Else one style comes
 * back where the toggle is on, and none where it is off. Several leave the text open, since none of
 * them wins.
 *
 * @param alike - The styles whose text starts the block alike, two or more, if any.
 * @param meant - The style that the block's Markdown means, if any.
 * @param was - The paragraph that the block edits or replaces, if any.
 * @param fits - The settings, and the styles that the format writes text for.
 * @param usual - The style that the block takes where no other style could make it.
 * @param words - The words of the block, which name it for the style that the person picks.
 * @throws {@link SeveralStylesError} Where several styles fit, no original decides, and `fits` holds
 *   no texts.
 */
export function fittedStyle(
  alike: readonly string[] | undefined,
  meant: string | undefined,
  was: WrittenParagraph | undefined,
  fits: StyleFits,
  usual: string | undefined,
  words: () => string,
): string | undefined {
  const unmarked = (style: string | undefined) => style === undefined || !fits.marked.has(style);
  if (alike === undefined && (meant === undefined || !unmarked(meant))) {
    return usual;
  }
  const kept = was?.style;
  const fitsKept =
    alike === undefined ? unmarked(kept) : kept !== undefined && alike.includes(kept);
  if (fits.original && was !== undefined && fitsKept) {
    return kept;
  }
  if (alike !== undefined) {
    if (fits.texts === undefined) {
      const text = { in: '', words: words(), nth: 0, more: 0, styles: [...alike] };
      throw new SeveralStylesError([text]);
    }
    return fits.texts.styleOf(alike, words());
  }
  return fits.fitting ? meant : undefined;
}

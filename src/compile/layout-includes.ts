/**
 * The includes in a section layout's own text. Each brings in the whole section of the document that
 * it names, with the heading and the footnotes, or the text of a file.
 */
import type { Rendered } from '../document/document-text.ts';
import { includedTitle } from '../document/link-placeholders.ts';
import type { Footnote, NoteCount } from './output.ts';
import { countAfter } from './output.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import { parsePlaceholders } from './placeholder-syntax.ts';
import type { PlaceholderPart } from './placeholder-syntax.ts';
import { settingStop } from './register/setting-stop.ts';
import type { SectionLayout } from './section-layout.ts';

/** A part of a section layout that holds text of its own. */
export type LayoutPart = 'prefix' | 'titlePrefix' | 'titleSuffix' | 'suffix';

/** What a render gives beside its text. */
export type RenderedExtras = Omit<Rendered, 'text'>;

/**
 * Renders what an include names, its footnotes numbered after `notesBefore`. `at` is a name for the
 * include that no other in the compile has.
 */
export type IncludeSection = (
  name: string,
  notesBefore: NoteCount,
  at: string,
) => Promise<Rendered>;

/** The parts of a layout's text that an include with a plain name is in, by the part of the layout. */
const partsIn = ({
  prefixLines,
  suffixLines,
  titles,
}: SectionLayout): Record<LayoutPart, PlaceholderPart[]> => ({
  prefix: prefixLines.flat(),
  titlePrefix: titles.prefix,
  titleSuffix: titles.suffix,
  suffix: suffixLines.flat(),
});

/** The names that the includes in some text give, in order. */
const namesIn = (parts: readonly PlaceholderPart[]): string[] =>
  parts.flatMap((part) => includedTitle(part) || []);

/** The names that the includes in a layout's own text give. */
export const layoutIncludeNames = (layout: SectionLayout): string[] =>
  namesIn(Object.values(partsIn(layout)).flat());

/** What the includes in one text bring in, read in the order in which the text writes them. */
export class LayoutIncludes {
  private readonly include: IncludeSection;
  private readonly notesBefore: NoteCount;
  private readonly at: string;
  private readonly texts: Record<LayoutPart, (BoundText | undefined)[]> = {
    prefix: [],
    suffix: [],
    titlePrefix: [],
    titleSuffix: [],
  };
  private readonly notes: Footnote[] = [];
  private readonly extras: RenderedExtras[] = [];
  private count = 0;

  /**
   * @param include - Renders what one include names.
   * @param notesBefore - The footnotes before the text.
   * @param at - A name for the text that no other in the compile has.
   */
  constructor(include: IncludeSection, notesBefore: NoteCount, at: string) {
    this.include = include;
    this.notesBefore = notesBefore;
    this.at = at;
  }

  /** The footnotes before what comes next. */
  counted(): NoteCount {
    return countAfter(this.notesBefore, this.notes);
  }

  /** Takes in the footnotes, and the rest, of what the section itself holds. */
  add(extras: RenderedExtras): void {
    this.notes.push(...extras.notes);
    this.extras.push(extras);
  }

  /** Renders the includes of one part. */
  async read(part: LayoutPart, parts: readonly PlaceholderPart[]): Promise<void> {
    const texts: (BoundText | undefined)[] = [];
    for (const name of namesIn(parts)) {
      this.count += 1;
      const { text, ...extras } = await this.include(
        name,
        this.counted(),
        `${this.at}/${this.count}`,
      );
      this.add(extras);
      texts.push(text);
    }
    this.texts[part] = texts;
  }

  /** Renders the includes that a layout writes before the item's text. */
  async readAbove(layout: SectionLayout): Promise<void> {
    const parts = partsIn(layout);
    const title = ['titlePrefix', 'titleSuffix'] as const;
    const order = layout.prefixAfterTitle
      ? ([...title, 'prefix'] as const)
      : (['prefix', ...title] as const);
    for (const part of order) {
      await this.read(part, parts[part]);
    }
  }

  /** Renders the includes that a layout writes after the item's text. */
  async readBelow(layout: SectionLayout): Promise<void> {
    const { suffix } = partsIn(layout);
    if (layout.suffixAfterSubdocuments && namesIn(suffix).length > 0) {
      throw settingStop(
        'placeholders-pages/include-outside-text',
        `an include in the suffix that section layout "${layout.name}" places after the subdocuments`,
        'Take the include out of the suffix, or place the suffix before the subdocuments',
      );
    }
    await this.read('suffix', suffix);
  }

  /** The text of a part, with each include that names something in place of its placeholder. */
  fill(part: LayoutPart, text: BoundText): BoundText {
    const places = parsePlaceholders(text.text).filter((piece) => includedTitle(piece));
    return text.edit(
      places.flatMap((piece, index) => {
        const included = this.texts[part][index];
        return included && piece.kind !== 'text'
          ? [{ start: piece.start, end: piece.end, text: included.text, marks: included.marks }]
          : [];
      }),
    );
  }

  /** What all of it gives beside its text, in order. */
  rendered(): RenderedExtras {
    return {
      notes: this.notes,
      leftAsWritten: this.extras.flatMap(({ leftAsWritten }) => leftAsWritten),
      missingImages: this.extras.flatMap(({ missingImages }) => missingImages),
      fenceEnds: this.extras.flatMap(({ fenceEnds }) => fenceEnds),
    };
  }
}

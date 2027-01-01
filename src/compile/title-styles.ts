/** The format styles on a section's title line: what they write around and between its parts. */
import {
  changesText,
  checkSeveral,
  partStyleStop,
  writesEndsAlone,
} from '../document/layout-text-style.ts';
import { lineMarker, styleEnds } from '../document/paragraph-styles.ts';
import { styleNamed } from './style-named.ts';
import type { CompileFormat } from './compile-format.ts';
import { PART_STYLE_SETTINGS } from './layout-styles.ts';
import { partsText } from './placeholder-syntax.ts';
import type { PlaceholderPart } from './placeholder-syntax.ts';
import { UnsupportedError } from '../project/unsupported.ts';
import type { SectionLayout } from './section-layout.ts';

/** A title line's texts beside its title, in the order that the line writes them. */
export interface TitleLine {
  /** What a paragraph style writes at the start of the line. */
  start: string;
  /** The title prefix, in its style. */
  prefix: string;
  /** What a style writes just before the title. */
  opens: string;
  /** Whether a style deletes the title. */
  deleted: boolean;
  /** What a style writes just after the title. */
  closes: string;
  /** The title suffix, in its style. */
  suffix: string;
  /** What a paragraph style writes at the end of the line. */
  end: string;
  /** What the style of the prefix and of the suffix writes before it. */
  opensPart: Record<'prefix' | 'suffix', string>;
}

/** What a title line holds. */
export interface TitleForm {
  /** Whether it holds a title, or its prefix and suffix alone. */
  hasTitle: boolean;
}

/** The parts of a title line, in its order. */
const TITLE_PARTS = ['titlePrefix', 'title', 'titleSuffix'] as const;

/** A part of a title line. */
type TitlePart = (typeof TITLE_PARTS)[number];

/** A part of a title line that writes something, in its character style. */
interface Segment {
  part: TitlePart;
  /** The spaces before its text, which its style leaves out. */
  lead: string;
  /** Its text. The title's is not here. */
  text: string;
  /** The spaces after its text, which its character style leaves out where it ends there. */
  trail: string;
  /** Its character style, where that changes the text. */
  style?: string;
  /** Whether hashes come between it and the part before it. */
  apart: boolean;
}

/** The spaces that start the text parts at the front of `parts`, and the parts after them. */
function leadingSpaces(parts: readonly PlaceholderPart[]): {
  lead: string;
  rest: PlaceholderPart[];
} {
  let lead = '';
  for (const [index, part] of parts.entries()) {
    if (part.kind !== 'text') {
      return { lead, rest: parts.slice(index) };
    }
    const text = part.text.trimStart();
    lead += part.text.slice(0, part.text.length - text.length);
    if (text !== '') {
      return { lead, rest: [{ kind: 'text', text }, ...parts.slice(index + 1)] };
    }
  }
  return { lead, rest: [] };
}

/** The parts with the spaces that end their last text part apart. */
function trailingSpaces(parts: readonly PlaceholderPart[]): {
  rest: PlaceholderPart[];
  trail: string;
} {
  const last = parts.at(-1);
  if (last?.kind !== 'text') {
    return { rest: [...parts], trail: '' };
  }
  const text = last.text.trimEnd();
  return {
    rest: [...parts.slice(0, -1), { kind: 'text', text }],
    trail: last.text.slice(text.length),
  };
}

/** The parts of a title line that write something. A style leaves out a part's spaces at its ends. */
function segmentsOf(
  layout: SectionLayout,
  format: CompileFormat,
  { hasTitle }: TitleForm,
): Segment[] {
  const { titles, styles } = layout;
  const hashed = titles.hashCount !== 0 && !titles.runIn;
  const typed = { titlePrefix: titles.prefix, title: [], titleSuffix: titles.suffix };
  const apart = {
    titlePrefix: false,
    title: hashed && !titles.prefixInsideHashes,
    titleSuffix: hashed && !titles.suffixInsideHashes && format.addClosingHashes,
  };
  return TITLE_PARTS.flatMap((part): Segment[] => {
    const { lead, rest: after } = leadingSpaces(typed[part]);
    const { rest, trail } = trailingSpaces(after);
    const text = partsText(rest);
    if (text === '' && !(part === 'title' && hasTitle)) {
      return lead === '' ? [] : [{ part, lead, text: '', trail, apart: apart[part] }];
    }
    const style = styles[part]?.character;
    const styled = changesText(style, format, 'character') ? { style: style! } : {};
    return [{ part, lead, text, trail, apart: apart[part], ...styled }];
  });
}

/**
 * Whether a part's character style runs on from the part before: the same style, with no hashes and
 * no spaces between them. It then writes its prefix and suffix once.
 */
const joins = (one: Segment | undefined, next: Segment | undefined) =>
  one?.style !== undefined && one.style === next?.style && !next.apart && next.lead === '';

/** What a paragraph style writes at the ends of a title line that is all in it. */
function wholeLineEnds(
  name: string,
  format: CompileFormat,
  segments: readonly Segment[],
): Pick<TitleLine, 'start' | 'end'> | undefined {
  const style = format.styles.get(name)!;
  const paraSuffix = style.paraSuffix ?? '';
  const eachLine = `${lineMarker(name, format)}${style.paraPrefix}${paraSuffix}`;
  const several = segments.some(({ lead, text, trail }) => `${lead}${text}${trail}`.includes('\n'));
  if (style.deleteText || (several && eachLine !== '')) {
    return undefined;
  }
  return {
    start: `${lineMarker(name, format)}${style.prefix}${style.paraPrefix}`,
    end: `${paraSuffix}${style.suffix}`,
  };
}

/**
 * What a paragraph style writes at the ends of a title line. On a heading, the style of the line's
 * first part writes its prefix before the hashes, and no suffix. A style of a later part writes
 * nothing. A line that is all in one style has both ends where it has no hashes. No sample shows
 * another line, so the compile stops there.
 */
function lineEnds(
  layout: SectionLayout,
  format: CompileFormat,
  segments: readonly Segment[],
): Pick<TitleLine, 'start' | 'end'> {
  const { titles, styles } = layout;
  const names = segments.map(({ part }) => styles[part]?.paragraph);
  const at = names.findIndex((name) => changesText(name, format));
  if (at === -1) {
    return { start: '', end: '' };
  }
  const name = names[at]!;
  const isWhole = names.every((each) => each === name);
  if (titles.hashCount !== 0 && !titles.runIn) {
    if (!isWhole && names.every((each) => writesEndsAlone(each, format))) {
      return { start: at === 0 ? format.styles.get(name)!.prefix : '', end: '' };
    }
  } else if (isWhole && !titles.runIn) {
    const ends = wholeLineEnds(name, format, segments);
    if (ends) {
      return ends;
    }
  }
  throw partStyleStop(
    PART_STYLE_SETTINGS[segments[at]!.part],
    name,
    `a title of section layout "${layout.name}"`,
  );
}

/**
 * The texts of a section's title line in the styles that its layout gives them. A character style
 * writes its prefix and suffix around the longest text in it, so one that goes on from a part to the
 * next writes them once.
 *
 * @param layout - The section's layout.
 * @param format - The format, which holds the styles.
 * @param form - What the line holds.
 * @throws {@link UnsupportedError} On a style that no sample or text shows on a title.
 */
export function titleLine(
  layout: SectionLayout,
  format: CompileFormat,
  form: TitleForm,
): TitleLine {
  const segments = segmentsOf(layout, format, form);
  for (const { part } of segments) {
    const styles = layout.styles[part];
    if (styles) {
      checkSeveral({ ...styles, setting: PART_STYLE_SETTINGS[part] }, format);
    }
  }
  const line: TitleLine = {
    ...lineEnds(layout, format, segments),
    prefix: '',
    opens: '',
    deleted: false,
    closes: '',
    suffix: '',
    opensPart: { prefix: '', suffix: '' },
  };
  let written = '';
  for (const [at, { part, lead, text, trail, style: name }] of segments.entries()) {
    const style = styleNamed(format, name, 'character');
    const styleText = style && styleEnds({ name: name!, style }, format);
    const open = styleText && !joins(segments[at - 1], segments[at]) ? styleText.open : '';
    const isOpen = joins(segments[at], segments[at + 1]);
    const close = styleText && !isOpen ? styleText.close : '';
    const inside = isOpen ? `${text}${trail}` : `${text}${close}${trail}`;
    const kept = style?.deleteText ? '' : `${open}${inside}`;
    written += part === 'title' && !style?.deleteText ? 'title' : `${lead}${kept}`;
    if (part === 'title') {
      line.deleted = style?.deleteText === true;
      line.opens = line.deleted ? '' : open;
      line.closes = line.deleted ? '' : close;
    } else {
      const side = part === 'titlePrefix' ? 'prefix' : 'suffix';
      line[side] = `${lead}${kept}`;
      line.opensPart[side] = open;
    }
  }
  // A heading keeps its hashes with nothing after them.
  const isHeading = layout.titles.hashCount !== 0 && !layout.titles.runIn;
  if (!isHeading && segments.some(({ style }) => style !== undefined) && written.trim() === '') {
    throw new UnsupportedError(
      `styles that delete the whole title of section layout "${layout.name}"`,
      'Turn off Title in the section layout, and take out its title prefix and suffix',
    );
  }
  return line;
}

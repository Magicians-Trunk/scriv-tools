/**
 * The paragraph style and the character style that a layout's design gives a part, and how the
 * format's sample of the part holds them.
 */
import { z } from 'zod';
import { readDocumentText } from '../document/document.ts';
import { setParagraphStyle } from '../edit/edit.ts';
import { styleMarker } from '../edit/edit-markers.ts';
import { styleRange } from '../edit/edit-styles.ts';
import { EditError, firstText } from '../edit/edit-pieces.ts';
import type { Styles } from '../edit/edit-pieces.ts';
import { STYLE_TYPES } from '../project/project-styles.ts';
import { headingTagOf, markupText } from '../rtf/markup.ts';
import type { MarkupNode } from '../rtf/markup.ts';
import type { ProjectStyle } from '../project/project-styles.ts';
import { LAYOUT_PARTS, layoutStyles } from './layout-styles.ts';
import { known } from './schema-refusals.ts';
import type {
  FormatStyleModel,
  FormattingSample,
  SectionLayoutModel,
} from './scrformat-layouts.ts';

/** The schema of a style on each part of a layout, by the style's ID, or `''` for none. */
export const partStylesDesignSchema = z.strictObject({
  /** The style of the title. */
  title: z.string().optional(),
  /** The style of the title's prefix. */
  titlePrefix: z.string().optional(),
  /** The style of the title's suffix. */
  titleSuffix: z.string().optional(),
  /** The style of the metadata. */
  metadata: z.string().optional(),
  /** The style of the synopsis. */
  synopsis: z.string().optional(),
  /** The style of the notes, which the compile takes with Override text and notes formatting on. */
  notes: z.string().optional(),
  /** The style of the text, which the compile takes with Override text and notes formatting on. */
  text: z.string().optional(),
  /** The style of the subtitles. */
  subtitles: z.string().optional(),
});

/** A style on each part of a layout. See `partStylesDesignSchema`. */
export type PartStylesDesign = z.infer<typeof partStylesDesignSchema>;

/**
 * The styles of a layout's parts, by their kind. Each leaves out a part with no sample, and one in
 * more than one style of a kind, which a design can only replace.
 */
export interface LayoutPartStyles {
  /** The paragraph style of each part. */
  partStyles: PartStylesDesign;
  /** The character style of each part, which goes around its paragraph style. */
  characterStyles: PartStylesDesign;
}

/** The look of a style's own markers in a sample that Scrivener wrote. */
const MARKER_LOOK = firstText(
  readDocumentText(
    '{\\rtf1\\ansi\\ansicpg1252{\\fonttbl\\f0\\fswiss\\fcharset0 Helvetica;}\n\\f0\\fs24 \\cf0 x}',
  ).paragraphs[0]!.content,
)!.format;

/** The styles of a layout's parts, as a design gives them. */
export function partStylesDesign({ formatting }: SectionLayoutModel): LayoutPartStyles {
  // The compile reads the text's style only with the override on, and the format keeps it either way.
  const styles = layoutStyles({ ...formatting, override: true }, String);
  const design: LayoutPartStyles = { partStyles: {}, characterStyles: {} };
  for (const part of LAYOUT_PARTS) {
    const { paragraph = '', character = '', several } = styles[part] ?? {};
    if (formatting?.[part] && several === undefined) {
      design.partStyles[part] = paragraph;
      design.characterStyles[part] = character;
    }
  }
  return design;
}

/** Those of a layout's part styles that a format has. */
export function knownPartStyles(
  styles: readonly FormatStyleModel[],
  { partStyles, characterStyles }: LayoutPartStyles,
): LayoutPartStyles {
  const held = (given: PartStylesDesign): PartStylesDesign =>
    Object.fromEntries(
      Object.entries(given).filter(([, wanted]) => styles.some(({ id }) => id === wanted)),
    );
  return { partStyles: held(partStyles), characterStyles: held(characterStyles) };
}

/** Leaves a sample in these of its styles alone, in this order. The markers of the others go. */
function keepStyles(sample: FormattingSample, kept: string[]) {
  const was = sample.styleIds ?? [];
  for (const paragraph of sample.document.paragraphs) {
    paragraph.content = paragraph.content.flatMap((node): MarkupNode[] => {
      if (node.kind !== 'style') {
        return [node];
      }
      const at = kept.indexOf(was[node.index]!);
      return at === -1 ? [] : [styleMarker(node.scope, at, node.closing, node.format)];
    });
  }
  if (kept.length > 0) {
    sample.styleIds = kept;
  } else {
    delete sample.styleIds;
  }
}

/**
 * Takes a style that the format no longer has off each part of a layout: its ID and its codes. The
 * text keeps the style's look, as text does where Scrivener deletes its style.
 */
export function dropPartStyle({ formatting }: SectionLayoutModel, gone: string): void {
  for (const part of LAYOUT_PARTS) {
    const sample = formatting?.[part];
    if (sample?.styleIds?.includes(gone)) {
      keepStyles(
        sample,
        sample.styleIds.filter((id) => id !== gone),
      );
    }
  }
}

/** One of each kind of style. */
interface KindsOf<Of> {
  paragraph: Of;
  character: Of;
}

/** A format's style, as the edit of a paragraph takes a project's. */
const asStyle = (
  { name, id, type, fontChange, format }: FormatStyleModel,
  sample: FormattingSample,
): ProjectStyle => ({
  name,
  id,
  type: known(STYLE_TYPES, type, `the type of the style "${name}"`),
  ...(fontChange === undefined ? {} : { fontChange }),
  // A style with no formatting of its own leaves the sample's.
  format: format ?? sample.document,
});

/** What stands in a paragraph of a sample, from its start to its end. */
const SAMPLE_ORDER = ['heading', 'character', 'inner', 'characterEnd', 'headingEnd'] as const;

/** Where a node stands in a paragraph of a sample. */
function placeOf(node: MarkupNode): (typeof SAMPLE_ORDER)[number] {
  if (node.kind === 'style' && node.scope === 'character') {
    return node.closing ? 'characterEnd' : 'character';
  }
  const heading = headingTagOf(node);
  if (heading === undefined) {
    return 'inner';
  }
  return heading.closing ? 'headingEnd' : 'heading';
}

/**
 * A paragraph's nodes in the order that every format of Scrivener's has: the character style goes
 * around the paragraph style, and a heading around both. A document has them the other way round.
 */
const inSampleOrder = (content: readonly MarkupNode[]): MarkupNode[] =>
  SAMPLE_ORDER.flatMap((place) => content.filter((node) => placeOf(node) === place));

/**
 * Puts a sample in a new style of either kind or of both, with the markers as Scrivener's own formats
 * hold them. A style that it has stays, and is not put on again.
 */
function styleSample(
  sample: FormattingSample,
  { paragraph: around, character }: KindsOf<FormatStyleModel | undefined>,
  files: Styles['files'],
) {
  const { document } = sample;
  document.styleIds = sample.styleIds ?? [];
  const named = [around, character].flatMap((style) => (style ? [asStyle(style, sample)] : []));
  const styles: Styles = { styles: named, files };
  for (const [at, { content }] of document.paragraphs.entries()) {
    const range = { start: 0, end: markupText(content).length };
    if (around) {
      setParagraphStyle(styles, document, at, around.name);
    }
    if (character) {
      styleRange(styles, document, at, range, character.name);
    }
  }
  for (const paragraph of document.paragraphs) {
    const { bold, italic } = firstText(paragraph.content)?.format ?? {};
    // Where its text is bold or italic, a marker after it says that the look ends.
    const after = {
      ...MARKER_LOOK,
      ...(bold ? { bold: false } : {}),
      ...(italic ? { italic: false } : {}),
    };
    let isAfter = false;
    paragraph.content = inSampleOrder(paragraph.content).map((node) => {
      if (node.kind === 'style' || node.kind === 'tag') {
        return { ...node, format: isAfter ? after : MARKER_LOOK };
      }
      isAfter = true;
      return node;
    });
    paragraph.end = { ...paragraph.end, format: after };
  }
  const ids = document.styleIds;
  sample.styleIds = ids;
  document.styleIds = [];
  // Scrivener lists the paragraph style before the character style that goes around it.
  const isAdded = (id: string) => id === around?.id;
  keepStyles(sample, [...ids.filter(isAdded), ...ids.filter((id) => !isAdded(id))]);
}

/** The format's style that a part takes of one kind, where the part does not have it yet. */
function newStyle(
  styles: readonly FormatStyleModel[],
  kind: keyof KindsOf<string>,
  wanted: string | undefined,
  held: string | undefined,
): FormatStyleModel | undefined {
  if (!wanted || wanted === held) {
    return undefined;
  }
  const style = styles.find(({ id }) => id === wanted);
  if (!style) {
    throw new EditError(`The format has no style with the ID "${wanted}".`);
  }
  if ((style.type === 'Char') !== (kind === 'character')) {
    throw new EditError(
      kind === 'character'
        ? `The style "${style.name}" styles paragraphs, and this takes a character style.`
        : `The style "${style.name}" styles only characters, and this takes a paragraph style.`,
    );
  }
  return style;
}

/**
 * Puts the parts of a layout in the styles that a design gives, and touches only the parts whose
 * styles differ. A part that only loses a style keeps its look, as text does in Scrivener.
 *
 * @throws {@link EditError} On a part with no sample, and on a style that the format lacks or that is
 *   of the other kind.
 */
export function setPartStyles(
  model: SectionLayoutModel,
  { partStyles, characterStyles }: LayoutPartStyles,
  styles: readonly FormatStyleModel[],
  files: Styles['files'],
): void {
  const was = partStylesDesign(model);
  for (const part of LAYOUT_PARTS) {
    const held = { paragraph: was.partStyles[part], character: was.characterStyles[part] };
    const { paragraph = held.paragraph, character = held.character } = {
      paragraph: partStyles[part],
      character: characterStyles[part],
    };
    if (paragraph === held.paragraph && character === held.character) {
      continue;
    }
    const sample = model.formatting?.[part];
    if (!sample) {
      throw new EditError(`The layout "${model.name}" has no sample of that part to style.`);
    }
    const added = {
      paragraph: newStyle(styles, 'paragraph', paragraph, held.paragraph),
      character: newStyle(styles, 'character', character, held.character),
    };
    const isLeft = (id: string) =>
      (id === paragraph && !added.paragraph) || (id === character && !added.character);
    keepStyles(sample, (sample.styleIds ?? []).filter(isLeft));
    if (added.paragraph || added.character) {
      styleSample(sample, added, files);
    }
  }
}

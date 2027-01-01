import type { EscapedMarks } from '../rtf/markdown-escapes.ts';
import { keepsText } from '../binder/binder-item.ts';
import type { BinderItem } from '../binder/binder-item.ts';
import type { MatterKind } from './compile-contents.ts';
import type { FenceEnd } from './code-fences.ts';
import type { CompileInput } from '../project/model.ts';
import { casedPart } from './cased-part.ts';
import { compiledSynopsis } from './compiled-synopsis.ts';
import type { FilledSeparator } from './separator-images.ts';
import { backLinkOf, lineAbove } from './back-links.ts';
import { withJoinedSuffix } from './section-edges.ts';
import { inCase } from './section-layout.ts';
import { deferredText, isEmptyLine, writesNothing } from './layout-lines.ts';
import { assembleSection } from './section-assembly.ts';
import { doublesTitleSpace } from './title-space.ts';
import type { LetterCase, SectionLayout } from './section-layout.ts';
import type { MissingImage } from '../document/compiled-images.ts';
import { renderText } from '../document/document-text.ts';
import type { Rendered, TextLayout } from '../document/document-text.ts';
import { UnsupportedError } from '../project/unsupported.ts';
import type { Field, HeadingPart, Subtitle } from '../rtf/bound-marks.ts';
import { BoundText } from '../rtf/bound-text.ts';
import { countAfter, NO_NOTES } from './output.ts';
import type { Footnote, NoteCount } from './output.ts';
import { LayoutIncludes } from './layout-includes.ts';
import type { IncludeSection } from './layout-includes.ts';
import { layoutStyleOf, partText, subtitleEnds } from './part-text.ts';
import { sectionShapers } from './section-shapers.ts';
import { shapedBy } from './shapers.ts';
import type { SubtitleEnds } from './part-text.ts';
import { metadataPart } from './layout-metadata.ts';

/** One compiled binder item. */
export interface Entry {
  /** The binder item. */
  item: BinderItem;
  /** What the item is called: its title, or with none, the name Scrivener gives it from its text. */
  name: string;
  /** Its title: its own, or the name in its place with Include placeholder titles on. */
  title?: string;
  /** The marks that the compile escapes in its text, if any. */
  escapes?: EscapedMarks;
  /** How deep it is in the compile, from 1 for the top items. */
  level: number;
  /** Which matter folder it is in, if it is in one. */
  matter?: MatterKind;
  /** The section layout it takes, when its section type has one. */
  layout?: SectionLayout;
  /** The item's compiled text: before replacements and placeholders, then after. */
  text: BoundText;
  /** The hierarchical numbering placeholder the item uses, which sets its number. */
  numbering?: string;
  /** Its text restarts the hierarchical numbers, from the item on. */
  restarts?: true;
  /** When the item's text ends with a list, the line breaks after it. */
  breaksAfterList?: number;
  /** The item's text ends with a footnote. */
  endsWithNote?: boolean;
  /** The empty lines its prefix dropped, as nothing came after it. */
  droppedBreaks?: number;
  /** It starts with a heading. */
  headed?: boolean;
}

/**
 * A compiled item, its text evaluated, but not yet written. With it comes the layout's suffix,
 * when it waits for the item's subdocuments: its leading line breaks, and the rest, evaluated.
 */
export interface PreparedSection extends Entry {
  /** The file that it goes in, in a compile to many files. `NO_FILE` where it goes in none. */
  file?: string;
  /** The custom separator before it, as the format has it, and filled in for the section. */
  separator?: {
    /** The separator as the format has it. */
    typed: string;
    /** The separator with its placeholders filled in for the section. */
    filled: FilledSeparator;
  };
  /** The layout's suffix, when it waits for the item's subdocuments. */
  lateSuffix?: {
    /** The line breaks the suffix starts with. */
    breaks: number;
    /** The rest of the suffix, evaluated. */
    rest: BoundText;
  };
  /** Convert rich text to MultiMarkdown wrote it. */
  converted?: true;
}

/** A section: its text, never nothing, with its footnotes and what it leaves as written. */
export interface RenderedSection extends Rendered {
  text: BoundText;
  /** The empty lines a prefix with nothing after it dropped, which a custom separator keeps. */
  droppedBreaks?: number;
  /** It starts with a heading. */
  headed?: boolean;
}

/**
 * Warns where a layout's title has spacing of its own and something other than the document's ID
 * follows it: Scrivener's outputs show only the space before an ID.
 */
function warnOfTitleSpace(
  { format, settings, leftOut }: CompileInput,
  layout: SectionLayout,
  hasParts: boolean,
  hasLink: boolean,
): void {
  const isFollowed = hasParts || (layout.prefixAfterTitle && !writesNothing(layout.prefixLines));
  const hasId = hasLink && settings.backLinks === 'id';
  if (isFollowed && !hasId && doublesTitleSpace(layout, format)) {
    leftOut.add('section-layouts/title-spacing-no-link', `the section layout "${layout.name}"`);
  }
}

/**
 * What marks each part of a section's heading, so that links to the section can name it, with the case
 * that the layout gives it, and with the settings that shaped it. The placeholders of the prefix and
 * of the suffix take their case when the compile evaluates them.
 */
function headingParts(
  { id }: BinderItem,
  { titles }: SectionLayout,
  hashes: string,
  shaped: ReturnType<typeof sectionShapers>,
) {
  // Only a title with hashes has a line of its own that its prefix can be above.
  const prefixApart = !titles.prefixInsideHashes && !titles.runIn && hashes !== '';
  return (content: BoundText, name: HeadingPart['part'], letters: LetterCase = 'Normal') =>
    shaped.title(
      BoundText.headingPart(content, id, name, {
        ...(letters === 'Normal' ? {} : { letters }),
        ...(name === 'prefix' && prefixApart ? { outside: true } : {}),
      }),
      name,
    );
}

/**
 * An item's section: the layout's prefix, its title, then its metadata, synopsis, notes and text,
 * then the layout's suffix (unless it waits for the item's subdocuments). Its footnotes number
 * from after the compile's `notesBefore`, with those of what the layout includes. `include` renders
 * that.
 *
 * @throws Error When the read of a document fails, which names its file.
 */
export async function sectionContent(
  input: CompileInput,
  item: BinderItem,
  level: number,
  layout: SectionLayout | undefined,
  itemTitle: string | undefined,
  notesBefore: NoteCount,
  include: { section: IncludeSection; at: string },
): Promise<RenderedSection> {
  const backLink = shapedLink(input, backLinkOf(input, item, layout));
  if (!layout) {
    const { text, ...rendered } = await itemText(
      input,
      item,
      { under: lineAbove(input) },
      notesBefore,
    );
    const start = backLink ? [backLink.text, backLink.end] : [];
    return { ...rendered, text: BoundText.join([...start, text ?? '']) };
  }
  const titles = layout.titles;
  // Without a title, from the layout or the item, a title prefix or suffix still makes a heading,
  // with no title in it.
  const decorated = titles.prefix.length > 0 || titles.suffix.length > 0;
  const own = layout.includeTitles ? itemTitle : undefined;
  const title = own ?? (decorated ? '' : undefined);
  const titleFollows = title !== undefined && !layout.prefixAfterTitle;
  // A prefix that ends in no paragraph break runs into the paragraph after it, which takes its
  // spacing.
  const last = layout.prefixLines.at(-1);
  const runsIn = !titleFollows && last !== undefined && !isEmptyLine(last);
  const includes = new LayoutIncludes(include.section, notesBefore, include.at);
  await includes.readAbove(layout);
  const { parts, ...extras } = await sectionParts(input, item, layout, includes.counted(), runsIn);
  includes.add(extras);
  const joined = withJoinedSuffix(layout, title !== undefined || parts.length > 0);
  await includes.readBelow(joined);
  const hashes = '#'.repeat(titles.hashCount ?? level);
  const shaped = sectionShapers(input, layout, item);
  const part = headingParts(item, layout, hashes, shaped);
  const { written, droppedBreaks, headed } = assembleSection<string | BoundText>(
    joined,
    input.format,
    {
      // The compile evaluates the placeholders of the layout's own text after the replacements.
      layoutText: (text, marks, name = 'suffix') =>
        shaped.own(includes.fill(name, deferredText(text, marks)), name),
      titlePart: (text, name, open) =>
        part(
          includes.fill(
            name === 'prefix' ? 'titlePrefix' : 'titleSuffix',
            casedPart(BoundText.deferred(text), layout, name, open),
          ),
          name,
          name === 'prefix' ? titles.prefixCase : titles.suffixCase,
        ),
      spacing: shaped.spacing,
      title:
        title === undefined
          ? undefined
          : part(BoundText.of(inCase(title, titles.titleCase)), 'title', titles.titleCase),
      hasTitle: title !== undefined && title !== '',
      hashes: hashes ? shaped.hashes(hashes) : undefined,
      // A part counts though it writes nothing, as text a style deletes does.
      backLink,
      parts: parts.length > 0 ? BoundText.join(parts, '\n\n') : undefined,
    },
  );
  if (title !== undefined && hashes !== '') {
    warnOfTitleSpace(input, layout, parts.length > 0, backLink !== undefined);
  }
  const rendered = includes.rendered();
  return {
    text: BoundText.join(written),
    ...rendered,
    missingImages: [...rendered.missingImages, ...(layout.ownMissing ?? [])],
    ...(droppedBreaks > 0 ? { droppedBreaks } : {}),
    ...(headed ? { headed } : {}),
  };
}

/** The link back to an item, with the setting that writes it in a compile that keeps the shapers. */
const shapedLink = (
  { keepsShapers }: CompileInput,
  link: ReturnType<typeof backLinkOf>,
): ReturnType<typeof backLinkOf> =>
  link && keepsShapers
    ? { ...link, text: shapedBy(link.text, [{ settings: ['general-options/back-links'] }]) }
    : link;

/** An item's notes, as its section's layout writes them. */
async function itemNotes(
  input: CompileInput,
  item: BinderItem,
  layout: TextLayout,
  before: NoteCount,
): Promise<Rendered> {
  const notes = await input.documents.promises.text(item.id, 'notes');
  return await renderText(notes, { ...input, field: 'notes' }, layout, before);
}

/** What a layout sets for an item's text, and for its notes. */
function textLayoutsOf({ keepsShapers }: CompileInput, layout: SectionLayout) {
  const { id, textSpacing, notesSpacing } = layout;
  const shapedAs = keepsShapers ? { shapedAs: id } : {};
  const textLayout: TextLayout = {
    blankLineSeparator: layout.blankLineSeparator,
    ignoreStyledBlankLines: layout.ignoreStyledBlankLines,
    uppercasedWords: layout.uppercasedWords,
    ...layoutStyleOf(layout, 'text'),
    ...(textSpacing === undefined ? {} : { textSpacing }),
    ...shapedAs,
  };
  const notesLayout: TextLayout = {
    ...layoutStyleOf(layout, 'notes'),
    ...(notesSpacing === undefined ? {} : { textSpacing: notesSpacing }),
    ...shapedAs,
  };
  return { textLayout, notesLayout };
}

/**
 * The metadata, synopsis, notes and text a layout includes, in the format's order, without empty
 * ones, and their footnotes and what they leave as written. With subtitles on and more than one of
 * synopsis, notes and text in the layout, each has a heading, `**Synopsis**` and so on. The
 * metadata has none. Each part renders after the one before it, whose footnotes it counts on from.
 */
async function sectionParts(
  input: CompileInput,
  item: BinderItem,
  layout: SectionLayout,
  notesBefore: NoteCount,
  prefixRunsIn: boolean,
): Promise<Omit<Rendered, 'text'> & { parts: BoundText[] }> {
  const { format } = input;
  const { textLayout, notesLayout } = textLayoutsOf(input, layout);
  const shaped = sectionShapers(input, layout, item);
  const textPart = {
    label: 'Text',
    field: undefined,
    included: layout.includeText,
    render: (before: NoteCount) => itemText(input, item, textLayout, before),
  };
  const notesPart = {
    label: 'Notes',
    field: 'notes' as const,
    included: layout.includeNotes,
    render: (before: NoteCount) => itemNotes(input, item, notesLayout, before),
  };
  const synopsisPart = {
    label: 'Synopsis',
    field: 'synopsis' as const,
    included: layout.includeSynopsis,
    render: async (): Promise<Rendered> => {
      const synopsis = await compiledSynopsis(input, item);
      return {
        text: synopsis === '' ? undefined : await partText(synopsis, 'synopsis', layout, input),
        notes: [],
        leftAsWritten: [],
        missingImages: [],
        fenceEnds: [],
      };
    },
  };
  const included = [
    synopsisPart,
    ...(format.notesBeforeText ? [notesPart, textPart] : [textPart, notesPart]),
  ].filter((part) => part.included);
  // The metadata comes first, with no subtitle of its own (Scrivener 3.5.2).
  const first = layout.includeMetadata ? undefined : included[0];
  const subtitled = format.includeSubtitles && included.length > 1;
  const ends = subtitled ? subtitleEnds(layout, input) : undefined;
  textLayout.under = lineAbove(input, subtitled, first === textPart);
  notesLayout.under = lineAbove(input, subtitled, first === notesPart);
  // The prefix runs into the text only when the text comes first.
  if (prefixRunsIn && !subtitled && !layout.includeMetadata && included[0] === textPart) {
    textLayout.leadSpacing = layout.prefixSpacing;
  }
  const metadata = layout.includeMetadata
    ? await partText(metadataPart(input, item, layout.name), 'metadata', layout, input)
    : undefined;
  const parts: BoundText[] = metadata
    ? [shaped.part(BoundText.marked(metadata, { kind: 'item-metadata' }), 'metadata')]
    : [];
  const notes: Footnote[] = [];
  const leftAsWritten: string[] = [];
  const missingImages: MissingImage[] = [];
  const fenceEnds: FenceEnd[] = [];
  for (const { label, field, render } of included) {
    const rendered = await render(countAfter(notesBefore, notes));
    notes.push(...rendered.notes);
    leftAsWritten.push(...rendered.leftAsWritten);
    missingImages.push(...rendered.missingImages);
    fenceEnds.push(...rendered.fenceEnds);
    if (rendered.text === undefined) {
      continue;
    }
    // The synopsis and the notes are the item's, and the subtitle above each is the format's.
    const text = field === undefined ? rendered.text : fieldText(rendered.text, item.id, field);
    const own = shaped.part(text, field ?? 'text');
    parts.push(ends ? BoundText.join([shaped.subtitle(subtitleText(ends, label)), own]) : own);
  }
  return { parts, notes, leftAsWritten, missingImages, fenceEnds };
}

/** An item's synopsis or notes, as its section's layout writes them, marked as the item's. */
function fieldText(content: BoundText, item: string, field: Field['field']): BoundText {
  const mark: Field = { kind: 'field', start: 0, end: content.text.length, item, field };
  return new BoundText(content.text, [...content.marks, mark]);
}

/** A subtitle that the format writes above a part of a section, marked as the format's. */
function subtitleText({ open, close, before, after }: SubtitleEnds, label: string): BoundText {
  const text = `${'\n'.repeat(before)}${open}**${label}**  ${close}\n${'\n'.repeat(after)}`;
  const mark: Subtitle = { kind: 'subtitle', start: 0, end: text.length };
  return new BoundText(text, [mark]);
}

/**
 * An item's text, rendered. Media has none that a compile can write.
 *
 * @throws Error When the read of a document fails, which names its file.
 */
export async function itemText(
  input: CompileInput,
  item: BinderItem,
  layout: TextLayout = {},
  notesBefore: NoteCount = NO_NOTES,
): Promise<Rendered> {
  if (!keepsText(item.type)) {
    throw new UnsupportedError(
      'media items in the Draft folder',
      'Move the media items out of the Draft folder, or leave them out of the compile',
    );
  }
  const document = await input.documents.promises.text(item.id);
  const own: TextLayout = {
    ...layout,
    endsDocument: true,
    ...(input.inLayout ? { textFollows: true } : {}),
  };
  return await renderText(document, input, own, notesBefore, item.id);
}

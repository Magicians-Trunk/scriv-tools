/**
 * A compile's sections, one item at a time: each item's entry, rendered in the layout its section
 * type gives, and its text when its placeholders are filled.
 */
import { lostLooks } from '../document/unwritten-looks.ts';
import { escapedMarks } from '../document/resolve-markup.ts';
import type { BinderItem } from '../binder/binder-item.ts';
import { BoundText } from '../rtf/bound-text.ts';
import type { CompileFormat } from './compile-format.ts';
import { compiledTitle } from './compiled-synopsis.ts';
import { compiledTypeId } from './compile-contents.ts';
import type { CompiledItem } from './compile-contents.ts';
import type { NoteCount } from './output.ts';
import type { Rendered } from '../document/document-text.ts';
import type { CompileInput } from '../project/model.ts';
import type { Evaluated } from './placeholders.ts';
import { adaptiveTitleAsync, binderTitle } from '../project/project.ts';
import type { Project } from '../project/project.ts';
import { sectionContent } from './section.ts';
import type { Entry, PreparedSection, RenderedSection } from './section.ts';
import { headingOf } from './heading-labels.ts';
import { LayoutIncludes, layoutIncludeNames } from './layout-includes.ts';
import type { IncludeSection } from './layout-includes.ts';
import { readPlaceholders } from './placeholder-syntax.ts';
import { keepsText } from '../binder/binder-item.ts';
import type { MissingImage } from '../document/compiled-images.ts';
import { includedLines } from '../document/included-files.ts';
import { stopOnItself } from '../document/resolve-document.ts';
import type { UnlistedStyle } from '../document/unlisted-styles.ts';
import { inheritedType, levelIn } from '../project/section-types.ts';
import type { IncludedText, Mark } from '../rtf/bound-marks.ts';
import { formatLayout } from './section-layout.ts';
import { shapedBy } from './shapers.ts';
import { deferredText, lateSuffixParts, writesNothing } from './layout-lines.ts';
import type { SectionLayout } from './section-layout.ts';
import { namingStops } from '../project/unsupported.ts';
import { settingStop } from './register/setting-stop.ts';
import { AS_IS_LAYOUT } from './compile-settings.ts';

/**
 * One section's entry: its text rendered in its layout, and what its text says of its numbering,
 * its notes and its breaks. Its footnotes number after the `notesBefore` before it, and `collect`
 * keeps what its render numbered and left as written.
 *
 * @throws Error When the read of a document fails, which names its file.
 */
export async function sectionEntry(
  input: CompileInput,
  compiled: CompiledItem,
  notesBefore: NoteCount,
  collect: <T extends Rendered>(rendered: T, item: BinderItem) => Promise<T['text']>,
): Promise<Entry> {
  const { item, level, matter } = compiled;
  const name = await adaptiveTitleAsync(item, input.documents.promises);
  const included = { section: includeSection(inItem(input, item), [item.id]), at: item.id };
  const { layout, title, rendered } = await renderedSection(input, compiled, notesBefore, included);
  const content = await collect(rendered, item);
  const entry: Entry = {
    item,
    name,
    ...(title === undefined ? {} : { title }),
    level,
    ...entryText(content),
  };
  const escapes = escapedMarks(input.settings.text.richText);
  if (escapes) {
    entry.escapes = escapes;
  }
  if (matter) {
    entry.matter = matter;
  }
  if (layout) {
    entry.layout = layout;
  }
  if (rendered.droppedBreaks) {
    entry.droppedBreaks = rendered.droppedBreaks;
  }
  if (rendered.headed) {
    entry.headed = true;
  }
  return entry;
}

/** An item's section, with the layout that it takes and its title. */
async function renderedSection(
  input: CompileInput,
  compiled: CompiledItem,
  notesBefore: NoteCount,
  include: Parameters<typeof sectionContent>[6],
): Promise<{
  layout: SectionLayout | undefined;
  title: string | undefined;
  rendered: RenderedSection;
}> {
  const { project, format, assignment } = input;
  const { item, level } = compiled;
  const assigned = layoutFor(project, compiled, assignment.layouts, format);
  const layout = assigned && layoutOfItem(assigned, item, format);
  const title =
    binderTitle(item) ??
    (format.placeholderTitles
      ? await inItemAsync(input, item, () => compiledTitle(input, item))
      : undefined);
  const sectionType = input.keepsShapers ? compiledTypeId(project, compiled) : undefined;
  const made = await inItemAsync(input, item, async () => {
    const own = inItem(input, item);
    if (layout?.leftOut) {
      const converting = input.settings.text.richText !== undefined;
      own.leftOut.addParts(layout.leftOut, `the section layout "${layout.name}"`, converting);
    }
    return await sectionContent(own, item, level, layout, title, notesBefore, include);
  });
  // The section type gives the section its layout, so it holds each part of it.
  const rendered =
    sectionType === undefined
      ? made
      : {
          ...made,
          text: shapedBy(made.text, [{ sectionType, settings: ['section-types/layout'] }], true),
        };
  return { layout, title, rendered };
}

/** An item as the compile takes it where an include brings it in, at its place in the binder. */
function includedItem({ index }: CompileInput, item: BinderItem): CompiledItem {
  const depth = levelIn(index, item);
  const inherited = inheritedType(index, index.parents.get(item));
  // A document at the top of the binder is as high as one at the top of the Draft folder.
  return { item, level: Math.max(1, depth), depth, ...(inherited ? { inherited } : {}) };
}

/** The marks that say which text is an item's own, which an included section has none of. */
const OWN: ReadonlySet<Mark['kind']> = new Set(['source', 'section', 'field', 'item-metadata']);

/** Text that an include brings in, whose placeholders describe the document that it is `of`. */
const ofIncluded = ({ text, marks }: BoundText, of: IncludedText): BoundText =>
  new BoundText(text, [
    { kind: 'include', start: 0, end: 0, of, edge: 'open' },
    ...marks,
    { kind: 'include', start: text.length, end: text.length, of, edge: 'close' },
  ]);

/**
 * The text of a section that an include in a layout brings in, without the marks of its place in the
 * document. Its heading has a name of its own, `at`, where the compile can label it.
 */
function copiedSection(
  { text, marks }: BoundText,
  item: string,
  at: string,
  isNamed: boolean,
): BoundText {
  const kept = marks
    .filter(({ kind }) => !OWN.has(kind))
    .flatMap((mark) => {
      if (mark.kind !== 'heading' || mark.heading !== item) {
        return [mark];
      }
      return isNamed ? [{ ...mark, heading: at }] : [];
    });
  return new BoundText(text, kept);
}

/**
 * Renders what an include in a layout names, as Scrivener 3.5.2 does: the whole section of the first
 * document in the binder that has the title, in its own layout, or else the text of a file. Nothing
 * where neither is there.
 *
 * @param input - What the compile reads.
 * @param inside - What the include is in, by binder ID and by path. An include of any of them stops.
 */
function includeSection(input: CompileInput, inside: readonly string[]): IncludeSection {
  return async (name, notesBefore, at) => {
    const item = input.index.byTitle.get(name);
    stopOnItself(item?.id ?? name, inside);
    const section = includeSection(item ? inItem(input, item) : input, [
      ...inside,
      item?.id ?? name,
    ]);
    if (!item || !keepsText(item.type)) {
      return await includedFile(input, name, new LayoutIncludes(section, notesBefore, at));
    }
    const compiled = includedItem(input, item);
    const unlisted: UnlistedStyle[] = [];
    const { layout, title, rendered } = await renderedSection(
      { ...input, unlistedStyles: unlisted, inLayout: true },
      compiled,
      notesBefore,
      { section, at },
    );
    if (layout?.suffixAfterSubdocuments && !writesNothing(layout.suffixLines)) {
      throw settingStop(
        'placeholders-pages/include-outside-text',
        `an include of "${name}", whose section layout "${layout.name}" places its suffix after the subdocuments`,
        'Take the include out, or place the suffix before the subdocuments',
      );
    }
    const included = item.id;
    const of: IncludedText = { item: included };
    input.unlistedStyles?.push(
      ...unlisted.map((style) => ({ ...style, included: style.included ?? included })),
    );
    const isNamed = layout !== undefined && headingOf(layout, title, input.format) === 'known';
    return {
      text: ofIncluded(copiedSection(rendered.text, included, at, isNamed), of),
      notes: rendered.notes.map((note) => ({ ...note, text: ofIncluded(note.text, of) })),
      leftAsWritten: rendered.leftAsWritten,
      missingImages: rendered.missingImages.map((image) => ({
        ...image,
        included: image.included ?? included,
      })),
      fenceEnds: rendered.fenceEnds.map((end) => ({ included, ...end })),
    };
  };
}

/** The text of a file that an include in a layout names, with what the file itself includes. */
async function includedFile(
  input: CompileInput,
  name: string,
  includes: LayoutIncludes,
): Promise<Rendered> {
  const missingImages: MissingImage[] = [];
  const lines = await includedLines({ ...input, missingImages }, name);
  const text = lines?.join('\n') ?? '';
  await includes.read('prefix', readPlaceholders(text));
  const rendered = includes.rendered();
  return {
    ...rendered,
    text: lines && includes.fill('prefix', BoundText.of(text)),
    missingImages: [...missingImages, ...rendered.missingImages],
  };
}

/** The IDs of the layouts that some items take, and those of the documents that these include. */
export function usedLayoutIds(input: CompileInput, entries: readonly CompiledItem[]): Set<string> {
  const { project, assignment, format, index } = input;
  const used = new Set<string>();
  const waiting = [...entries];
  for (let entry = waiting.pop(); entry; entry = waiting.pop()) {
    const id = layoutIdOf(project, entry, assignment.layouts);
    if (id === undefined || used.has(id)) {
      continue;
    }
    used.add(id);
    const layout = format.layouts.get(id);
    for (const name of layout ? layoutIncludeNames(layout) : []) {
      const item = index.byTitle.get(name);
      waiting.push(...(item ? [includedItem(input, item)] : []));
    }
  }
  return used;
}

/** An entry's text, and what its end says of the breaks after it. */
export function entryText(
  text: BoundText,
): Pick<Entry, 'text' | 'breaksAfterList' | 'endsWithNote'> {
  return {
    text,
    breaksAfterList: text.breaksAfterList(),
    endsWithNote: text.endsWithNote(),
  };
}

/** A section with its placeholders filled, and the part of its layout's suffix that goes late. */
export async function preparedSection(
  input: CompileInput,
  entry: Entry,
  finish: (text: string | BoundText, item?: BinderItem) => Promise<Evaluated['text']>,
): Promise<PreparedSection> {
  const finished = await finish(entry.text, entry.item);
  const text = BoundText.section(finished, entry.item.id);
  const { layout } = entry;
  const section: PreparedSection = {
    ...entry,
    text,
    ...(input.settings.text.richText === undefined ? {} : { converted: true }),
  };
  if (!layout?.suffixAfterSubdocuments || writesNothing(layout.suffixLines)) {
    return section;
  }
  const { breaks, rest, marks } = lateSuffixParts(layout.suffixLines, layout.suffixMarks);
  const suffix = shapedBy(
    deferredText(rest, marks),
    input.keepsShapers && [
      {
        layout: layout.id,
        settings: ['section-layouts/suffix', 'section-layouts/suffix-after-subdocuments'],
      },
    ],
  );
  return {
    ...section,
    lateSuffix: {
      breaks,
      rest: BoundText.section(await finish(suffix, entry.item), entry.item.id),
    },
  };
}

/** The model as the compile reads it, where what it asks for goes to an item. */
export function inItem(input: CompileInput, { id }: BinderItem): CompileInput {
  const inside = { ...input, leftOut: input.leftOut.in(id) };
  return {
    ...inside,
    takeLooks: (document, place) =>
      inside.leftOut.addLooks(() => lostLooks(document, inside), place),
    takeHyphenHeading: () => inside.leftOut.addHyphenHeading(),
  };
}

/** Names the binder item when the compile stops on something unsupported inside it. */
export const inItemAsync = <T>(
  input: CompileInput,
  item: BinderItem,
  run: () => Promise<T>,
): Promise<T> =>
  namingStops(
    run,
    async () => `in "${await adaptiveTitleAsync(item, input.documents.promises)}" (${item.id})`,
    item.id,
  );

/**
 * The layout as an item takes it: with Do not add prefix or suffix to placeholder titles on, an item
 * with no title takes neither.
 */
const layoutOfItem = (
  layout: SectionLayout,
  { title }: BinderItem,
  { plainPlaceholderTitles }: CompileFormat,
): SectionLayout =>
  binderTitle({ title }) !== undefined || !plainPlaceholderTitles
    ? layout
    : { ...layout, titles: { ...layout.titles, prefix: [], suffix: [] } };

/** The ID of the layout that an item's section type takes, `AS-IS` for Scrivener's As-Is, if any. */
function layoutIdOf(
  project: Project,
  entry: CompiledItem,
  layouts: ReadonlyMap<string, string>,
): string | undefined {
  const typeId = compiledTypeId(project, entry);
  return typeId === undefined ? undefined : layouts.get(typeId);
}

/** The section type from the item, or from its kind and level, then the format's layout. */
function layoutFor(
  project: Project,
  entry: CompiledItem,
  layouts: Map<string, string>,
  format: CompileFormat,
): SectionLayout | undefined {
  const layoutId = layoutIdOf(project, entry, layouts);
  if (layoutId === undefined || layoutId === AS_IS_LAYOUT) {
    return undefined;
  }
  return formatLayout(format.layouts, layoutId);
}

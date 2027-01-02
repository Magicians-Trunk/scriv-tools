/**
 * A folder of Markdown files classified for a project: the sections of each file, each with its
 * section type, and a style for each Markdown construct. The classification reads each file as the
 * compile would have written it with the model's format, plus the rules that a person confirms.
 * The rules come first, since a person chose them. The format comes next: the text steps run back,
 * then the styles by the text each writes before its own. The format's separators and layouts
 * split each file into its sections, and give each section every section type whose layout fits
 * it. Front matter that a layout's prefix writes is part of its section. Other front matter
 * is the file's own, in no section, and the front matter rules read it. What is left takes the
 * style that its Markdown means. A construct that has no place in a project, and that no rule
 * matches, comes in as raw markup. The same files, format and rules always give the same result.
 *
 * The classification reads the files and changes nothing. Each file's path from the folder is the
 * value of its items' TargetFile, which is also where the compile writes them.
 */
import type { BlockPlace } from '../compile/compiled-changes.ts';
import * as path from 'pathe';
import { writesNothing } from '../compile/layout-lines.ts';
import { newReplacer } from '../compile/replacements.ts';
import type { Replacer } from '../compile/replacements.ts';
import { utf8Text, whyNotUtf8 } from '../project/files.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { addedTagStyle, tagModel } from './inline-tags.ts';
import type { AddedRawStyle } from './raw-style.ts';
import type { SourceSettings } from '../steps/source-settings.ts';
import { nameMatcher } from '../compile/name-pattern.ts';
import { PATH_PATTERN_OPTIONS, fileRulesOf, shapeOf } from './classify-file-rules.ts';
import { looksMarked } from './marked-looks.ts';
import { backLinkEnds } from '../compile/back-links.ts';
import { layoutPatterns, usedLayouts } from './classify-layouts.ts';
import type { LandingLevels } from './landing-levels.ts';
import type { LayoutPattern } from './classify-layouts.ts';
import { emptyLines } from '../document/paragraph-spacing.ts';
import { storedLook } from '../rtf/plain-look.ts';
import type { SeparatorsBack } from './separator-texts.ts';
import { fileTree } from './file-tree.ts';
import { forFirstFiles } from './first-files.ts';
import { frontMatter, withLineEnd } from './front-matter.ts';
import { leftByText, markdownFiles, markdownText, pathsFrom, isMdxFile } from './markdown-files.ts';
import type { UnreadFile } from './markdown-files.ts';
import { writtenRoles } from './written-roles.ts';
import { writtenBetween } from './written-underlines.ts';
import type { UnderlineReading } from './written-underlines.ts';
import type { StyleRoles } from './style-mapping.ts';
import { naming } from './file-naming.ts';
import type { FileOptions } from './file-options.ts';
import { compileWriting } from './compile-writing.ts';
import { rawStyleOf } from './classify-constructs.ts';
import { lineStartsOf } from './line-starts.ts';
import type { ClassifiedConstruct, ClassifyReading } from './classify-constructs.ts';
import { moreLost } from './lost-words.ts';
import type { LostWords } from './split-lists.ts';
import { runBackOf } from './classify-steps.ts';
import { comparedPlaces, named } from './found-places.ts';
import { ruleMatches, sectionTypeByRules } from './rule-matches.ts';
import type { RuleMatch, SectionTypeChoice } from './rule-matches.ts';
import { changesOf } from './change-kinds.ts';
import type { FileChange } from './change-kinds.ts';
import { formWords } from './written-forms.ts';
import { keyOf, placeIds } from './unsure-places.ts';
import type { AnswerAt, UnsurePlace } from './unsure-places.ts';
import { writtenWords } from './written-otherwise.ts';
import { ownFrontMatter } from './own-front-matter.ts';
import { frontEnd } from './written-ends.ts';
import { definitionsOf, endNotesApart, readAsOne, readText, startReadsBy } from './text-reading.ts';
import type { TextReading } from './text-reading.ts';
import { lookingThrough } from '../project/looking-through.ts';
import type { LookedThrough } from '../project/looking-through.ts';

/** One section of a file: the text that one item compiled to. */
export interface ClassifiedSection {
  /** Its place in the file, from its first character to the separator after it. */
  place: BlockPlace;
  /** Its section type, and how it came to it. */
  sectionType: SectionTypeChoice;
  /**
   * Where the item's own text stands in the file: the section without the text that the layout of
   * its section type writes around it. Where that layout does not fit the section, it is the layout
   * of the first section type that fits it. With no section type, it is the layout that the item
   * takes from its place in the binder, or the whole section where that does not fit. None where a
   * replacement runs across an edge of the layout's text, and the file's `stops` say so.
   */
  text?: BlockPlace;
  /** The item's title, as that layout writes it. None where it writes no title. */
  title?: string;
  /** The item's level, from its title's hashes, where that layout takes them from the level. */
  level?: number;
  /** The level of the heading that it starts with, where that layout takes no level for it. */
  heading?: number;
  /** The label of its heading, where only a document link gives it one. */
  label?: string;
  /**
   * Its start is lossy: the heading or separator there compiles to the same text as part of the
   * section before, and the text across both fits a layout as one section. The file's `unsure` has
   * both readings.
   */
  ambiguous?: true;
  /** Whether it lacks the text of its item's layout, which the compile then writes around it. */
  lacksLayout?: true;
  /** The top-level blocks of its text that stay out, by their order, since an item in the Trash holds them. */
  out?: ReadonlySet<number>;
}

/** One file of the folder, classified. */
export interface ClassifiedFile {
  /** Its path from the folder, with `/` between its parts: the value of its items' TargetFile. */
  file: string;
  /**
   * Its sections, in the file's order, each one item's text. The file rules give each the same
   * section type.
   */
  sections: ClassifiedSection[];
  /**
   * The level at which the item of its first section lands, where the caller gives it. The compile
   * gives a title as many hashes.
   */
  landsAt?: number;
  /**
   * Each place that reads in two ways, in the file's order, with what each reading makes and the one
   * that the sections and constructs here go by. None where the file has no such place.
   */
  unsure?: UnsurePlace[];
  /** Every rule that the file or one of its constructs matches, in the order of the rules. */
  rules: RuleMatch[];
  /** Its constructs, in reading order, each block before the inline text inside it. */
  constructs: ClassifiedConstruct[];
  /** The place of the footnotes at its end, where they are in no section. */
  notes?: BlockPlace;
  /**
   * What the review shows: why its front matter gives the rules no fields, each prefix rule whose
   * text stays, and each run of a style that is raw markup, as it starts right after another.
   */
  problems: string[];
  /**
   * What the compile writes otherwise than the file, for the review, if anything, such as Markdown
   * that it writes in a form of its own, or a style that the format writes nothing for.
   */
  otherwise?: string[];
  /** The kinds of those changes, with their lines, if any. */
  changes?: FileChange[];
  /**
   * What an ingest says of the file once it comes in, in the same words, if anything: its headings that
   * the compile writes at another level, and its wrapped lines, which join.
   */
  writtenOtherwise?: string;
  /**
   * What stops the ingest of the file: each place where a replacement runs across the edge of the
   * text that a style or a layout writes, so that the item's own text can't be told from it.
   */
  stops: string[];
  /**
   * Its own front matter, which is in no section: its place, and the first section type whose
   * layout writes an item with no title and that text as it stands, if any. None where the file has
   * none, or where a layout's prefix writes it as part of the first section.
   */
  frontMatter?: {
    /** Where the front matter stands in the file. */
    place: BlockPlace;
    /** The first section type whose layout writes an item with no title and the front matter. */
    sectionType?: string;
  };
}

/** A folder of Markdown files, classified. */
export interface FolderClassification {
  /** Each file, in name order, the files of a folder where the folder's name falls. */
  files: ClassifiedFile[];
  /**
   * Each file that the Source step's `ignore` setting leaves out, by its path from the folder, in
   * name order. None where no pattern matches a file.
   */
  ignored?: string[];
  /**
   * Each file that is not in UTF-8, in name order. An ingest leaves it out, since its text would lose
   * the bytes that are not. None where each file is in UTF-8.
   */
  unread?: UnreadFile[];
  /** The format's raw markup style, for the constructs that come in as they stand, if it has one. */
  rawStyle?: string;
  /** The style that the format gets for the HTML tags in a sentence, where a file has one and it has none. */
  tagStyle?: AddedRawStyle;
}

/** What the classification reads for each file: the reading of its constructs, and the layouts. */
export interface FolderReading extends ClassifyReading, SeparatorsBack, UnderlineReading {
  /** Each section type's layout, as patterns over a section's text. */
  patterns: LayoutPattern[];
  /**
   * What a file holds that leads its sections back to their items, where the compile writes that, and
   * the patterns of a file with none, which a person wrote by hand.
   */
  backLinks?: { open: string; without: LayoutPattern[] };
  /** Whether a layout in use writes text after an item. */
  writesAfter: boolean;
  /** What runs the compile's replacements, with the pattern of each one built once for the folder. */
  replace: Replacer;
}

/**
 * One file, by its path from the folder and its text, classified.
 *
 * @param options - How to take its footnotes.
 * @throws Error What stops the read of the file's Markdown, with the file's path.
 */
export const classifyFile = (
  reading: FolderReading,
  relative: string,
  text: string,
  options: FileOptions = {},
) => naming(relative, () => classifiedText(reading, relative, text, options));

/** The reading for one file: a file with no link back to an item reads by the layouts alone. */
const readingFor = (reading: FolderReading, text: string): FolderReading =>
  reading.backLinks === undefined || text.includes(reading.backLinks.open)
    ? reading
    : { ...reading, patterns: reading.backLinks.without };

/**
 * One file's text, classified. Where a project can't hold the words of a list item, the read runs again,
 * with those words apart from the list.
 */
function classifiedText(
  folder: FolderReading,
  relative: string,
  typed: string,
  options: FileOptions,
  lost: LostWords = new Map(),
): ClassifiedFile {
  const { notesAnywhere = false, notesApart = false, left = [], landsAt, answers } = options;
  const text = withLineEnd(typed);
  const reading = readingFor(folder, text);
  const front = frontMatter(text);
  const from = front.end;
  const nodes = fileTree(relative, text.slice(from), [], lost).children;
  const fileRules = fileRulesOf(reading.rules, { file: relative, shape: shapeOf(nodes), front });
  // The line where the Markdown after the front matter starts.
  const firstLine = lineStartsOf(text).indexOf(front.end);
  const byRules = sectionTypeByRules(fileRules);
  const whole: TextReading = {
    reading,
    text,
    isMdx: isMdxFile(relative),
    from,
    firstLine,
    nodes,
    definitions: definitionsOf(nodes),
    own: { text, nodes },
    byRules,
    landsAt,
    notesAnywhere,
  };
  const idOf = placeIds(relative, text, reading.rules, (start) =>
    startReadsBy(reading, text, start),
  );
  const chosenAt: AnswerAt = (place) => (answers?.size ? answers.get(idOf(place)) : undefined);
  const { file, notes } = endNotesApart(whole, chosenAt, notesApart);
  const { answerAt, now } = options.asOneItem
    ? readAsOne(file, chosenAt)
    : { answerAt: chosenAt, now: readText(file, chosenAt) };
  const { read, found, constructs, sections } = now;
  const lostNow = moreLost(found, lost);
  if (lostNow !== undefined) {
    return classifiedText(folder, relative, typed, options, lostNow);
  }
  const places = comparedPlaces(now, (place, as) => {
    const { kind, start } = keyOf(place);
    return readText(file, (each) =>
      each.kind === kind && each.start === start ? as : answerAt(each),
    );
  });
  const ofFront = from > 0 && nodes.length === 0 ? frontEnd(reading.writing, typed) : [];
  const others = [...ofFront, ...left];
  const otherwise = [...writtenWords(read, now.written), ...others];
  const { levels, wraps } = now.written.forms;
  const told = formWords({ levels, wraps }, read);
  return {
    file: relative,
    sections,
    ...(landsAt === undefined ? {} : { landsAt }),
    ...(places.length === 0 ? {} : { unsure: places.map((place) => named(text, place, idOf)) }),
    rules: ruleMatches(
      Object.keys(reading.rules),
      fileRules.map(({ id }) => id),
      byRules,
      found,
    ),
    constructs,
    ...(notes === undefined ? {} : { notes }),
    problems: [...front.problems, ...new Set(found.flatMap(({ note }) => note ?? []))],
    ...(otherwise.length === 0
      ? {}
      : { otherwise, changes: changesOf(now.written, read.linesBefore, others) }),
    ...(told.length === 0 ? {} : { writtenOtherwise: told.join(' ') }),
    stops: [
      ...new Set(found.flatMap(({ stop }) => stop ?? [])),
      ...sections.flatMap((section, at) =>
        section.text === undefined
          ? [
              `A replacement runs across an edge of the text that the layout writes in section ${at + 1} of ${relative}. So the ingest can't tell that text from the item's own.`,
            ]
          : [],
      ),
    ],
    ...ownFrontMatter(reading, text, front.end, sections),
  };
}

/** What the classification reads for each file of a folder, and the settings of the Source step. */
export async function folderReading(
  model: ScrivenerModel,
  roles: StyleRoles,
): Promise<{ settings: SourceSettings | undefined; reading: FolderReading }> {
  const rawStyle = rawStyleOf(model);
  const settings = model.order?.source;
  const runBack = await runBackOf(model);
  const used = await usedLayouts(model, runBack.layoutsOff);
  const { backLinks } = model.settings;
  const look = await storedLook(model.project);
  const reading: FolderReading = {
    model,
    rules: settings?.rules ?? {},
    roles: writtenRoles(model, roles),
    ...runBack,
    rawStyle,
    escapes: model.settings.text.richText?.escape === true,
    looksMarked: looksMarked(model),
    writing: compileWriting(model, look?.character.size),
    plainLines: emptyLines(look?.format.spaceAfter, look?.character.size),
    patterns: layoutPatterns(used, model.format, backLinks),
    writesAfter: used.some(({ layout }) => layout && !writesNothing(layout.suffixLines)),
    ...(backLinks
      ? {
          backLinks: {
            open: backLinkEnds(backLinks).open,
            without: layoutPatterns(used, model.format),
          },
        }
      : {}),
    ...(await writtenBetween(model, runBack, used)),
    replace: newReplacer(),
  };
  return { settings, reading };
}

/**
 * Classifies a folder of Markdown and MDX files, or one file, for a project: the sections of each
 * file with a section type for each, and a style for each construct. It reads one file after
 * another, none that the `ignore` setting leaves out, and changes nothing. The rules are the ones
 * that the Source step of the model's order keeps.
 *
 * A layout whose title takes its number of hashes from the item's level fits a title heading of any
 * depth. In a file, such a heading starts a section only at most one level deeper than the section
 * before. With `landsAt`, the review names each heading that the compile then writes at the level
 * of its item, where the file has another. With the `newFileAs` setting `one-item`, a heading that
 * can stay in the text of the item before it stays there.
 *
 * @param model - The model, whose format runs in reverse and whose project gives the section types,
 *   and whose order gives the rules.
 * @param source - The folder, or one Markdown or MDX file.
 * @param roles - The style that each kind of Markdown means in the project.
 * @param options - How to take each file's footnotes, and the level at which each file lands, as
 *   `landingLevels` gives it. `known` has the full paths of files to pass over, with no read.
 *   `addsStyles` says whether the files can take a style that the format does not have yet.
 *   `onLooked` hears after each file how many are read, of all that the folder holds.
 * @returns Each file with its sections and its constructs, and the format's raw markup style.
 * @throws Error When the read of a file fails, as the project's files give it.
 */
export async function classifyFolder(
  model: ScrivenerModel,
  source: string,
  roles: StyleRoles,
  {
    landsAt,
    known,
    onLooked,
    folder,
    addsStyles = true,
    ...options
  }: Pick<FileOptions, 'notesApart' | 'answers'> &
    LookedThrough & {
      landsAt?: LandingLevels | undefined;
      known?: ReadonlySet<string> | undefined;
      folder?: string | undefined;
      addsStyles?: boolean;
    } = {},
): Promise<FolderClassification> {
  const first = await forFirstFiles(model);
  const { model: holding, added } = addsStyles
    ? await tagModel(first.model)
    : { model: first.model };
  const { settings, reading } = await folderReading(holding, roles);
  const { rawStyle } = reading;
  const reads = model.project.files.promises;
  const root = await pathsFrom(reads, source, folder);
  const isIgnored = nameMatcher(settings?.ignore ?? [], PATH_PATTERN_OPTIONS);
  const ignored: string[] = [];
  const unread: UnreadFile[] = [];
  const files: ClassifiedFile[] = [];
  for (const file of lookingThrough(await markdownFiles(reads, source), onLooked)) {
    if (known?.has(file)) {
      continue;
    }
    const relative = path.relative(root, file);
    if (isIgnored(relative)) {
      ignored.push(relative);
      continue;
    }
    const bytes = await reads.readFile(file);
    const why = whyNotUtf8(bytes);
    if (why === undefined) {
      const written = utf8Text(bytes).text;
      const how = {
        ...options,
        left: leftByText(written),
        landsAt: landsAt?.(relative),
        asOneItem: settings?.newFileAs === 'one-item',
      };
      files.push(classifyFile(reading, relative, markdownText(written), how));
    } else {
      unread.push({ file: relative, why });
    }
  }
  const tagStyle = addedTagStyle(files, added);
  return {
    files,
    ...(tagStyle === undefined ? {} : { tagStyle }),
    ...(ignored.length === 0 ? {} : { ignored }),
    ...(unread.length === 0 ? {} : { unread }),
    ...(rawStyle === undefined ? {} : { rawStyle }),
  };
}

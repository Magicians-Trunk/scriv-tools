/**
 * Why a change to a compiled file cannot map back, in words, each with the fix to choose and the
 * section of Scrivener's manual that covers it.
 */
import { maybeMarkText } from './changed-marks.ts';
import { besideOf } from './document-places.ts';
import type { LayoutLoss } from './lossy-layout.ts';
import { withFix } from './manual-fix.ts';
import type { NoMapBack } from './no-map-back.ts';
import type { TakenBy } from './section-fixes.ts';
import type {
  LeavesOut,
  ReplacementList,
  RowFeedsLater,
  RowNoWayBack,
} from '../steps/runs-back.ts';

/** How a line names a comment. */
export const noteKind = ({ isFootnote }: { isFootnote: boolean }) =>
  isFootnote ? 'footnote' : 'comment';

/** Words for a list of names, each in quotes. */
const quoted = (names: readonly string[]) => names.map((name) => `"${name}"`).join(', ');

/** The reasons of these kinds. */
type Because<Kind extends NoMapBack['reason']> = Extract<NoMapBack, { reason: Kind }>;

/** How the compile panel names each option of the Options tab that leaves text out. */
export const OPTION_NAMES: Record<LeavesOut, string> = {
  removeAnnotations: 'Remove annotations',
  removeComments: 'Remove comments',
  removeFootnotes: 'Remove footnotes',
  deleteStruckThrough: 'Delete struck-through text',
};

/** Where each list of replacements is, as the compile panel and the format designer name it. */
export const LISTS: Record<ReplacementList, string> = {
  project: 'the Replacements tab',
  format: "the format's Replacements pane",
};

/** The reasons that have one text and no fix to choose. */
const PLAIN_REASONS = {
  'not-in-project': 'The project no longer holds the item.',
  'compiles-otherwise': 'The item, with the change, compiles to other text.',
  'renamed-or-new':
    'The heading and the text both changed, so the item was renamed or replaced. Pick one.',
  'several-headings':
    "More than one heading holds the item's title, so which one it became can't be told.",
  'several-documents':
    "More than one new document writes the change, so which one makes it can't be told.",
  'joined-cell':
    "The compile writes the paragraphs of a table cell on one line, so where each starts can't be told. To change the words of the cell, change them in the project.",
};

/**
 * Why a change cannot map back, in words, with the fix to choose where there is one. A fix that is
 * a setting of Scrivener's compile panel names it as the panel does, and cites the section of the
 * manual that covers it.
 *
 * @param noMapBack - The reason.
 * @returns The reason as one or more sentences.
 */
// oxlint-disable-next-line typescript/consistent-return -- each reason has a case, so the type check fails on a new reason with none.
export function reasonText(noMapBack: NoMapBack): string {
  switch (noMapBack.reason) {
    case 'regular-expression':
    case 'any-text':
    case 'removes-text':
    case 'writes-placeholder':
    case 'any-case':
    case 'feeds-later':
    case 'row-finds':
      return rowText(noMapBack);
    case 'style-left-out':
    case 'style-unmarked':
    case 'style-unclosed':
    case 'styles-alike':
      return styleText(noMapBack);
    case 'smart-punctuation':
      return `The option Convert "Smart" punctuation to "dumb" punctuation makes curly quotes, dashes and ellipses plain text. ${withFix("To keep them, turn the option off in the format's Transformations pane", 'transformations')}`;
    case 'layout-text':
    case 'metadata-block':
    case 'placeholders':
    case 'placeholder-words':
    case 'title-gone':
    case 'subtitles':
      return writtenText(noMapBack.reason);
    case 'items-left-out':
    case 'filtered-out':
      return contentsText(noMapBack.reason);
    case 'not-in-project':
    case 'compiles-otherwise':
    case 'several-headings':
    case 'several-documents':
    case 'joined-cell':
    case 'renamed-or-new':
      return PLAIN_REASONS[noMapBack.reason];
    case 'refused':
      return noMapBack.why;
    case 'binder-move':
    case 'several-items':
    case 'maybe-layout':
    case 'several-places':
    case 'several-styles':
    case 'unsure-link':
    case 'link-title':
      return choiceText(noMapBack);
    case 'left-out':
    case 'title-case':
    case 'titles-off':
    case 'uppercased-words':
    case 'blank-line-separator':
    case 'text-style':
      return lossText(noMapBack);
    case 'separator':
    case 'document-suffix':
    case 'metadata-line':
    case 'metadata-lines':
    case 'metadata-otherwise':
    case 'metadata-lost':
    case 'metadata-moved':
    case 'metadata-gap':
    case 'before-sections':
    case 'metadata-placeholder':
      return formatText(noMapBack);
    case 'footnote-gone':
    case 'footnote-in-words':
    case 'footnote-in-front':
    case 'footnote-elsewhere':
    case 'after-footnotes':
    case 'footnote-half':
    case 'paragraph-half':
    case 'words-half':
    case 'words-astray':
    case 'maybe-moved':
    case 'comment-places':
      return footnoteText(noMapBack);
    case 'tool-words':
    case 'tool-words-half':
      return toolText(noMapBack);
    case 'section-gone':
      return sectionGoneText(noMapBack);
    case 'shared-block':
      return `A block of the file goes with the new documents after ${noMapBack.refused}, which cannot map back.`;
    case 'output-moved':
    case 'output-gone':
    case 'file-gone':
    case 'folder-target':
      return fileText(noMapBack);
  }
}

/** Why the text of a style cannot run back, with the setting of the style that fixes it. */
// oxlint-disable-next-line typescript/consistent-return -- each reason has a case, so the type check fails on a new reason with none.
function styleText(
  noMapBack: Because<'style-left-out' | 'style-unmarked' | 'style-unclosed' | 'styles-alike'>,
): string {
  switch (noMapBack.reason) {
    case 'style-left-out':
      return `The compile leaves out the text of the style "${noMapBack.style}". ${withFix("To compile it, turn off Delete text of this style in the format's Styles pane", 'style-options')}`;
    case 'style-unmarked':
      return `The style "${noMapBack.style}" writes no text before its own. ${withFix("To mark where its text starts, give the style a Prefix in the format's Styles pane", 'style-options')}`;
    case 'style-unclosed':
      return `The character style "${noMapBack.style}" writes no text after its own. ${withFix("To mark where its text ends, give the style a Suffix in the format's Styles pane", 'style-options')}`;
    case 'styles-alike':
      return `The styles ${quoted(noMapBack.styles)} each write "${noMapBack.opening}" before their own text. ${withFix("To tell them apart, give each one a Prefix of its own in the format's Styles pane", 'style-options')}`;
  }
}

/** Why the choices of the Contents tab keep a change out. */
const contentsText = (reason: 'items-left-out' | 'filtered-out'): string =>
  reason === 'items-left-out'
    ? `The Contents tab chooses the items that the compile takes. ${withFix('To compile an item, turn its Include in Compile on', 'contents')} ${withFix('Or change the filter of the Contents tab', 'filtering')}`
    : `The filter of the Contents tab leaves out a new document for this heading. ${withFix('To compile the new document, change the filter', 'filtering')}`;

/** Why a change that has more than one place or style, or needs a move, cannot map back. */
// oxlint-disable-next-line typescript/consistent-return -- each reason has a case, so the type check fails on a new reason with none.
function choiceText(
  noMapBack: Because<
    | 'binder-move'
    | 'several-items'
    | 'maybe-layout'
    | 'several-places'
    | 'several-styles'
    | 'unsure-link'
    | 'link-title'
  >,
): string {
  switch (noMapBack.reason) {
    case 'binder-move':
      return `It compiles as a new document only with these items under it: ${noMapBack.items.join(', ')}. Move them there to fix it.`;
    case 'several-items':
      return `The words can be of ${noMapBack.items.map((id) => `[${id}]`).join(' or of ')}, and nothing tells which. To take the change in, make it in the item in the project.`;
    case 'maybe-layout':
      return maybeMarkText(noMapBack);
    case 'several-places':
      return `It compiles the same at ${noMapBack.places.length} places, by the layouts ${quoted(noMapBack.layouts)}. Pick a place, after or in one of ${noMapBack.places.map(besideOf).join(', ')}.`;
    case 'several-styles':
      return `The styles ${quoted(noMapBack.styles)} each fit the text "${noMapBack.words}", and none of them wins. Pick one.`;
    case 'unsure-link':
      return linkText(noMapBack);
    case 'link-title':
      return `The link "${noMapBack.text}" has the title "${noMapBack.title}", which a project can't hold. Take the title off the link.`;
  }
}

/** Why the item of a link can't be told, with the fix. */
function linkText({ text, link, titles, cause }: Because<'unsure-link'>): string {
  const items = titles.map((title) => `"${title}"`).join(', ');
  const why = {
    'several-items': `can go to ${items}, and which one it means can't be told.`,
    'letter-case': `differs in its capitals from the address of ${items}.`,
    'new-file': `can go to ${items}, whose file moved, and a new file stands at its path.`,
  }[cause];
  return `The link "${text}" to ${link} ${why} Pick an item, or keep the link as written.`;
}

/** Why a file that moved or went cannot map back, with the fix. */
// oxlint-disable-next-line typescript/consistent-return -- each reason has a case, so the type check fails on a new reason with none.
function fileText(
  noMapBack: Because<'output-moved' | 'output-gone' | 'file-gone' | 'folder-target'>,
): string {
  switch (noMapBack.reason) {
    case 'output-moved':
      return "The one file of the compile moved, which is a change to the compile's output path. To compile to the new path, run the command again with -o and the new path.";
    case 'output-gone':
      return 'The one file of the compile went.';
    case 'file-gone':
      return "A new file in the output folder can be this file, but the two did not pair. To pair them, set the TargetFile of the file's items to the new file's path.";
    case 'folder-target':
      return `The TargetFile "${noMapBack.value}" names a folder, whose file takes the item's title. To fix it, set the TargetFile to the file's path. Or give the item the title that names the file.`;
  }
}

/** What a layout or an option loses of a change, with the setting that keeps it. */
// oxlint-disable-next-line typescript/consistent-return -- each reason has a case, so the type check fails on a new reason with none.
function lossText(noMapBack: LayoutLoss | Because<'left-out'>): string {
  switch (noMapBack.reason) {
    case 'left-out':
      return `The option ${OPTION_NAMES[noMapBack.option]} of the Options tab leaves text out. ${withFix('To compile the text, turn the option off', 'common-settings')}`;
    case 'title-case':
      return `The layout "${noMapBack.layout}" writes titles in capitals or small letters, so the title lost its case. ${withFix('To keep the case, set the Title Case of the layout to Normal', 'title-options')}`;
    case 'titles-off':
      return `The layout "${noMapBack.layout}" leaves titles out, so a title typed here has no place. ${withFix('To compile the title, turn on Title for the layout', 'content-columns')}`;
    case 'uppercased-words':
      return `The layout "${noMapBack.layout}" writes the first ${noMapBack.words} words of the text in capitals, so a change to them loses its case. ${withFix('To keep the case, set Number of opening words to make uppercase to 0 in the layout', 'new-pages')}`;
    case 'blank-line-separator':
      return `The layout "${noMapBack.layout}" writes "${noMapBack.separator}" in place of each empty line, so which of the two a change means can't be told. ${withFix('To keep empty lines, clear the Blank line separator of the layout', 'separator-types')}`;
    case 'text-style':
      return `The layout "${noMapBack.layout}" puts text with no style in the style "${noMapBack.style}", so whether new text has that style can't be told. ${withFix("To keep the text's own formatting, turn off Override text and notes formatting in the layout", 'override-formatting')}`;
  }
}

/** Why text that the format or the Metadata tab gives cannot map back, with what gives it. */
// oxlint-disable-next-line typescript/consistent-return -- each reason has a case, so the type check fails on a new reason with none.
function formatText(
  noMapBack: Because<
    | 'separator'
    | 'document-suffix'
    | 'metadata-line'
    | 'metadata-lines'
    | 'metadata-otherwise'
    | 'metadata-lost'
    | 'metadata-moved'
    | 'metadata-gap'
    | 'before-sections'
    | 'metadata-placeholder'
  >,
): string {
  switch (noMapBack.reason) {
    case 'separator':
      return `The format writes this separator between two sections. ${withFix("To change it, change the format's Separators pane", 'separator-settings')}`;
    case 'document-suffix':
      return `The format writes this text at the end of the file. ${withFix("To change it, change the Document suffix in the format's Text Layout pane", 'text-layout')}`;
    case 'metadata-line':
      return `The line has no key, so it makes no row of the metadata. ${withFix('To make it a row, start it with a key and a colon', 'metadata-rows')}`;
    case 'metadata-lines':
      return `The value has more lines than one, such as a list, which no row of the metadata holds. ${withFix('To make it a row, give the key one line', 'metadata-rows')}`;
    case 'metadata-otherwise':
      return `The compile writes the metadata block another way with this change in its rows. It leaves out the spaces around a value. With Use Pandoc syntax on, it writes each key in small letters. ${withFix('To keep the capitals of a key, turn off Use Pandoc syntax in the Processing pane of the format', 'processing')}`;
    case 'metadata-lost':
      return `The file no longer holds the metadata block in a form that can be told, so no row of the metadata changes. To bring a change to it back, put the block back at the top of the file as the compile writes it. ${withFix('To take rows out, take them out on the Metadata tab', 'metadata-rows')}`;
    case 'metadata-moved':
      return 'The compile writes the metadata block at the top of the file, so its place is no part of the project. To take out this change, move the block back to the top.';
    case 'metadata-gap':
      return 'The compile writes an empty line below the metadata block. Without it, the text below reads as a part of the block. To take out this change, put the empty line back.';
    case 'before-sections':
      return 'This text stands above the first section, so it belongs to no item. To keep the text, move it into a section.';
    case 'metadata-placeholder':
      return `The value of "${noMapBack.key}" is "${noMapBack.value}", whose placeholder writes this text. ${withFix('To change it, change the value on the Metadata tab', 'metadata-rows')} ${withFix('Or change what the placeholder reads, such as the Title on that tab', 'author-information')}`;
  }
}

/**
 * The tool that may have written words that a person changed, as a sentence starts with it.
 *
 * @param words - The full path of the script in Write's place, if there is one.
 */
export const toolNamed = ({ script }: { script?: string }) =>
  script === undefined
    ? 'A tool that runs after the compile'
    : `The script in place of Write, ${script}, or a tool after it,`;

/** Why a change to words that a tool wrote, or one that goes with it, cannot map back. */
const toolText = (noMapBack: Because<'tool-words' | 'tool-words-half'>): string =>
  noMapBack.reason === 'tool-words'
    ? `${toolNamed(noMapBack)} wrote "${noMapBack.tool}", and the file now has "${noMapBack.now}". Which of the words are the tool's can't be told.`
    : "This change is in one block with a change to a tool's words, or it may be the other half of a move beside them. That change can't map back, so neither place changes.";

/** Why a change at the footnotes, or one whose place is unsure, cannot map back, with the change to the file or the project. */
// oxlint-disable-next-line typescript/consistent-return -- each reason has a case, so the type check fails on a new reason with none.
function footnoteText(
  noMapBack: Because<
    | 'footnote-gone'
    | 'footnote-elsewhere'
    | 'after-footnotes'
    | 'footnote-in-words'
    | 'footnote-in-front'
    | 'footnote-half'
    | 'paragraph-half'
    | 'words-half'
    | 'words-astray'
    | 'maybe-moved'
    | 'comment-places'
  >,
): string {
  switch (noMapBack.reason) {
    case 'footnote-gone':
      return 'The definition of a footnote went, and its marker stays in the text. To take the footnote out, take the marker out too.';
    case 'footnote-in-front':
      return "Front matter can't hold a footnote. To keep the footnote, move its marker into the text after the front matter.";
    case 'footnote-in-words':
      return "A title and a synopsis hold words alone, so a footnote has no place in them. To keep the footnote, move its marker into the item's text.";
    case 'paragraph-half':
      return "This paragraph moved between two items, or into a new document, and the change at its other place can't map back. So neither place changes, and the paragraph stays where it was. To move it, move it in the project.";
    case 'words-half':
      return "Words of this change may have moved to or from another place, and the change there can't map back. So neither place changes. To take the change in, make it at both places in the project.";
    case 'words-astray':
      return `With this change, these words would not go where the file has them: ${noMapBack.words.join(', ')}. To take the change in, make it in the item in the project.`;
    case 'maybe-moved':
      return `"${noMapBack.was}" and "${noMapBack.now}" share words, so they may be one paragraph that moved. The change at one of its places can't map back, so neither place changes. To take the change in, make it at both places in the project.`;
    case 'comment-places':
      return `The words "${noMapBack.words}" of the ${noteKind(noMapBack)} "${noMapBack.comment}" are not where they were, and the files do not show where the ${noteKind(noMapBack)} goes. So no place changes, and the ${noteKind(noMapBack)} stays on its words.`;
    case 'footnote-half':
      return "This footnote moved between two items, and the change to the other item can't map back. So neither item changes, and the footnote stays where it was. To move it, move it in the project.";
    case 'footnote-elsewhere':
      return "This footnote is not in one paragraph of the item's own text. It has more than one paragraph, or it is in another document that the item includes, in the item's notes or in another footnote. To change it, change it there in the project.";
    case 'after-footnotes':
      return 'The compile writes the footnotes last, so text after them has no place. To keep the text, move it above the footnotes.';
  }
}

/** Why text that the compile writes cannot map back. */
// oxlint-disable-next-line typescript/consistent-return -- each reason has a case, so the type check fails on a new reason with none.
function writtenText(
  reason:
    | 'layout-text'
    | 'metadata-block'
    | 'placeholders'
    | 'placeholder-words'
    | 'title-gone'
    | 'subtitles',
): string {
  switch (reason) {
    case 'title-gone':
      return `The heading that held the item's title went. ${withFix('To compile the item with no title, turn off Title in the layout of its section type', 'content-columns')}`;
    case 'layout-text':
      return `The section layout writes this text. ${withFix("To change it, change the layout in the format's Section Layouts pane", 'section-layouts')} ${withFix('Or give the section type another layout', 'assigning-layouts')}`;
    case 'subtitles':
      return `The format writes this subtitle, with Insert subtitles between text elements on. ${withFix('To leave out every subtitle, turn that option off', 'global-layout-options')}`;
    case 'metadata-block':
      return `The format writes this line of the metadata block. ${withFix("To change it, change the format's Metadata pane", 'metadata-pane')}`;
    case 'placeholders':
      return "A placeholder writes this text. To change it, change what the placeholder reads, such as the item's title or the project's metadata.";
    case 'placeholder-words':
      return `A placeholder writes these words, and the change touches them, so the placeholder would become plain text. ${withFix('To keep the placeholder, leave its words as the compile wrote them', 'placeholder-tags')} To change them, change what the placeholder reads, such as the item's title or the project's metadata.`;
  }
}

/** Why a replacement row cannot run back, with the change to the row that fixes it. */
// oxlint-disable-next-line typescript/consistent-return -- each reason has a case, so the type check fails on a new reason with none.
function rowText(noMapBack: RowNoWayBack | RowFeedsLater | Because<'row-finds'>): string {
  const { list, row } = noMapBack;
  const at = `Replacement ${row + 1} of ${LISTS[list]}`;
  const changeWith = withFix(
    'Where the row wrote the changed words, change its With column',
    'project-replacements',
  );
  switch (noMapBack.reason) {
    case 'regular-expression':
      return `${at} is a regular expression, so its text cannot give what it matched. ${changeWith}`;
    case 'any-text':
      return `${at} stands for any text with $@, so its text cannot give what it matched. ${changeWith}`;
    case 'writes-placeholder':
      return `${at} writes a placeholder, which the compile fills in. ${changeWith}`;
    case 'removes-text':
      return `${at} writes nothing in place of its text. ${withFix('To compile its text, turn the row off with its checkbox', 'disable-replacement')}`;
    case 'any-case':
      return `${at} matches any capitals, and its text keeps none of them. ${withFix('To keep them, turn Case-Sensitive on for the row', 'project-replacements')}`;
    case 'feeds-later':
      return feedsLaterText(noMapBack);
    case 'row-finds':
      return `${at} finds words of this change, and writes others in their place. ${withFix('To keep the words, turn the row off with its checkbox', 'disable-replacement')}`;
  }
}

/** Words for a list of numbers, joined with "and". */
const listed = new Intl.ListFormat('en', { type: 'conjunction' });

/**
 * Why a replacement row's text never reaches the output: each later row that changes it, and the
 * move below the last of them that keeps it.
 */
function feedsLaterText({ list, row, later }: RowFeedsLater): string {
  const rows = later.map((at) => `${at + 1}`);
  const changes =
    later.length === 1
      ? `Replacement ${rows[0]} of ${LISTS[list]} changes`
      : `Replacements ${listed.format(rows)} of ${LISTS[list]} change`;
  return `${changes} the text that replacement ${row + 1} writes. ${withFix(`To keep that text, drag replacement ${row + 1} below replacement ${rows.at(-1)}`, 'replacement-order')}`;
}

/** Why the whole section of an item went, with the fixes that compile to the file. */
function sectionGoneText(noMapBack: Because<'section-gone'>): string {
  const went = `The whole section of [${noMapBack.item}] went.`;
  if (noMapBack.fixes.length === 0) {
    return `${went} No fix compiles to the file.`;
  }
  const fixes = noMapBack.fixes.map(({ fix }) =>
    fix === 'trash' ? 'move the item to the Trash' : 'turn its Include in Compile off',
  );
  const pick = `${went} Pick one: ${fixes.join(', or ')}.`;
  return [pick, ...(noMapBack.takenBy ?? []).map(takenText)].join(' ');
}

/** What the project holds twice, once a place took text of a section that went. */
export const takenText = ({ name, isSure }: TakenBy) =>
  isSure
    ? `"${name}" took text of it, so the project holds that text twice until you pick a fix.`
    : `"${name}" may have taken text of it. If so, the project holds that text twice until you pick a fix.`;

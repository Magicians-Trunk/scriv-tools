/**
 * The forms of a project's files: each element, attribute and kind of value of its XML, and each
 * control word of its RTF. The projects of the Scrivener sitting hold only forms that
 * Scrivener writes, so that Scrivener
 * opens each one with no question and no repair.
 */
import * as path from 'node:path';
import { attributesOf, childNames, children, parseXml, text } from '../src/xml/xml.ts';
import type { XmlElement } from '../src/xml/xml.ts';
import { readRtfSyntax } from '../src/rtf/rtf-syntax.ts';
import type { RtfToken } from '../src/rtf/rtf-syntax.ts';
import scrivenerForms from './fixtures/scrivener-forms.json' with { type: 'json' };

/** The files that Scrivener 3.5.2 saved, or that it opened and compiled, by their folders. */
export const SCRIVENER_PROJECTS = [
  'alignment.scriv',
  'alignment2.scriv',
  'basic.scriv',
  'blank.scriv',
  'boundaries.scriv',
  'check-editor.scriv',
  'custom-fields.scriv',
  'followups.scriv',
  'keywords.scriv',
  'leftovers.scriv',
  'links.scriv',
  'notes.scriv',
  'numbering.scriv',
  'order.scriv',
  'outstanding.scriv',
  'pandoc-syntax',
  'placeholders.scriv',
  'raw-markup.scriv',
  'replacements.scriv',
  'shortcut-links.scriv',
  'sitting-case.scriv',
  'sitting-groups.scriv',
  'sitting-imported-items.scriv',
  'sitting-new-format.scriv',
  'sitting-rich-text.scriv',
  'sitting-title-links.scriv',
  'sitting-written.scriv',
  'spacing.scriv',
  'tables.scriv',
  'tables2.scriv',
  'title-links.scriv',
  'scrivener-compiles',
  'scrivener-snapshots',
  'sitting-comment-head',
  'sitting-emptied-trash',
  'sitting-formats',
  'sitting-options',
  'sitting-results',
  'sitting-search-index',
  'sitting-table-edits',
] as const;

/**
 * The forms of the files that Scrivener wrote, each by its place alone. They come from those files,
 * which stay outside the repository. The live check of the originals compares the two.
 */
export const SCRIVENER_FORMS: readonly string[] = scrivenerForms;

/**
 * The Scrivener manual's project, as Scrivener for the Mac 3.5.2 saved it. The copy that Literature
 * & Latte gives for download is saved by Scrivener for Windows, whose forms differ.
 */
const MANUAL = "the Scrivener manual's project, saved on the Mac";

/** What the sitting of 26 December 2026 saved, which stays outside the repository. */
const SITTING = 'a project that Scrivener 3.5.2 saved in the first sitting';

/** Forms that no fixture shows, each with the file that shows it, which Scrivener for the Mac wrote. */
export const SHOWN_ELSEWHERE: Readonly<Record<string, string>> = {
  'Comments/Comment@Footnote = Yes or No': "Scrivener's Tutorial",
  'CompileFormat/SeparatorSettings/FolderSeparators/AfterOverride@Type = Double':
    "the separators of a layout in Scrivener's own formats, which hold the same element",
  'CompileFormat/SeparatorSettings/TextSeparators/AfterOverride@Type = PageBreak':
    "the separators of a layout in Scrivener's own formats, which hold the same element",
  'CompileFormat/SectionLayouts/Layout/Separators/AfterOverride@Type = Custom':
    "Scrivener's own formats",
  'CompileFormat/SectionLayouts/Layout/Separators/AfterOverride = text':
    "the separators between sections in Scrivener's own formats, which hold their text the same way",
  'CompileFormat/SectionLayouts/Layout/HideInToC': SITTING,
  'CompileFormat/SectionLayouts/Layout/HideInToC = Yes or No': SITTING,
  'CompileFormat/FormattingOptions/PlaceholderTitlesOmitPrefixAndSuffix': SITTING,
  'CompileFormat/FormattingOptions/PlaceholderTitlesOmitPrefixAndSuffix = Yes or No': SITTING,
  'CompileSettings/ProjectSettings/Options/Ebook/TOC/HTML@BoldTopLevel = Yes or No': SITTING,
  'RTF \\up': SITTING,
  'RTF \\dn': SITTING,
  'CompileFormat/Replacements/Replacement@CaseSensitive = Yes or No': MANUAL,
  'CompileFormat/Replacements/Replacement@Ignore = Yes or No': MANUAL,
  'CompileFormat/Replacements/Replacement@WholeWord = Yes or No':
    'the project list of the fixture pandoc-syntax, which holds the same rows',
  'CompileFormat/Styles/Style/ParaPrefix': "Scrivener's Plain Manuscript format",
  'CompileFormat/Transformations/PlainTextConversion = Script+Margin':
    "Scrivener's Plain Screenplay format",
  'CompileSettings/ProjectSettings/Replacements/Replacement@RegEx = Yes or No':
    'the lists of the formats in the fixtures, which hold the same rows',
  'CompileFormat/FootnotesAndComments/Footnotes/EndnotesArrangement/SectionGrouping@Group = Yes or No':
    "Scrivener's own formats",
  'CompileFormat/SeparatorSettings/TextSeparators/Before@Type = PageBreak':
    "Scrivener's own formats",
  'CompileFormat/SeparatorSettings/TextSeparators/Between@Type = PageBreak':
    "Scrivener's own formats",
  'CompileFormat/SupportedTypes/Type = epub3': "Scrivener's E-book format",
  'CompileFormat/SupportedTypes/Type = txt': "Scrivener's Plain Screenplay format",
  'CompileFormat/TitleLinks/PrefixSeparator@Override = Yes or No': "Scrivener's own formats",
  'CompileFormat/TitleLinks/UpdateLinksWithPrefixAndSuffix@PrefixOnly = Yes or No':
    "Scrivener's own formats",
  'ScrivenerProject/Collections/Collection@Type = SavedSearch': MANUAL,
  'ScrivenerProject/Collections/Collection/SearchSettings@Operator = Exact': MANUAL,
  'ScrivenerProject/Collections/Collection/SearchSettings@Scope = Draft': MANUAL,
  'ScrivenerProject/Collections/Collection/SearchSettings@Type = Text':
    'SEARCH_FIELDS, whose comment names the list that holds it',
  'ScrivenerProject/CustomMetaDataSettings/MetaDataField@Type = List': MANUAL,
  'ScrivenerProject/CustomMetaDataSettings/MetaDataField/ListOptions': MANUAL,
  'ScrivenerProject/CustomMetaDataSettings/MetaDataField/ListOptions@None': MANUAL,
  'ScrivenerProject/CustomMetaDataSettings/MetaDataField/ListOptions/Option': MANUAL,
  'ScrivenerProject/CustomMetaDataSettings/MetaDataField/ListOptions/Option@ID = a whole number':
    MANUAL,
};

/** The root element of each XML file, by its file name or its extension. */
const ROOTS: Readonly<Record<string, string>> = {
  '.comments': 'Comments',
  'index.xml': 'Snapshots',
  '.scrivx': 'ScrivenerProject',
  '.scrformat': 'CompileFormat',
  'compile.xml': 'CompileSettings',
  'styles.xml': 'Styles',
};

/** The elements and attributes that hold words of the person's own, or any number. */
const FREE = new Set([
  'Name',
  'Title',
  'FieldID',
  'Value',
  'MetaDataFilterID',
  'Prefix',
  'Suffix',
  'Replace',
  'With',
  'Creator',
  'Device',
  'Author',
  'Forename',
  'Surname',
  'Before',
  'Between',
  'After',
  'SearchSettings',
  'ProjectTitle',
  'ProjectAbbreviatedTitle',
  'Font',
  'Color',
  'Identifier',
  'Label',
  'Status',
  'Option',
  'Item',
  'ParaPrefix',
  'ParaSuffix',
  'AnnotationPrefix',
  'AnnotationSuffix',
  'CommentFormatString',
  'Key',
  'None',
  'StyleIDs',
  'Comment',
]);

/** The attributes that name a person's own entry in words, by the element that holds them. */
const NAMED = new Set(['MetaDataField@ID']);

/** The elements that hold the name of a person's own entry, by their paths. */
const NAMES = new Set(['ScrivenerProject/SectionTypes/TypeDefinitions/Type']);

/** An item in the binder is the same at each depth. */
const DEEPER = /\/(BinderItem|Keyword)\/Children\/\1$/;

/** What kind of value a text is: a word of Scrivener's as it is, and any other by its kind alone. */
function kindOf(value: string): string {
  const kinds: [RegExp, string][] = [
    [/^$/, 'nothing'],
    [/^(?:Yes|No)$/, 'Yes or No'],
    [/^(?:On|Off)$/, 'On or Off'],
    [/^[0-9A-F]{8}(?:-[0-9A-F]{4}){3}-[0-9A-F]{12}$/, 'a UUID'],
    [/^-?\d+$/, 'a whole number'],
    [/^-?[\d.,\s-]+$/, 'numbers'],
    [/^\d{4}-\d{2}-\d{2} /, 'a date'],
    [/^[A-Za-z][A-Za-z\d+-]*$/, value],
  ];
  return kinds.find(([pattern]) => pattern.test(value))?.[1] ?? 'text';
}

/** Adds the forms of an element and of all that it holds. */
function addForms(element: XmlElement, name: string, at: string, forms: Set<string>) {
  const here = at.replace(DEEPER, '/$1');
  forms.add(here);
  for (const [attribute, value] of attributesOf(element)) {
    const place = `${name}@${attribute}`;
    const isFree = FREE.has(attribute) || NAMED.has(place);
    forms.add(`${here}@${attribute}${isFree ? '' : ` = ${kindOf(value)}`}`);
  }
  const names = childNames(element);
  if (names.length === 0 && !FREE.has(name) && !NAMES.has(here)) {
    forms.add(`${here} = ${kindOf(text(element).trim())}`);
  }
  for (const child of names) {
    for (const each of children(element, child)) {
      addForms(each, child, `${here}/${child}`, forms);
    }
  }
}

/** Adds each control word of RTF, with no number. */
function addWords(tokens: readonly RtfToken[], forms: Set<string>) {
  for (const token of tokens) {
    if (token.kind === 'group') {
      addWords(token.tokens, forms);
    } else if (token.kind === 'control') {
      forms.add(`RTF \\${token.word}`);
    }
  }
}

/**
 * The forms of a project's files: its XML, with its comments and the index of its snapshots, and its
 * RTF. It reads neither the numbers of RTF nor the marks that Scrivener keeps in the text.
 *
 * @param files - The project's files, by their paths.
 * @returns Each form once: an element's path, an attribute's after `@`, each with its kind of value,
 *   and a control word of RTF.
 */
export function formsOf(files: Iterable<readonly [string, Uint8Array]>): Set<string> {
  const forms = new Set<string>();
  for (const [file, bytes] of files) {
    const root = ROOTS[path.basename(file)] ?? ROOTS[path.extname(file)];
    if (root !== undefined) {
      const element = parseXml(new TextDecoder().decode(bytes), root)!;
      addForms(element, root, root, forms);
    } else if (path.extname(file) === '.rtf') {
      addWords(readRtfSyntax(new TextDecoder('latin1').decode(bytes)), forms);
    }
  }
  return forms;
}

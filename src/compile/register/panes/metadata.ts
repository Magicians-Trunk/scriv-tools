/** Scrivener's Metadata tab, and the title and authors of a project. */
import { A_RULE, AS_A_LIST, noEffect, NOT_PROVEN, NOT_SHOWN, written } from '../setting-entry.ts';
import type { PaneEntries } from '../setting-entry.ts';

/** Where the files hold what this pane sets. */
const METADATA = 'CompileSettings/ProjectSettings/MetaData';

export const metadata = {
  title: {
    name: 'Title',
    pane: 'Metadata tab',
    at: [`${METADATA}/ProjectTitle`],
    state: written('placeholders'),
    labels: ['Title:'],
  },
  'abbreviated-title': {
    name: 'Abbreviated Title',
    pane: 'Metadata tab',
    at: [`${METADATA}/ProjectAbbreviatedTitle`],
    state: written('placeholders'),
    labels: ['Abbreviated Title:'],
  },
  authors: {
    name: 'Authors',
    pane: 'Metadata tab',
    at: [`${METADATA}/Authors/Author`],
    state: written('outstanding', 'It writes the first author, as Scrivener does.'),
    labels: ['Authors:'],
  },
  forename: {
    name: 'Forename',
    pane: 'Metadata tab',
    at: [`${METADATA}/Forename`],
    state: written(NOT_PROVEN),
    labels: ['Forename:'],
  },
  surname: {
    name: 'Surname',
    pane: 'Metadata tab',
    at: [`${METADATA}/Surname`],
    state: written(NOT_PROVEN),
    labels: ['Surname:'],
  },
  'markdown-metadata': {
    name: 'Metadata key and value',
    pane: 'Metadata tab, Markdown metadata',
    at: [`${METADATA}/MMDMetaData/Value`, `${METADATA}/MMDMetaData/Value@Key`],
    state: written('basic'),
    noLabel: AS_A_LIST,
  },
  'markdown-metadata-order': {
    name: 'Order of the metadata keys',
    pane: 'Metadata tab, Markdown metadata',
    at: [`${METADATA}/MMDMetaData/Value`],
    state: written(NOT_PROVEN),
    noLabel: AS_A_LIST,
  },
  'metadata-document': {
    name: 'Metadata document in the compiled items',
    pane: 'Contents tab and Metadata tab',
    state: written(
      'sitting-title-links',
      'It stops in a format with no place for the metadata of the project.',
    ),
    noField: 'The title of the document decides it.',
    noLabel: A_RULE,
  },
  'fountain-title-page': {
    name: 'Title page metadata',
    pane: 'Metadata tab',
    at: [
      `${METADATA}/FountainTitlePageMetaData/Value`,
      `${METADATA}/FountainTitlePageMetaData/Value@Key`,
    ],
    state: noEffect('Only Fountain files read it.'),
    noLabel: AS_A_LIST,
  },
  subject: {
    name: 'Subject and Subjects',
    pane: 'Metadata tab',
    unread: [`${METADATA}/Subject`, `${METADATA}/Subjects`],
    state: noEffect(
      'Only the properties of a word processor file, a web page or an ebook take it.',
    ),
    labels: ['Subjects:', 'Subject:'],
  },
  company: {
    name: 'Company',
    pane: 'Metadata tab',
    unread: [`${METADATA}/Company`],
    state: noEffect(
      'Only the properties of a word processor file, a web page or an ebook take it.',
    ),
    labels: ['Company:'],
  },
  copyright: {
    name: 'Copyright',
    pane: 'Metadata tab',
    unread: [`${METADATA}/Copyright`],
    state: noEffect(
      'Only the properties of a word processor file, a web page or an ebook take it.',
    ),
    noLabel: NOT_SHOWN,
  },
  keywords: {
    name: 'Keywords',
    pane: 'Metadata tab',
    unread: [`${METADATA}/Keywords`],
    state: noEffect(
      'Only the properties of a word processor file, a web page or an ebook take it.',
    ),
    labels: ['Keywords:'],
  },
  comments: {
    name: 'Comments',
    pane: 'Metadata tab',
    unread: [`${METADATA}/Comments`],
    state: noEffect(
      'Only the properties of a word processor file, a web page or an ebook take it.',
    ),
    labels: ['Comments:'],
  },
  contributors: {
    name: 'Contributors',
    pane: 'Metadata tab',
    unread: [`${METADATA}/Contributors`],
    state: noEffect('Only the properties of an ebook take it.'),
    labels: ['Contributors:'],
  },
  description: {
    name: 'Description',
    pane: 'Metadata tab',
    unread: [`${METADATA}/EbookDescription`],
    state: noEffect('Only the properties of an ebook take it.'),
    labels: ['Description:'],
  },
  publisher: {
    name: 'Publisher',
    pane: 'Metadata tab',
    unread: [`${METADATA}/EbookPublisher`],
    state: noEffect('Only the properties of an ebook take it.'),
    labels: ['Publisher:'],
  },
  rights: {
    name: 'Rights',
    pane: 'Metadata tab',
    unread: [`${METADATA}/EbookRights`],
    state: noEffect('Only the properties of an ebook take it.'),
    labels: ['Rights:'],
  },
  date: {
    name: 'Date',
    pane: 'Metadata tab',
    unread: [`${METADATA}/EbookDate`],
    state: noEffect('Only the properties of an ebook take it.'),
    labels: ['Date:'],
  },
  'book-id': {
    name: 'Use custom book ID, and Include book version number',
    pane: 'Metadata tab',
    unread: [
      `${METADATA}/UseCustomEbookIdentifier`,
      `${METADATA}/CustomEbookIdentifier`,
      `${METADATA}/UseEbookVersion`,
      `${METADATA}/EbookVersion`,
    ],
    state: noEffect('Only the properties of an ebook take it.'),
    labels: ['Use custom book ID:', 'Version:', 'Include book version number'],
  },
  language: {
    name: 'Language Code',
    pane: 'Metadata tab',
    at: [`${METADATA}/EbookLanguage`],
    state: noEffect('Only the properties of an ebook take it.'),
    labels: ['Language Code:'],
  },
  'author-details': {
    name: 'Author and Contributor Details: role and File As',
    pane: 'Metadata tab',
    at: [`${METADATA}/Authors/Author@Role`],
    unread: [`${METADATA}/Authors/Author@FileAs`],
    state: noEffect('Only the properties of an ebook take it.'),
    labels: ['Author and Contributor Details...'],
  },
} satisfies PaneEntries;

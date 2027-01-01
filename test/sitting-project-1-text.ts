/**
 * The sections of project 1 of the sitting for the text itself: tables, lists, notes,
 * pictures, rich text that becomes Markdown, repeated headings, spacing and more placeholders. The
 * text is RTF in the forms that Scrivener writes.
 */
import { setCustomField, setItem } from '../src/binder/binder-edit.ts';
import { flatten } from '../src/project/project.ts';
import { addSectionType } from '../src/binder/list-names.ts';
import type { BinderItem } from '../src/binder/binder-item.ts';
import { plainDocument, readDocumentText } from '../src/document/document.ts';
import type { Comment, DocumentText } from '../src/document/document.ts';
import { pictureFrom } from '../src/edit/picture-file.ts';
import { derivedIds } from '../src/project/project-ids.ts';
import { addSittingItem, draftOf } from './sitting-build.ts';
import type { Building, SittingDocuments } from './sitting-build.ts';
import { stripedPng } from './sitting-image.ts';
import { formatted, linesOf, plain, richText } from './sitting-text.ts';
import {
  annotation,
  BULLET,
  CIRCLE,
  footnote,
  LINE,
  LIST,
  link,
  listItem,
  PARA,
  PLAIN,
  preserved,
  rtfDocument,
  struck,
  table,
} from './rtf-builder.ts';

/** The section type and the layout that write an item's text with no title. */
export const TEXT_ALONE = 'Text Alone';

/** The item whose last paragraph is raw markup, which a compile of it alone writes last. */
export const ENDS_IN_RAW = 'Ends in Raw Markup';

/** The section types whose layout includes a document in its section prefix, and in its title prefix. */
export const INCLUDING_LAYOUTS = ['Include In Prefix', 'Include In Title Prefix'] as const;

/** The document that those layouts include. */
export const INCLUDED = 'Included Notes';

/** The section types with no layout. The sitting gives the first one As-Is by hand. */
const BARE_TYPES = ['As It Is', 'No Layout'] as const;

/** The layout that writes an item's custom fields with its metadata. */
export const WITH_METADATA = 'Metadata and Text';

/** The item whose title is spaces alone. */
const SPACES = '   ';

/** The title of an item whose title prefix has a style that writes text. */
const STYLED_PREFIX = 'Part Para Title Prefix Override';

/** The size of the sitting's picture, in pixels. */
export const PICTURE = { width: 120, height: 60 } as const;

/** The colour of a new linked comment, as Scrivener's tutorial holds one. */
const COMMENT_COLOUR = [1, 0.988_235, 0.439_216];

/** The six colours that the sitting gives comments, by their names in Scrivener's menu. */
export const COLOURS = ['Yellow', 'Orange', 'Red', 'Green', 'Blue', 'Purple'] as const;

/** Points to a paragraph's spacing, in twips. */
const TWIPS = 20;

/** The letters of the alphabet, and two more, so that a counter goes past z. */
const PAST_Z = 28;

const ids = derivedIds('sitting-1 comments');

/** The sitting's picture in base64. */
const stripedBase64 = () =>
  Buffer.from(stripedPng(PICTURE.width, PICTURE.height)).toString('base64');

/** Paragraphs of RTF, one after the other. */
const paragraphs = (...lines: string[]) => lines.join(PARA);

/** Paragraphs in one style, by its index in the document's styles. */
const styled = (index: number, ...lines: string[]) =>
  `<$Scr_Ps::${index}>${paragraphs(...lines)}<!$Scr_Ps::${index}>`;

/** A document from RTF, with the styles that its markers name and its linked notes. */
const fromRtf = (body: string, styleIds: string[] = [], comments: Comment[] = []): DocumentText =>
  readDocumentText(rtfDocument(body), styleIds, comments);

/** A linked note, and the link in the text that names it. */
function linkedNote(name: string, on: string, says: string, isFootnote = false) {
  const id = ids(name);
  const note: Comment = { id, color: COMMENT_COLOUR, text: plainDocument(says) };
  if (isFootnote) {
    note.footnote = true;
  }
  return { note, link: link(`scrivcmt://${id}`, on) };
}

/** A folder of cases, each an item with its title and text. */
function addCases(
  building: Building,
  documents: SittingDocuments,
  folder: string,
  cases: Readonly<Record<string, DocumentText>>,
): Map<string, BinderItem> {
  const parent = addSittingItem(building, draftOf(building), folder, 'Folder');
  return new Map(
    Object.entries(cases).map(([title, content]) => {
      const item = addSittingItem(building, parent, title);
      documents.set(item.id, { content });
      return [title, item];
    }),
  );
}

/** A table's row of two plain cells. */
const pair = (left: string, right: string) => [{ text: left }, { text: right }];

/** Adds the tables and the lists. */
function addTablesAndLists(
  building: Building,
  documents: SittingDocuments,
  [caption = '', quote = '', code = '']: string[],
) {
  addCases(building, documents, 'Tables and Lists', {
    'Justified Cell': fromRtf(
      `Before.${PARA}${table([[{ text: 'Plain' }, { text: 'Justified', align: 'qj' }], pair('a', 'b')])}${PLAIN}After.`,
    ),
    'Bar in a Cell': fromRtf(
      `${table([pair('A', 'B'), pair('one | two', 'three')])}${PLAIN}After.`,
    ),
    'Adjacent Tables': fromRtf(
      `${table([pair('First', 'Table'), pair('a', 'b')])}${table([pair('Second', 'Table'), pair('c', 'd')])}${PLAIN}After.`,
    ),
    'Adjacent Tables with a Caption': fromRtf(
      `${table([pair('First', 'Table'), pair('a', 'b')])}${PLAIN}<$Scr_Ps::0>Caption above the second${PARA}<!$Scr_Ps::0>${table([pair('Second', 'Table'), pair('c', 'd')])}${PLAIN}After.`,
      [caption],
    ),
    'Caption after a Table': fromRtf(
      `${table([pair('A', 'B'), pair('a', 'b')])}${PLAIN}<$Scr_Ps::0>Table caption text.${PARA}<!$Scr_Ps::0>After.`,
      [caption],
    ),
    'Nested List': fromRtf(
      `${LIST}${listItem(1, 0, BULLET, 'Bullet one')}${listItem(1, 1, CIRCLE, 'Nested one')}${listItem(1, 0, BULLET, 'Bullet two')}${PLAIN}After.`,
    ),
    'Two Numbered Lists': fromRtf(
      `${LIST}${listItem(1, 0, '1.', 'First list')}${listItem(2, 0, '1.', 'Second list')}${PLAIN}After.`,
      [],
    ),
    'Table to Nest In': fromRtf(
      `${table([pair('A', 'Nest a table here'), pair('a', 'b')])}${PLAIN}After.`,
    ),
    'Styles in Cells': fromRtf(
      `${table([
        pair(styled(0, 'Quoted one', 'Quoted two'), styled(1, 'code in a cell')),
        pair(styled(0, `Quoted${LINE}after a line break`), 'b'),
      ])}${PLAIN}After.`,
      [quote, code],
    ),
    'Style across a Table': fromRtf(
      `<$Scr_Ps::0>Before the table.${PARA}${table([pair('In the style', 'b')])}${PLAIN}After the table.<!$Scr_Ps::0>`,
      [quote],
    ),
    'Ends in a Table': fromRtf(`Before.${PARA}${table([pair('Last', 'table')])}`),
  });
}

/** Adds the notes: inline and linked, over several paragraphs, and in six colours. */
function addNotes(building: Building, documents: SittingDocuments) {
  const long = linkedNote('long', 'here', 'First note paragraph.\nSecond note paragraph.', true);
  const comment = linkedNote('comment', 'commented', 'A comment.');
  const twoParagraphs = linkedNote('comment 2', 'commented', 'First comment.\nSecond comment.');
  const colours = COLOURS.map((name) => linkedNote(name, name, name));
  addCases(building, documents, 'Notes', {
    'Notes over Paragraphs': fromRtf(
      paragraphs(
        `An annotation ${annotation(paragraphs('starts here', 'and ends here'))} in the text.`,
        `An inline footnote${footnote(paragraphs('Starts here', 'and ends here.'))} in the text.`,
        `A linked footnote ${long.link}.`,
        `A ${comment.link} word, and one ${twoParagraphs.link} twice.`,
      ),
      [],
      [long.note, comment.note, twoParagraphs.note],
    ),
    'Referenced Footnotes': fromRtf(
      paragraphs(
        `One${footnote('[@smith2020]')} and two${footnote('[@smith2020] With more text.')}.`,
        `A marker${footnote('A footnote with a marker.')}.`,
      ),
    ),
    'Comment Colours': fromRtf(
      paragraphs(...colours.map((each) => each.link)),
      [],
      colours.map(({ note }) => note),
    ),
    'Notes across Blocks': fromRtf(
      `${LIST}${listItem(1, 0, BULLET, 'Item one')}${listItem(1, 0, BULLET, 'Item two')}${PLAIN}Between.${PARA}${table([[{ text: 'Cell one' }, { text: 'Cell two' }]])}${PLAIN}After.`,
    ),
  });
}

/** Adds the pictures, with and with no name, each caption form, and the image placeholders. */
async function addPictures(building: Building, documents: SittingDocuments, styles: string[]) {
  const data = stripedBase64();
  const { rtf } = await pictureFrom(building.files, 'striped.png', undefined, data);
  const unnamed = rtf.replace(String.raw`{\*\nisusfilename striped}`, '');
  const picture = `${rtf} `;
  addCases(building, documents, 'Images', {
    'Embedded Images': fromRtf(
      paragraphs(
        picture,
        'A paragraph under a named image.',
        `${unnamed} `,
        'A paragraph under an image with no name.',
      ),
    ),
    'Image Captions': fromRtf(
      paragraphs(
        picture,
        '"A caption in quotes"',
        picture,
        '[A caption in brackets]',
        picture,
        styled(0, 'A caption in the style'),
        picture,
        styled(1, '[A quoted caption in brackets]'),
        'After.',
      ),
      styles,
    ),
    'Image Caption in a Cell': fromRtf(
      `${table([
        pair(paragraphs(picture, '"A caption in a cell"'), 'b'),
        pair(paragraphs(picture, '[A caption in brackets]'), 'b'),
      ])}${PLAIN}After.`,
    ),
    'Image Placeholders': linesOf(
      'All: <$img:sitting-image;w=60;h=30;ebook=50%>',
      'Width: <$img:sitting-image;w=90>',
      'Height: <$img:sitting-image;h=20>',
      'Again: <$img:sitting-image;w=30>',
    ),
  });
}

/** Adds the rich text that Convert rich text to MultiMarkdown turns into Markdown. */
function addMarkdownText(building: Building, documents: SittingDocuments, styles: string[]) {
  const cases = addCases(building, documents, 'Rich Text to Markdown', {
    'Typed Blocks': linesOf(
      '| A | B |',
      '| --- | --- |',
      '| a | b |',
      '',
      '```ts',
      'const a = 1;',
      '```',
      '',
      'The end.',
    ),
    'Typed Front Matter': linesOf('---', 'title: Typed', 'draft: true', '---', 'The text.'),
    'Paragraphs in Blocks': fromRtf(
      paragraphs(
        'One.',
        '',
        'Two, after an empty line.',
        styled(0, 'Quoted one.', 'Quoted two.'),
        styled(1, 'code one', 'code two'),
        styled(2, '<b>raw one</b>', '<b>raw two</b>'),
        preserved(paragraphs('Preserved one.', 'Preserved two.')),
        'The end.',
      ),
      styles,
    ),
    'A *Marked* Title [1]': linesOf('An item whose title holds marks of Markdown.'),
    'Struck across a Note': fromRtf(
      `Text ${struck(`struck before${footnote('A struck footnote.')} and after`)} it.`,
    ),
    'Marks to Replace': linesOf('Salt & pepper -> soup.', '"Straight" and a_b_c * d.'),
    'Other Scripts': linesOf('עברית and العربية.', '漢字とかな。', 'e\u0301 and a\u0308.'),
    'Quote Marks': fromRtf(
      String.raw`\'84German\'93 and \'abFrench\'bb and \'93English\'94, 1st and 2nd.`,
    ),
    'Spaces at a Start': linesOf(
      'One.',
      '  Two spaces.',
      '    Four spaces.',
      '\tA tab.',
      '   ',
      'End.',
    ),
    'Trailing Spaces': fromRtf(
      paragraphs(
        'Code: <$Scr_Cs::0>Page: <!$Scr_Cs::0>here.',
        'Styled: <$Scr_Cs::1>Page: <!$Scr_Cs::1>here.',
        String.raw`Bold: \b Page: \b0 here.   `,
      ),
      styles.slice(3),
    ),
    'Raw with Space': richText(
      ['Before.', styled(0, 'raw one'), '', styled(0, 'raw two'), 'After.'].map((text) => ({
        runs: [plain(text)],
        format: { spaceBefore: 12 * TWIPS, spaceAfter: 12 * TWIPS },
      })),
      [styles[2]!],
    ),
    [ENDS_IN_RAW]: richText(
      ['The file ends in raw markup.', styled(0, '<div>x</div>')].map((text) => ({
        runs: [plain(text)],
        format: { spaceAfter: 12 * TWIPS },
      })),
      [styles[2]!],
    ),
    'Ends in an Empty Line': linesOf('The section ends in an empty line.', ''),
    'Faces to Change': linesOf(
      ...['Monaco', 'Cambria', 'Lucida Grande', 'Didot', 'Courier Prime'].flatMap((face) => [
        `${face} bold`,
        `${face} italic`,
        `${face} both`,
      ]),
      'Double underline',
    ),
  });
  setItem(building.project, cases.get(ENDS_IN_RAW)!, { section: TEXT_ALONE });
  const marked = cases.get('A *Marked* Title [1]')!;
  documents.set(cases.get('Marks to Replace')!.id, {
    content: fromRtf(
      paragraphs(
        'Salt & pepper -> soup.',
        '"Straight" and a_b_c * d.',
        `See ${link(`scrivlnk://${marked.id}`, marked.title!)}.`,
      ),
    ),
  });
}

/** Adds the repeated headings, and the links to them and to an item with no title. */
function addRepeatedHeadings(building: Building, documents: SittingDocuments) {
  const folder = addSittingItem(building, draftOf(building), 'Repeated Headings', 'Folder');
  const texts: [string, string[]][] = [
    ['Repeat One', ['## Same Heading', 'One text.']],
    ['Repeat Two', ['## Same Heading', 'Two text.']],
    ['Repeat Three', ['Three intro.', '## Same Heading', 'Three text.']],
    ['Repeat Four', ['## License', 'Four text.']],
    ['Repeat Five', ['## License', 'Five text.']],
    ['', ['## Run `vp` now', 'Markup text.']],
  ];
  const targets = texts.map(([title, lines]) => {
    const item = addSittingItem(building, folder, title);
    if (title === '') {
      delete item.title;
    }
    setItem(building.project, item, { section: TEXT_ALONE });
    documents.set(item.id, { content: linesOf(...lines) });
    return item;
  });
  const linking = addSittingItem(building, folder, 'Links to Headings');
  documents.set(linking.id, {
    content: fromRtf(
      paragraphs(
        ...targets.map(
          (item) => `See ${link(`scrivlnk://${item.id}`, item.title ?? 'the markup')}.`,
        ),
      ),
    ),
  });
}

/** A line that says its own spacing, in points, and its font size. */
const spaced = (after: number, before = 0, size = 12) => ({
  runs: [formatted(`${before} before, ${after} after, size ${size}.`, { size })],
  format: { spaceBefore: before * TWIPS, spaceAfter: after * TWIPS },
});

/** Adds an item of each section type with no layout, and links to items with little to name them. */
function addBareItems(building: Building, documents: SittingDocuments) {
  const { project } = building;
  const folder = addSittingItem(building, draftOf(building), 'Bare Items', 'Folder');
  for (const name of BARE_TYPES) {
    addSectionType(project, name);
    const item = addSittingItem(building, folder, name);
    setItem(project, item, { section: name });
    documents.set(item.id, { content: linesOf(`The text of ${name}.`) });
  }
  const left = addSittingItem(building, folder, 'Left Out');
  setItem(project, left, { include: false });
  documents.set(left.id, { content: linesOf('No compile writes this.') });
  const cleared = addSittingItem(building, folder, 'Title to Clear');
  documents.set(cleared.id, { content: linesOf('An item whose title a person clears.') });
  const empty = addSittingItem(building, folder, '');
  delete empty.title;
  const styledTitle = flatten(project.binder).find(({ title }) => title === STYLED_PREFIX);
  const linking = addSittingItem(building, folder, 'Links to Bare Items');
  documents.set(linking.id, {
    content: fromRtf(
      paragraphs(
        `Left out: ${link(`scrivlnk://${left.id}`, 'Left Out')}.`,
        `Its number: ${link(`scrivlnk://${left.id}`, '<$hn>')}.`,
        `No text: ${link(`scrivlnk://${empty.id}`, 'Empty')}.`,
        `A style that writes text: ${link(`scrivlnk://${styledTitle!.id}`, styledTitle!.title!)}.`,
      ),
    ),
  });
}

/** Adds the lines whose spacing and font size show how Paragraph spacing counts empty lines. */
function addSpacing(building: Building, documents: SittingDocuments) {
  const item = addSittingItem(building, draftOf(building), 'Spacing by the Point');
  documents.set(item.id, {
    content: richText([
      ...[6, 12, 18, 28, 30].map((after) => spaced(after)),
      spaced(12, 12),
      spaced(28, 0, 24),
      { runs: [plain('End.')] },
    ]),
  });
}

/** One counter's placeholder, as often as takes it past z. */
const counters = (name: string) => Array.from({ length: PAST_Z }, () => `<$${name}>`).join(' ');

/** Adds the placeholders that the register does not name in this form, and the included document. */
function addMorePlaceholders(building: Building, documents: SittingDocuments) {
  const note = footnote('A footnote to include.');
  const counted = linkedNote('counted', 'four', 'A comment to count.');
  const cases = addCases(building, documents, 'More Placeholders', {
    'Past Z': linesOf(counters('l'), counters('L')),
    'Dates by Field': linesOf(
      ...['b', 'U', 'V', 'EEEEEE', 'QQQQ'].map((field) => `${field}: <$date:${field}>`),
      'The time of the compile: <$fulltime>',
    ),
    'Names in Capitals': linesOf(
      '<$TITLE> <$Title> <$N> <$BLANK_PAGE>',
      'Lines: <$linecount>',
      'End.',
    ),
    'Streams before a Start': linesOf(
      'Before: <$n#early>.',
      'Start: <$n:early>.',
      'After: <$n#early>.',
    ),
    'Past Its Level': linesOf('<$level4_title> and <$rst_hn> and <$hn>.'),
    'Contents Titled': linesOf('<$toc>'),
    'Contents Untitled': linesOf('<$toc>'),
    'Fields Left Alone': linesOf('Done: <$custom:Done>. Due: <$custom:Due>.'),
    // The choice of Fields to Fill, so that its placeholder in a placeholder names a document.
    Final: linesOf('The text of Final.'),
    'Fields to Fill': linesOf(
      'Included: <$include:<$custom:Stage>>',
      'Stage: <$custom:Stage>.',
      'Done: <$custom:Done>. Due: <$custom:Due>.',
    ),
    'Includes in Places': fromRtf(
      `Link: ${link('https://example.com', '<$include:Included Notes>')}.${PARA}Note: ${annotation('<$include:Included Notes>')}.${PARA}${table([[{ text: '<$include:Included Notes>' }, { text: 'b' }]])}${PLAIN}Table: <$include:Bar in a Cell> on a line.${PARA}Table last: <$include:Ends in a Table> on a line.`,
    ),
    'Words to Count': fromRtf(`One two three${note}, ${counted.link}.`, [], [counted.note]),
    [SPACES]: linesOf('An item whose title is spaces alone.'),
  });
  const { project } = building;
  setItem(project, cases.get('Contents Untitled')!, { section: TEXT_ALONE });
  const words = cases.get('Words to Count')!.id;
  documents.set(words, {
    ...documents.get(words),
    synopsis: 'A synopsis to count.',
    notes: linesOf('Notes to count.'),
  });
  const fields = cases.get('Fields to Fill')!;
  const [stage] = project.customFields;
  setItem(project, fields, { section: WITH_METADATA, label: 'Red' });
  setCustomField(project, fields, stage!.id, stage!.listOptions!.options[1]!.id);
}

/** Adds more documents than the alphabet has letters, each with its number as letters. */
function addLetters(building: Building, documents: SittingDocuments) {
  const titles = Array.from({ length: PAST_Z }, (_, index) => `Letter ${index + 1}`);
  const texts = titles.map((title) => [title, linesOf('<$ahn> <$AHN> and <$hn>.')] as const);
  addCases(building, documents, 'Letters by Level', Object.fromEntries(texts));
}

/** Adds the document that layouts include, and an item of each layout that includes it. */
async function addIncluding(building: Building, documents: SittingDocuments) {
  const data = stripedBase64();
  const { rtf } = await pictureFrom(building.files, 'striped.png', undefined, data);
  const target = draftOf(building).children[0]!;
  const cases = addCases(building, documents, 'Including Layouts', {
    [INCLUDED]: fromRtf(
      paragraphs(
        `A footnote${footnote('The included footnote.')}, a ${link(`scrivlnk://${target.id}`, 'link')} and an image.`,
        `${rtf} `,
      ),
    ),
    ...Object.fromEntries(INCLUDING_LAYOUTS.map((name) => [name, linesOf(`The text of ${name}.`)])),
  });
  for (const name of INCLUDING_LAYOUTS) {
    setItem(building.project, cases.get(name)!, { section: name });
  }
}

/** Adds the sections of the cases of this module. */
export async function addTextCases(building: Building, documents: SittingDocuments): Promise<void> {
  const styleId = (name: string) =>
    building.project.styles.find((style) => style.name === name)!.id;
  addTablesAndLists(building, documents, ['Caption', 'Block Quote', 'Code Block'].map(styleId));
  addNotes(building, documents);
  await addPictures(building, documents, ['Caption', 'Block Quote'].map(styleId));
  addMarkdownText(
    building,
    documents,
    ['Block Quote', 'Code Block', 'Raw Heading', 'Code Span', 'Emphasis'].map(styleId),
  );
  addRepeatedHeadings(building, documents);
  addSpacing(building, documents);
  addBareItems(building, documents);
  addMorePlaceholders(building, documents);
  addLetters(building, documents);
  await addIncluding(building, documents);
}

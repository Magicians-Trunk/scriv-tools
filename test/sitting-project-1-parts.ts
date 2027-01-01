/**
 * The sections of project 1 of the sitting for what a layout's parts and a format's styles
 * do beside each other: header levels, a suffix after subdocuments that runs on into a list, a
 * deleted title, and two styles of one name.
 */
import { setItem } from '../src/binder/binder-edit.ts';
import { findFormatFile } from '../src/compile/compile-format.ts';
import type { FoundFormat } from '../src/compile/compile-format.ts';
import { changeFormatStyle } from '../src/compile/format-changes.ts';
import { readFormatDesign } from '../src/compile/format-design.ts';
import { setDesign } from '../src/compile/format-edit.ts';
import { plainDocument, readDocumentText } from '../src/document/document.ts';
import { derivedIds } from '../src/project/project-ids.ts';
import { BULLET, LIST, listItem, PARA, PLAIN, rtfDocument } from './rtf-builder.ts';
import { addSittingItem, draftOf, saveStep } from './sitting-build.ts';
import type { Building, SittingDocuments } from './sitting-build.ts';
import { addLayouts, LEVEL_STYLE } from './sitting-project-1-cases.ts';
import { linesOf } from './sitting-text.ts';

/** The layout whose text and notes samples each have an HTML header level. */
export const LEVEL_PARTS = 'Option Header Level';

/** The layout whose suffix comes after the subdocuments, with no paragraph break at its end. */
export const LATE_SUFFIX = 'Option Late Suffix';

/** The layout whose whole title is in a style that deletes its text. */
export const DELETED_TITLE = 'Option Deleted Title';

/** The style that deletes its text. */
export const DELETED_STYLE = 'Deleted Words';

/** The name that a paragraph style and a character style of each format share. */
export const TWIN_STYLE = 'Twin';

/** The bold character style with a prefix and a suffix of its own. */
const MARKED_BOLD = 'Marked Bold';

/** The separators that a list has before it, each with the text of a custom one. */
const SEPARATORS = [
  { type: 'Single', text: '' },
  { type: 'PageBreak', text: '' },
  { type: 'Custom', text: '* * *' },
] as const;

/** The layout of the list after a late suffix, for a separator. */
const listAfter = (separator: string) => `List after ${separator}`;

/** Text in an HTML header level, as Scrivener marks it. */
const atLevel = (level: number, text: string) => `<$Scr_H::${level}>${text}<!$Scr_H::${level}>`;

/** Adds the layouts of this module to the format, each with its section type, and the styles. */
export async function addPartLayouts(building: Building, format: string): Promise<void> {
  await addLayouts(
    building,
    [
      {
        name: LEVEL_PARTS,
        change: { titles: true, notes: true, text: true, overrideFormatting: true },
      },
      {
        name: LATE_SUFFIX,
        change: {
          titles: true,
          text: true,
          suffix: 'A suffix after the subdocuments.',
          suffixAfterSubdocuments: true,
        },
      },
      { name: DELETED_TITLE, change: { titles: true, text: true } },
      ...SEPARATORS.map(({ type, text }) => ({
        name: listAfter(type),
        change: {
          titles: false,
          text: true,
          ownSeparators: true,
          separatorBefore: type,
          separatorBeforeText: text,
        },
      })),
    ],
    format,
  );
  const styles = [
    [DELETED_STYLE, { add: 'Char', deleteText: true }],
    [TWIN_STYLE, { add: 'Para', prefix: '[paragraph twin]' }],
    [MARKED_BOLD, { add: 'Char', prefix: '<<b:', suffix: ':b>>' }],
  ] as const;
  for (const [name, change] of styles) {
    await saveStep(building, await changeFormatStyle(building.project, name, change, format));
  }
  const found = await findFormatFile(building.project, format);
  const design = readFormatDesign(found);
  setDesign(building.project, found, {
    ...design,
    styles: design.styles.map((style) =>
      style.name === MARKED_BOLD ? { ...style, bold: true } : style,
    ),
  });
  await saveStep(building, { formats: [found] });
}

/**
 * Gives the parts of the layouts their samples, and the format its second style of one name. A
 * design shows none of these, so each format takes them after the last copy of the base format.
 */
export function finishParts(found: FoundFormat): void {
  const { sectionLayouts, styles } = found.model;
  const styleOf = (name: string) => styles!.find((each) => each.name === name)!;
  const layoutOf = (name: string) => sectionLayouts.find((each) => each.name === name)!;
  const levels = layoutOf(LEVEL_PARTS);
  levels.formatting = {
    ...levels.formatting,
    text: { document: plainDocument(atLevel(3, 'Text')) },
    notes: { document: plainDocument(atLevel(4, 'Notes')) },
  };
  const deleted = layoutOf(DELETED_TITLE);
  deleted.formatting = {
    ...deleted.formatting,
    title: {
      styleIds: [styleOf(DELETED_STYLE).id],
      document: plainDocument('<$Scr_Cs::0>Title<!$Scr_Cs::0>'),
    },
  };
  styleOf(LEVEL_STYLE).format = plainDocument(atLevel(2, 'Attributes'));
  styles!.push({
    ...styleOf(TWIN_STYLE),
    id: derivedIds('sitting-1 twin')('Char'),
    type: 'Char',
    prefix: '[character twin]',
  });
}

/** Adds the items of this module's layouts, and the text in its styles. */
export function addPartSections(building: Building, documents: SittingDocuments): void {
  const { project } = building;
  const folder = addSittingItem(building, draftOf(building), 'Layout Parts', 'Folder');
  for (const name of [LEVEL_PARTS, DELETED_TITLE]) {
    const item = addSittingItem(building, folder, name);
    setItem(project, item, { section: name });
    documents.set(item.id, {
      content: linesOf(`The text of ${name}.`),
      notes: linesOf(`The notes of ${name}.`),
    });
  }
  for (const { type } of SEPARATORS) {
    const parent = addSittingItem(building, folder, `Suffix before ${type}`);
    setItem(project, parent, { section: LATE_SUFFIX });
    documents.set(parent.id, { content: linesOf(`The text before ${type}.`) });
    const child = addSittingItem(building, parent, `Subdocument before ${type}`);
    documents.set(child.id, { content: linesOf(`The subdocument before ${type}.`) });
    const next = addSittingItem(building, folder, listAfter(type));
    setItem(project, next, { section: listAfter(type) });
    const list = `${LIST}${listItem(1, 0, BULLET, 'List item one')}${listItem(1, 0, BULLET, 'List item two')}${PLAIN}After.`;
    documents.set(next.id, { content: readDocumentText(rtfDocument(list)) });
  }
  const words = addSittingItem(building, folder, 'Styled Words');
  const styleIds = [TWIN_STYLE, MARKED_BOLD].map(
    (name) => project.styles.find((style) => style.name === name)!.id,
  );
  documents.set(words.id, {
    content: readDocumentText(
      rtfDocument(
        [
          '<$Scr_Ps::0>A paragraph in the style of two names.<!$Scr_Ps::0>',
          'A <$Scr_Cs::1>bold<!$Scr_Cs::1> word with marks.',
        ].join(PARA),
      ),
      styleIds,
    ),
  });
}

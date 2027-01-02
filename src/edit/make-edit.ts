/** How the library makes each kind of edit in a document. */
import type { DocumentText } from '../document/document.ts';
import type { PlainLook } from '../rtf/plain-look.ts';
import type { ParagraphFormat } from '../rtf/rich-text.ts';
import { insertParagraphsIn, removeParagraphs, setParagraphStyle } from './edit.ts';
import type { OpenAt, Paragraph } from './edit-markers.ts';
import { paragraphAt } from './edit-pieces.ts';
import type { Styles } from './edit-pieces.ts';
import { putStretch } from './edit-stretch.ts';
import { changeLook, styleRange } from './edit-styles.ts';
import { shapeTableIn } from './edit-tables.ts';
import { replaceInlinesIn, replaceNoteTextIn, replaceRangeIn } from './edit-text.ts';
import type { DocumentEdit } from './editable.ts';
import { setKeepWithNext } from './keep-with-next.ts';
import { resetLook } from './paragraph-look.ts';
import { isEmptyParagraph, setApartAgain, setTextApart, takeSpaceBack } from './own-space.ts';
import { setSpace } from './paragraph-spacing.ts';
import { setBlockEdge } from './style-blocks.ts';

/** Puts a paragraph in a style, with the layout and the place in its block that the edit names. */
function restyle(
  project: Styles,
  edit: Extract<DocumentEdit, { kind: 'style' }>,
  document: DocumentText,
  plain?: PlainLook,
  opens?: OpenAt,
): void {
  const { paragraph, style, list, level, format, block } = edit;
  setParagraphStyle(project, document, paragraph, style, list, level, plain, opens);
  const restyled = paragraphAt(document, paragraph);
  if (format) {
    setLayout(restyled, format);
  } else if (isEmptyParagraph(restyled)) {
    setTextApart(project, document, { first: paragraph, count: 1 }, true, opens);
  }
  if (block) {
    setBlockEdge(document, paragraph, block, opens);
  }
}

/** Gives a paragraph a layout. It stays in its list. No restyle goes in a table. */
function setLayout(paragraph: Paragraph, format: ParagraphFormat): void {
  const { list } = paragraph.format;
  paragraph.format = { ...format, ...(list && { list }) };
}

/**
 * Makes an edit of a paragraph's text. Words that go in an empty paragraph are new text there, and
 * the space that they got goes with the last of them.
 */
async function withNewText(
  project: Styles,
  document: DocumentText,
  paragraph: number,
  opens: OpenAt | undefined,
  edit: () => Promise<void>,
): Promise<void> {
  const before = document.paragraphs[paragraph];
  const wasEmpty = before !== undefined && isEmptyParagraph(before);
  // The edit changes the paragraph in place. Only one with space can have any to give back.
  const isSpaced = before?.format.spaceBefore || before?.format.spaceAfter;
  const was = isSpaced
    ? { ...before, content: before.content.map((node) => ({ ...node })) }
    : undefined;
  await edit();
  const now = document.paragraphs[paragraph];
  if (!now || wasEmpty === isEmptyParagraph(now)) {
    return;
  }
  if (wasEmpty) {
    setTextApart(project, document, { first: paragraph, count: 1 }, true, opens);
  } else if (was) {
    takeSpaceBack(project, document, paragraph, was, opens);
  }
}

/**
 * Makes one edit in a document as it goes, so one that stops may leave part of the edit. Given
 * `opens`, it takes what is open where a paragraph starts from that, and reads none of the
 * paragraphs before the edit.
 */
export async function makeEdit(
  project: Styles,
  edit: DocumentEdit,
  document: DocumentText,
  plain?: PlainLook,
  opens?: OpenAt,
): Promise<void> {
  switch (edit.kind) {
    case 'replace':
      return await withNewText(project, document, edit.paragraph, opens, () =>
        replaceRangeIn(project, document, edit.paragraph, edit, edit.text, plain, opens),
      );
    case 'inlines':
      return await withNewText(project, document, edit.paragraph, opens, () =>
        replaceInlinesIn(
          project,
          document,
          edit.paragraph,
          edit.first,
          edit.count,
          edit.text,
          plain,
          opens,
        ),
      );
    case 'note':
      return await replaceNoteTextIn(
        project,
        document,
        edit.paragraph,
        edit.piece,
        edit.text,
        opens,
      );
    case 'insert':
      return await insertParagraphsIn(project, document, edit.at, edit.paragraphs, plain, opens);
    case 'remove': {
      const { first, count } = edit;
      const areEmpty = document.paragraphs.slice(first, first + count).every(isEmptyParagraph);
      removeParagraphs(document, first, count, opens);
      if (areEmpty) {
        setApartAgain(document, first, opens);
      }
      return;
    }
    case 'table':
      return await shapeTableIn(
        project,
        document,
        edit.first,
        edit.count,
        edit.rows,
        plain,
        edit,
        opens,
      );
    case 'character':
      return styleRange(project, document, edit.paragraph, edit, edit.style, plain, opens);
    case 'look':
      return changeLook(document, edit.paragraph, edit);
    case 'font':
      return resetLook(project, document, edit.paragraph, plain, opens);
    case 'keep':
      return setKeepWithNext(paragraphAt(document, edit.paragraph), edit.keep);
    case 'space':
      return setSpace(project, document, edit.paragraph, edit, opens);
    case 'paragraphs':
      return putStretch(document, edit.first, edit.count, edit.stretch, opens);
    case 'comment': {
      const others = document.comments.filter(({ id }) => id !== edit.id);
      document.comments = edit.comment ? [...others, edit.comment] : others;
      return;
    }
    default:
      return restyle(project, edit, document, plain, opens);
  }
}

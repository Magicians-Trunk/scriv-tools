/**
 * The check that the edits of an import give what its file says, and the refusals of an edit that
 * the CLI cannot make.
 */
import type { Inline, ReadParagraph } from '../edit/edit-pieces.ts';
import { readAgain } from '../document/document.ts';
import { editDocumentAsync } from '../edit/editable.ts';
import type { EditingModel, ItemEdit } from '../edit/editable.ts';
import { paragraphEdits } from '../edit/paragraph-edits.ts';
import type { StyleLevel, WrittenParagraph } from '../edit/paragraph-edits.ts';
import { EditError, readParagraphs } from '../edit/edit-pieces.ts';
import { asWritten } from '../edit/edit-pictures.ts';
import { bodyLook, withLooks } from '../edit/paragraph-look.ts';
import { linkAddress, linkTarget } from '../rtf/link-target.ts';
import { PlainLooks } from '../rtf/plain-look.ts';
import { spaceAsRead } from '../edit/paragraph-spacing.ts';
import { headingLevel } from './style-mapping.ts';
import type { StyleRoles } from './style-mapping.ts';
import { plainText } from '../compare/text-compare.ts';
import type { ItemsModel, Refusal } from './item-forms.ts';

/** A paragraph's words, or none. */
const words = (paragraph: WrittenParagraph | undefined) => plainText(paragraph?.text ?? []);

/** Where two lists of paragraphs first differ in their text, and what the first one says there. */
function misread(back: ReadParagraph[], asked: WrittenParagraph[]): string {
  const length = Math.max(back.length, asked.length);
  const at = Array.from({ length }, (_, index) => index).find(
    (index) => words(back[index]) !== words(asked[index]),
  );
  if (at === undefined) {
    return 'its words would be right, but not their styles.';
  }
  return `paragraph ${at + 1} would read "${words(back[at])}", not what the file says.`;
}

/** The HTML header level a project's style gives a paragraph that names none, as its sample has it. */
export const levelOf =
  ({ styles }: EditingModel['project']): StyleLevel =>
  (style) => {
    const named = styles.find(({ name }) => name === style);
    return named && headingLevel(named);
  };

/**
 * What `refused` gives of an error that says why the CLI cannot make an edit. Any other error goes
 * on.
 */
export function refusing<T>(error: unknown, refused: (reason: string) => T): T {
  if (!(error instanceof EditError)) {
    throw error;
  }
  return refused(error.message);
}

/** What `make` gives, or what `refused` gives of why the CLI cannot make an edit in it. */
export async function orRefuse<T>(
  make: () => T | Promise<T>,
  refused: (reason: string) => T,
): Promise<T> {
  try {
    return await make();
  } catch (error) {
    return refusing(error, refused);
  }
}

/**
 * A paragraph as its edits are to leave it: a look kept is as the text's edits leave it, and only
 * a look reset, `null`, must read back so.
 */
const lookAsked = ({ look, ...paragraph }: WrittenParagraph): WrittenParagraph =>
  look === null ? { ...paragraph, look } : paragraph;

/** A piece with its link as the project's file holds it, which says no more than its address. */
const linkRead = (piece: Inline): Inline =>
  piece.link ? { ...piece, link: linkTarget(linkAddress(piece.link)) } : piece;

/**
 * A paragraph as a read of it gives it back: its look as `lookAsked` has it, each link as the file
 * holds it, and a space that is its style's own as `null`, since a read shows only a space that is
 * not.
 */
const asRead = (project: EditingModel['project'], paragraph: WrittenParagraph) => ({
  ...lookAsked(paragraph),
  text: paragraph.text.map(linkRead),
  ...spaceAsRead(project, paragraph.style, paragraph),
});

/** Whether a paragraph has nothing in it. */
const isEmpty = (paragraph: WrittenParagraph | undefined): boolean => paragraph?.text.length === 0;

/**
 * The paragraphs asked for that a read of them shows. A line break that ends a text starts a
 * paragraph with nothing in it, which the read leaves out. The mark that ends a style can stand in
 * the empty paragraph that ends its run, such as before a table, as Scrivener writes it. The read
 * then gives that paragraph no style, and it compiles the same.
 */
function shownOf(back: readonly ReadParagraph[], asked: WrittenParagraph[]): WrittenParagraph[] {
  const shown =
    asked.length === back.length + 1 && isEmpty(asked.at(-1)) ? asked.slice(0, -1) : asked;
  return shown.map((paragraph, at) => {
    const { style, ...unstyled } = paragraph;
    const endsRun = isEmpty(paragraph) && style === shown[at - 1]?.style;
    return endsRun && style !== shown[at + 1]?.style && back[at]?.style === undefined
      ? unstyled
      : paragraph;
  });
}

/**
 * The items whose edits the CLI cannot make, or whose edits, once made and their files read again,
 * would not hold the paragraphs asked for. The CLI refuses each, so an import never quietly writes
 * other text than its file says. `looks` gives the look of plain text in each item before the edits.
 */
export async function unwritten(
  model: ItemsModel,
  edits: ItemEdit[],
  asked: { item: string; paragraphs: WrittenParagraph[] }[],
  roles: StyleRoles,
  looks: PlainLooks = new PlainLooks(model.project, model.documents.promises),
): Promise<Refusal[]> {
  const byItem = Map.groupBy(edits, ({ item }) => item);
  const styleLevel = levelOf(model.project);
  const { promises } = model.documents;
  const stopped: Refusal[] = [];
  for (const { item, paragraphs } of asked) {
    const held = byItem.get(item)?.map(({ edit }) => edit);
    if (!held) {
      continue;
    }
    const refused = await orRefuse(
      async (): Promise<Refusal[]> => {
        // The body is the item's as it was, as its form was read with it.
        const body = await bodyLook(looks, item);
        // The check edits a copy, since the caller makes the same edits in the document itself.
        const content = structuredClone(await promises.text(item));
        await editDocumentAsync(model.project, promises, item, content, held, looks);
        const written = readAgain(content);
        const read = readParagraphs(model.project, written, { placeholders: true });
        const back = withLooks(model.project, written, read, body);
        const every = await asWritten(
          model.project.files,
          written,
          paragraphs.map((paragraph) => asRead(model.project, paragraph)),
        );
        const wanted = shownOf(back, every);
        const unmade = paragraphEdits(item, back, wanted, roles, { styleLevel });
        if (unmade.length === 0) {
          return [];
        }
        const reason = `A write of it would not give what the file says: ${misread(back, wanted)}`;
        return [{ item, reason }];
      },
      (reason) => [{ item, reason }],
    );
    stopped.push(...refused);
  }
  return stopped;
}

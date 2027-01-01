/**
 * The bold and italic text of a file that a compile format writes no marks for. The compile of such
 * text is its words alone, so a second ingest finds no change where a person makes words bold.
 */
import { readParagraphs } from '../edit/edit-pieces.ts';
import type { EditingModel } from '../edit/editable.ts';
import { writesLook } from './block-words.ts';
import type { HeldReading } from './block-words.ts';
import { blocksByNode } from './classified-blocks.ts';
import { classifyFile } from './classify-folder.ts';
import { frontMatter } from './front-matter.ts';
import { wordPlaces } from './text-words.ts';

/** The looks of text that a format can write no marks for. */
const LOOKS = ['bold', 'italic'] as const;

type Look = (typeof LOOKS)[number];

/** The role of the style that each look means. */
const ROLES = { bold: 'strong', italic: 'emphasis' } as const satisfies Record<Look, string>;

/** Words of a file with a look that the project does not take. */
export interface LostLook {
  look: Look;
  words: string[];
}

/** The words of a Markdown text with each look. */
function lookedWords(
  { reading, writing }: HeldReading,
  file: string,
  text: string,
): Record<Look, string[]> {
  const classified = classifyFile(reading, file, text, { notesAnywhere: true });
  const place = { start: frontMatter(text).end, end: text.length };
  const atoms = blocksByNode(text, classified, place, writing)
    .blocks.flat()
    .flatMap((block) => block.atoms);
  const having = (look: Look) =>
    atoms.filter((atom) => atom[look]).flatMap(({ value }) => wordsOf(value));
  return { bold: having('bold'), italic: having('italic') };
}

const wordsOf = (text: string) => wordPlaces(text).map(({ word }) => word);

/** The words that remain when each of the others takes one like it away. */
function without(words: readonly string[], others: readonly string[]): string[] {
  const left = [...others];
  return words.filter((word) => {
    const at = left.indexOf(word);
    if (at !== -1) {
      left.splice(at, 1);
    }
    return at === -1;
  });
}

/** The words of items that have a look in the project. */
async function heldWords(
  { project, documents }: EditingModel,
  items: readonly { id: string }[],
  look: Look,
  style: string | undefined,
): Promise<string[]> {
  const texts = await Promise.all(items.map(({ id }) => documents.promises.text(id)));
  return texts
    .flatMap((document) => readParagraphs(project, document).flatMap(({ text }) => text))
    .filter((piece) => piece[look] || (style !== undefined && piece.style === style))
    .flatMap(({ text }) => wordsOf(text));
}

/**
 * The words of a file that are bold or italic, that the project does not hold so, and whose look the
 * compile format writes no marks for.
 *
 * @param model - The project.
 * @param held - What the comparison of the file reads.
 * @param file - The file's path from the folder, its text, and the text that the compile writes.
 * @param items - The items that compile to the file.
 */
export async function lostLooks(
  model: EditingModel,
  held: HeldReading,
  { name, text, compiled }: { name: string; text: string; compiled: string },
  items: readonly { id: string }[],
): Promise<LostLook[]> {
  const { roles } = held.reading;
  const unwritten = LOOKS.filter((look) => !writesLook(held.reading, roles[ROLES[look]]));
  if (text === compiled || unwritten.length === 0) {
    return [];
  }
  const [own, literal] = [lookedWords(held, name, text), lookedWords(held, name, compiled)];
  const lost: LostLook[] = [];
  for (const look of unwritten) {
    const added = without(own[look], literal[look]);
    const words =
      added.length === 0
        ? added
        : without(added, await heldWords(model, items, look, roles[ROLES[look]]));
    if (words.length > 0) {
      lost.push({ look, words });
    }
  }
  return lost;
}

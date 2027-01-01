/** A new picture or sized image, as the document written for it reads. */
import type { DocumentText } from '../document/document.ts';
import { pieceOf } from './edit-pieces.ts';
import { pictureFrom } from './picture-file.ts';
import type { Inline } from './edit-pieces.ts';
import { imageLink } from './picture-size.ts';
import type { MemoryFiles } from '../project/memory-files.ts';
import type { MarkupNode } from '../rtf/markup.ts';

/**
 * A picture or image asked for, as the one written for it reads, when that is the same file at
 * the same size. A picture named as it already reads is itself: it was never a file to write.
 */
async function writtenAs(
  files: MemoryFiles,
  asked: Inline,
  node: MarkupNode | undefined,
): Promise<Inline> {
  if (node?.kind === 'picture' && asked.note === 'picture') {
    const read = pieceOf(node, {});
    if (asked.text === read.text) {
      return asked;
    }
    const { rtf } = await pictureFrom(files, asked.text, asked.size, asked.data);
    return rtf === node.picture.rtf ? read : asked;
  }
  if (node?.kind === 'image' && asked.note === 'image' && asked.size) {
    return node.source === imageLink(asked.text, asked.size) ? pieceOf(node, {}) : asked;
  }
  return asked;
}

const isPicture = ({ kind }: MarkupNode) => kind === 'picture' || kind === 'image';

/**
 * Paragraphs asked for, each new picture and sized image as it reads in the document written
 * for them. A picture is its file and its size, never its name, so one that reads as another
 * file or size stays as asked, and differs from what the document reads as. It reads one picture's
 * file after another, as each takes the next picture that the document holds.
 */
export async function asWritten<Asked extends { text: Inline[] }>(
  files: MemoryFiles,
  document: DocumentText,
  asked: Asked[],
): Promise<Asked[]> {
  const written: Asked[] = [];
  for (const [at, paragraph] of asked.entries()) {
    const held = (document.paragraphs[at]?.content ?? []).filter(isPicture);
    const text: Inline[] = [];
    for (const piece of paragraph.text) {
      text.push(
        piece.note === 'picture' || piece.note === 'image'
          ? await writtenAs(files, piece, held.shift())
          : piece,
      );
    }
    written.push({ ...paragraph, text });
  }
  return written;
}

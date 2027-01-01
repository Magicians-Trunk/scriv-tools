import type { Inline } from '../src/edit/edit-pieces.ts';
import { same } from '../src/rtf/rich-text.ts';

/** Pieces of a paragraph, with those beside each other that look the same as one. */
export function joined(pieces: readonly Inline[]): Inline[] {
  const made: Inline[] = [];
  for (const piece of pieces) {
    const last = made.at(-1);
    if (last && same({ ...last, text: '' }, { ...piece, text: '' })) {
      last.text += piece.text;
    } else {
      made.push({ ...piece });
    }
  }
  return made;
}

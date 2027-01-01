/**
 * The spaces beside a link, code or text in other looks, where bold, italics or strikethrough goes on
 * across the edge. The compile closes such a mark at the edge and opens it again on the other side,
 * and Markdown reads no mark that has a space inside its end.
 */
import type { Atom } from './markdown-tree.ts';
import { LOOKS } from './look-styles.ts';
import { MARK_EDGE_SPACES } from './markdown-spaces.ts';

/** Whether an atom's marks close and open again between it and the one beside it. */
const isEdge = (atom: Atom, beside: Atom | undefined) =>
  beside !== undefined &&
  !beside.line &&
  (beside.link !== atom.link ||
    beside.code === true ||
    LOOKS.some((look) => beside[look] !== atom[look]));

/** The looks that an atom has and that go on in the one beside it, as the white space between them says. */
function gapAt(atom: Atom, beside: Atom | undefined): Pick<Atom, 'gap'> {
  const gap = LOOKS.filter((look) => atom[look] && beside?.[look]);
  return gap.length === 0 ? {} : { gap };
}

/** The atoms of a block, with each space beside such an edge out of its bold, italic and strike. */
export function withPlainLinkEdges(atoms: readonly Atom[]): Atom[] {
  return atoms.flatMap((atom, at) => {
    const { bold, italic, strike, ...plain } = atom;
    if (!(bold || italic || strike) || atom.code) {
      return [atom];
    }
    const { start, end } = MARK_EDGE_SPACES.exec(atom.value)!.groups!;
    const from = isEdge(atom, atoms[at - 1]) ? start!.length : 0;
    const to = atom.value.length - (isEdge(atom, atoms[at + 1]) ? end!.length : 0);
    return [
      { ...plain, ...gapAt(atom, atoms[at - 1]), value: atom.value.slice(0, from) },
      { ...atom, value: atom.value.slice(from, to) },
      { ...plain, ...gapAt(atom, atoms[at + 1]), value: atom.value.slice(to) },
    ].filter(({ value }) => value !== '');
  });
}

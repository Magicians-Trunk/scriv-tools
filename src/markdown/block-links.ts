/**
 * The links of a new Markdown file, read as blocks: each link that goes to a page of the project
 * comes in as a link to that page's item.
 */
import { linkAddress } from '../rtf/link-target.ts';
import type { LinkTarget } from '../rtf/link-target.ts';
import type { TextLink } from '../rtf/text-links.ts';
import type { Atom, Block, TextBlock } from './markdown-tree.ts';

/** A link of a new file that goes to an item of the project. */
export interface FileLink {
  /** The link's address, as the file has it. */
  link: string;
  /** The words of the link. */
  text: string;
  /** The binder ID of the item that it goes to. */
  item: string;
}

/** A link of a block: its address, its words, and the atoms that hold them. */
interface AtomRun {
  link: string;
  text: string;
  atoms: (Atom | TextLink)[];
}

/** The links in the text of an atom that is a footnote. */
const noteRuns = ({ value, links = [] }: Atom): AtomRun[] =>
  links.map((each) => ({
    link: linkAddress(each.link),
    text: value.slice(each.start, each.end),
    atoms: [each],
  }));

/** The links of some blocks, in order. */
export function blockLinks(blocks: readonly Block[]): AtomRun[] {
  const runs: AtomRun[] = [];
  for (const block of blocks) {
    let last: AtomRun | undefined;
    for (const atom of block.kind === 'text' ? block.atoms : []) {
      const { link, value } = atom;
      if (link !== undefined && link === last?.link) {
        last.text += value;
        last.atoms.push(atom);
      } else {
        last = link === undefined ? undefined : { link, text: value, atoms: [atom] };
        runs.push(...(last === undefined ? noteRuns(atom) : [last]));
      }
    }
  }
  return runs;
}

/** The blocks, with each link that `links` holds as a link to its item. */
export function withItemLinks(
  blocks: readonly TextBlock[],
  links: readonly FileLink[],
): TextBlock[] {
  const targets = new Map<Atom | TextLink, LinkTarget>(
    blockLinks(blocks).flatMap(({ link, text, atoms }) => {
      const found = links.find((each) => each.link === link && each.text === text);
      return found === undefined
        ? []
        : atoms.map((atom) => [atom, { kind: 'document', id: found.item }] as const);
    }),
  );
  const linked = (atom: Atom): Atom => {
    const target = targets.get(atom);
    if (target !== undefined) {
      return { ...atom, link: linkAddress(target) };
    }
    const own = atom.links?.map((each) => ({ ...each, link: targets.get(each) ?? each.link }));
    return own === undefined ? atom : { ...atom, links: own };
  };
  return blocks.map((block) => ({ ...block, atoms: block.atoms.map(linked) }));
}

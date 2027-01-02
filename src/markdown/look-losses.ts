/** What a project can't hold of text in more than one look, and of code beside other text. */
import type {
  Delete,
  Emphasis,
  Heading,
  Nodes,
  Paragraph,
  PhrasingContent,
  Strong,
  TableCell,
} from 'mdast';
import type { BlockPlace } from '../compile/compiled-changes.ts';
import type { MarkdownStyle } from '../document/markdown-style.ts';
import type { CharacterFormat } from '../rtf/rich-text.ts';
import type { StyledLook } from './look-styles.ts';
import { firstOf } from './raw-reasons.ts';
import type { RawReason } from './raw-reasons.ts';
import type { StyleRoles } from './style-mapping.ts';
import { insideOf, spanOf } from './typed-places.ts';
import type { StyledRun } from './typed-places.ts';

/** The nodes whose text takes one character style, so that none of them holds another. */
const STYLED: ReadonlySet<Nodes['type']> = new Set(['strong', 'emphasis', 'inlineCode']);

/** Whether two places are the same. */
const isSame = (one: BlockPlace, other: BlockPlace) =>
  one.start === other.start && one.end === other.end;

/**
 * What bold or italic text holds. Text in bold and italics at once is one node in the other, whose
 * marks one style can write. Then it is what both hold.
 */
function heldIn(node: Strong | Emphasis, runs: readonly StyledRun[]): readonly PhrasingContent[] {
  const inner = node.children[0]!;
  const isOneStyle =
    (inner.type === 'strong' || inner.type === 'emphasis') &&
    runs.some(({ place, own }) => isSame(place, spanOf(node)) && isSame(own, insideOf(inner)));
  return isOneStyle ? inner.children : node.children;
}

/** Whether bold or italic text holds text in another style, which takes the place of the first. */
export const holdsStyled = (nodes: readonly PhrasingContent[]): boolean =>
  nodes.some((node) => STYLED.has(node.type) || ('children' in node && holdsStyled(node.children)));

/** Whether a heading holds bold text, whose marks a heading's own bold style leaves out. */
export const holdsBold = (nodes: readonly PhrasingContent[]): boolean =>
  nodes.some((node) => node.type === 'strong' || ('children' in node && holdsBold(node.children)));

/** Whether a node holds code in a line. */
export const holdsCode = (node: Nodes): boolean =>
  node.type === 'inlineCode' || ('children' in node && node.children.some(holdsCode));

/** Whether a node holds an HTML tag. */
export const holdsTag = (node: Nodes): boolean =>
  node.type === 'html' || ('children' in node && node.children.some(holdsTag));

/** The nodes whose marks stand for a look of their text. */
const LOOK_NODES: ReadonlySet<Nodes['type']> = new Set(['strong', 'emphasis', 'delete']);

/** Whether a node, or a node in it, is bold, italic or struck text. */
const holdsLook = (node: Nodes): boolean =>
  LOOK_NODES.has(node.type) || ('children' in node && node.children.some(holdsLook));

/** Whether a node beside another leaves no white space between the two, at the edge that `space` finds. */
const isRightBeside = (beside: PhrasingContent | undefined, space: RegExp): boolean =>
  beside !== undefined && !(beside.type === 'text' && space.test(beside.value));

/**
 * Whether text in another look stands right beside more text, as in `**a *b*, c**`. The compile closes
 * the marks of one and opens those of the other there, and Markdown reads the two as one run of marks.
 */
const meetsLook = (children: readonly PhrasingContent[]): boolean =>
  children.some(
    (child, at) =>
      (holdsLook(child) &&
        (isRightBeside(children[at - 1], /\s$/) || isRightBeside(children[at + 1], /^\s/))) ||
      ('children' in child && meetsLook(child.children)),
  );

/** Whether a node holds one of its own look, whose marks the compile writes once. */
const holdsOwnLook = (node: Nodes, type: Nodes['type'] = node.type): boolean =>
  'children' in node &&
  node.children.some((child) => child.type === type || holdsOwnLook(child, type));

/** What the check of a text's looks reads. */
export interface LookReading {
  roles: Pick<StyleRoles, 'looks'>;
  runs: readonly StyledRun[];
  /** The look that the style of the block gives its text in the project. */
  given: Pick<CharacterFormat, 'bold' | 'italic'>;
  /** Whether the compile writes bold and italics that no style gives. */
  scripts: boolean;
  /** How the compile writes the marks of looks, where that is not as Scrivener does. */
  markdown?: MarkdownStyle | undefined;
}

/** Whether the marks of a look go around the whole of its text, with the code in it. */
const goesAround = (look: StyledLook, { roles, scripts, markdown }: LookReading): boolean =>
  markdown?.looksAroundCode === true &&
  ((scripts && look !== 'strike') || roles.looks?.[look] !== undefined);

/** What bold or italic text loses of its look, if anything: in code, or where its marks meet others. */
export function lookLoss(node: Strong | Emphasis, reading: LookReading): RawReason | undefined {
  const children = heldIn(node, reading.runs);
  const look = node.type === 'strong' ? 'bold' : 'italic';
  const isWhole = goesAround(look, reading);
  return firstOf(
    [!isWhole && holdsCode(node), 'codeLook'],
    [!isWhole && holdsTag(node), 'tagLook'],
    [reading.given[look] === true && holdsCode(node), 'codeStyle'],
    [!isWhole && meetsLook(children), 'looks'],
    [holdsOwnLook(node), 'looks'],
    [
      !reading.scripts && reading.roles.looks?.boldItalic === undefined && children.some(holdsLook),
      'looks',
    ],
  );
}

/** What struck text loses of its look, if anything. Its marks go around words, and code in a look. */
export function struckLoss(
  { children }: Delete,
  { markdown }: Pick<LookReading, 'markdown'>,
): RawReason | undefined {
  const isPlain = children.every(({ type }) => type === 'text' || type === 'inlineCode');
  return firstOf(
    [!isPlain, 'looks'],
    [!markdown?.looksAroundCode && children.some(holdsCode), 'codeLook'],
  );
}

/** Each piece of text, code or other markup in some nodes, with the address of its link, if any. */
const leavesOf = (
  nodes: readonly PhrasingContent[],
  link?: string,
): { node: PhrasingContent; link: string | undefined }[] =>
  nodes.flatMap((node) =>
    'children' in node
      ? leavesOf(node.children, node.type === 'link' ? node.url : link)
      : [{ node, link }],
  );

/** Whether two code spans stand right beside each other, which a project joins to one. */
export function joinsCode({ children }: Heading | Paragraph | TableCell): boolean {
  const leaves = leavesOf(children);
  return leaves.some(({ node, link }, at) => {
    const next = leaves[at + 1];
    return node.type === 'inlineCode' && next?.node.type === 'inlineCode' && next.link === link;
  });
}

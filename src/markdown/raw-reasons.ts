/** Why a block of Markdown comes in as raw markup, for the classification and its review. */
import type { Nodes } from 'mdast';

/** Why a block of Markdown comes in as raw markup. */
export type RawReason =
  | 'html'
  | 'rule'
  | 'definition'
  | 'hardBreak'
  | 'struck'
  | 'linkTitle'
  | 'linkAddress'
  | 'picture'
  | 'codeMark'
  | 'runsBeside'
  | 'codeBeside'
  | 'codeLook'
  | 'tagLook'
  | 'codeStyle'
  | 'looks'
  | 'escapes'
  | 'noText'
  | 'headingLook'
  | 'headingBold'
  | 'headingLines'
  | 'alert'
  | 'quoteBlock'
  | 'listStart'
  | 'listNumbers'
  | 'itemBlock'
  | 'itemQuote'
  | 'itemFirst'
  | 'itemFormat'
  | 'itemParagraph'
  | 'itemStyle'
  | 'listBeside'
  | 'codeWords'
  | 'codeFence'
  | 'codeEdge'
  | 'tableRows'
  | 'tableCells'
  | 'footnote'
  | 'lineMarkup'
  | 'alertMarks'
  | 'styleLines'
  | 'hashes'
  | 'startsAgain'
  | 'noForm';

/** What a project can't hold of a block that comes in as raw markup, in words. */
export const RAW_REASONS = {
  html: 'A project has no form for HTML or MDX.',
  rule: 'A project has no form for a thematic break.',
  definition: 'A project has no form for the definition of a link.',
  hardBreak: 'A project has no form for a hard line break.',
  struck: 'The compile format writes no marks for struck text.',
  linkTitle: 'A link in a project has no title.',
  linkAddress: 'A link in a project cannot hold this address.',
  picture: 'A project cannot hold this picture as its Markdown has it.',
  codeMark: 'The compile format cannot write a backtick in a code span.',
  runsBeside:
    'A project joins two texts in one character style that stand right beside each other.',
  codeBeside: 'A project joins two code spans that stand right beside each other.',
  codeLook:
    'The compile closes the marks of bold, italics and struck text before code, and this text has code inside them.',
  tagLook:
    'The compile closes the marks of bold and italics before an HTML tag, and this text has a tag inside them.',
  codeStyle:
    'The style of the block is bold or italic itself, so a project has no mark for the code in it that is.',
  looks:
    'The compile format has no style that writes the marks of bold, italics, struck text or a link together as they stand here.',
  escapes: 'The compile writes the backslashes or character references here in another way.',
  noText: 'The compile writes nothing for a heading, a quote, a link or code with no text.',
  headingLook: 'The style of the block is bold or italic, and the compile writes that as marks.',
  headingBold: 'The compile format has no style that writes the marks of bold words in a heading.',
  headingLines: 'The compile writes a heading on one line.',
  alert: 'No style of the compile format writes this alert as the file has it.',
  quoteBlock: 'A quote in a project holds paragraphs alone, and this one holds another block.',
  listStart: 'The compile numbers each list from 1, and this one starts at another number.',
  listNumbers:
    'The compile counts a numbered list inside a list on from the one before it, and this one starts again.',
  itemBlock: 'A project has no form for this block in a list item, such as a table or an alert.',
  itemQuote: 'The compile writes no quote mark between two paragraphs of a quote in a list item.',
  itemFirst: 'A list item in a project has its text first, and this one starts with another block.',
  itemFormat: 'No style of the compile format can write this block in a list item.',
  itemParagraph:
    'The compile writes a second paragraph or a block of a list item too little in for this item.',
  itemStyle: 'A style writes text in one paragraph of a list item alone.',
  listBeside:
    'The compile writes two lists of one kind as one list, and this one is beside another.',
  codeWords:
    'The compile writes the words after the language of this code block with other spaces or marks.',
  codeFence: 'The code has a line that ends the code block that the compile writes.',
  codeEdge: 'The compile leaves out an empty line at the start or the end of code.',
  tableRows: 'The compile writes the heading row of this table at another place.',
  tableCells: 'A row of this table has more cells than its heading.',
  footnote: 'A project cannot keep this footnote with the text that refers to it.',
  lineMarkup: 'The lines of this text mean something one by one, and a project joins them.',
  alertMarks: 'The compile leaves out a quote mark in this alert, which would then end there.',
  styleLines:
    'A character style goes over the end of a line, and the compile writes it on each line.',
  hashes: 'The compile would write the number signs of this heading twice.',
  startsAgain:
    'A style starts again right after text in it, and the compile writes the two as one.',
  noForm: 'A project has no form for this Markdown.',
} as const satisfies Record<RawReason, string>;

/** Why a node has no place in a project, by what it and the nodes in it are, if that says it. */
function ownReason(node: Nodes): RawReason | undefined {
  switch (node.type) {
    case 'html':
      return 'html';
    case 'thematicBreak':
      return 'rule';
    case 'footnoteDefinition':
    case 'footnoteReference':
      return 'footnote';
    case 'blockquote':
      return node.children.some(({ type }) => type !== 'paragraph') ? 'quoteBlock' : undefined;
    default:
      return undefined;
  }
}

/** The reason of the first node, from the top down, that has one. */
function reasonIn(node: Nodes, passes?: (reason: RawReason) => boolean): RawReason | undefined {
  const own = ownReason(node);
  if (own !== undefined && !passes?.(own)) {
    return own;
  }
  return 'children' in node
    ? node.children.reduce<RawReason | undefined>(
        (why, child) => why ?? reasonIn(child, passes),
        undefined,
      )
    : undefined;
}

/** Why a block has no place in a project. A tag in a sentence has one, so any other reason comes first. */
export const noPlaceReason = (node: Nodes): RawReason =>
  reasonIn(node, (reason) => reason === 'html') ?? reasonIn(node) ?? 'noForm';

/** The first reason whose test is true. */
export const firstOf = (
  ...tests: readonly (readonly [boolean, RawReason])[]
): RawReason | undefined => tests.find(([isLost]) => isLost)?.[1];

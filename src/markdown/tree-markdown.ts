/** A real Markdown tree (mdast) written as text. */
import type { Parents, Root, Text } from 'mdast';
import { gfmFootnoteToMarkdown } from 'mdast-util-gfm-footnote';
import { gfmStrikethroughToMarkdown } from 'mdast-util-gfm-strikethrough';
import { gfmTableToMarkdown } from 'mdast-util-gfm-table';
import { toMarkdown } from 'mdast-util-to-markdown';
import type { Info, Options, State } from 'mdast-util-to-markdown';
import { placeholderSafeText } from './markdown-placeholders.ts';
import { lineEndText } from './markdown-spaces.ts';
import { webPicturesText } from './web-pictures.ts';

const STRIKETHROUGH = gfmStrikethroughToMarkdown();

/**
 * Struck-through text as Markdown writes it, with a tilde escaped only next to another. Two tildes
 * strike text through, and one is a tilde, so `~5` stays as it is. Each rule only looks at the
 * tilde beside, so no tilde of a run goes without its backslash, also after the marks that open a
 * strike. Each look is there as a `before` and as an `after`, since the writer can leave out a
 * backslash that has only one of the two.
 */
const BESIDE_A_TILDE = [
  { before: '(?<=~)' },
  { after: '(?<=~~)' },
  { before: '(?=~~)' },
  { after: '(?=~)' },
];

const strikethrough: Options = {
  ...STRIKETHROUGH,
  unsafe: STRIKETHROUGH.unsafe!.flatMap((rule) =>
    BESIDE_A_TILDE.map((beside) => ({ ...rule, ...beside })),
  ),
};

/** The box that starts a task, as GitHub's Markdown has it, with a space after it. */
const TASK_BOX = /^\[[ xX]\](?=\s)/;

/** Where an item is among what the writer is in, from the end: the item, its paragraph, its text. */
const ITEM_PLACE = -3;

const ONLY_SPACES = /^[ \t]+$/;

const text = lineEndText(webPicturesText(placeholderSafeText));

/** A text handler that writes the box of a task as it stands: the first text of a list's item. */
function taskText(node: Text, parent: Parents | undefined, state: State, info: Info): string {
  const [box] = TASK_BOX.exec(node.value) ?? [];
  const isInItem = parent?.type === 'paragraph' && state.stack.at(ITEM_PLACE) === 'listItem';
  if (box === undefined || !isInItem || parent.children[0] !== node) {
    return text(node, parent, state, info);
  }
  const rest = { ...node, value: node.value.slice(box.length) };
  // A task with no words yet keeps the space after its box, as `lineEndText` keeps one after words.
  if (parent.children.length === 1 && ONLY_SPACES.test(rest.value)) {
    return node.value;
  }
  const beside = { ...parent, children: [rest, ...parent.children.slice(1)] };
  return box + text(rest, beside, state, { ...info, before: ']' });
}

/** A Markdown tree as text, as the code here writes every Markdown, with a mark for bulleted items. */
export function treeMarkdown(root: Root, listMark: Options['bullet'] = '*'): string {
  return toMarkdown(root, {
    bullet: listMark,
    fences: true,
    listItemIndent: 'one',
    handlers: { text: taskText },
    extensions: [
      gfmFootnoteToMarkdown(),
      strikethrough,
      gfmTableToMarkdown({ tablePipeAlign: false }),
    ],
  });
}

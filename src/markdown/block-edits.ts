/** The edits that give items the blocks of their Markdown. */
import type { CompileWriting } from './compile-writing.ts';
import type { StyleEnds } from './style-ends.ts';
import { markdownParagraphs } from './markdown-form.ts';
import type { GivesSpace } from './markdown-form.ts';
import type { LevelWritten, UnknownLevel } from './list-levels.ts';
import { emptiesHeld, withFileSpaces } from './item-spaces.ts';
import { pointsIn } from '../edit/paragraph-spacing.ts';
import type { Block } from './markdown-tree.ts';
import { textSizes } from '../edit/text-sizes.ts';
import type { TextSizes } from '../edit/text-sizes.ts';
import type { PlainLook, PlainLooks } from '../rtf/plain-look.ts';
import type { StyleRoles } from './style-mapping.ts';
import { shownOf } from './item-forms.ts';
import type { ImportEdits, ItemParagraphs, ItemsModel, ReadItem, Refusal } from './item-forms.ts';
import { orRefuse } from './import-check.ts';
import { alertsParted } from './parted-alerts.ts';
import { itemEdits } from './item-edits.ts';

/** The paragraphs that a form now holds for an item. */
type ItemWritten = Pick<ItemParagraphs, 'item' | 'paragraphs'>;

/** An item's Markdown, read as blocks. */
export interface ItemBlocks {
  item: string;
  blocks: Block[];
}

/** The blocks of a form that are paragraphs. */
const textBlocks = (blocks: readonly Block[]) =>
  blocks.flatMap((block) => (block.kind === 'text' ? [block] : []));

/**
 * What gives an item the empty lines of its file, as `withFileSpaces` does. It adds each place where
 * the compile writes more of them to `left`.
 */
async function fileSpaces(
  { documents }: ItemsModel,
  item: string,
  {
    writing,
    look,
    sizes,
    left,
  }: {
    writing: CompileWriting;
    look?: PlainLook | undefined;
    sizes: TextSizes;
    left: Refusal[];
  },
): Promise<GivesSpace> {
  const { paragraphs } = await documents.promises.text(item);
  const endsInBreak = paragraphs.at(-1)?.end.kind === 'paragraph';
  const reading = { writing, plain: pointsIn(look?.format), sizes, endsInBreak };
  return (each) => {
    const made = withFileSpaces(each, reading);
    left.push(...made.left.map((reason) => ({ item, reason })));
    return made.paragraphs;
  };
}

/** What the edits of some Markdown go by, beside its blocks and the styles' roles. */
interface BlockReading {
  /** The look that each item's plain text takes. */
  looks?: PlainLooks | undefined;
  /** How the compile writes text. An item that the project had takes the empty lines of its file. */
  writing?: CompileWriting | undefined;
  /** The spaces at the end of each line stay as the project has them. */
  keepsLineEnds?: boolean;
  /** Which styles of the format end their text, where no compile read the Markdown. */
  ends?: StyleEnds | undefined;
  /** The level that the compile writes each point of a list at, where the Markdown is from a file. */
  levelWritten?: LevelWritten;
}

/**
 * The edits each item's Markdown comes to, as `itemEdits` gives them. With `writing`, `left` has
 * each place where the compile writes more empty lines than the file has, in words, by its item. With
 * `levelWritten`, `unknownLevels` has each point whose level the file can't show, by its item.
 */
export async function blockEdits(
  model: ItemsModel,
  items: ReadItem[],
  groups: ItemBlocks[],
  roles: StyleRoles,
  { looks, writing, keepsLineEnds, levelWritten, ends }: BlockReading = {},
): Promise<ImportEdits & { left: Refusal[]; unknownLevels: (UnknownLevel & { item: string })[] }> {
  const byId = new Map(items.map((each) => [each.item, each]));
  const refused: Refusal[] = [];
  const left: Refusal[] = [];
  const unknownLevels: (UnknownLevel & { item: string })[] = [];
  const changed: ItemWritten[] = [];
  for (const { item, blocks } of groups) {
    const read = byId.get(item);
    const look = await looks?.of(item);
    const sizes = textSizes(model.project.styles, look?.character.size);
    const before = read ? shownOf(read, roles) : [];
    const isHeld = before.length > 0;
    const spaced =
      writing && isHeld ? await fileSpaces(model, item, { writing, look, sizes, left }) : undefined;
    if (!isHeld) {
      const said = textBlocks(blocks).flatMap(({ inFile }) => inFile?.gaps?.said ?? []);
      left.push(...said.map((reason) => ({ item, reason })));
    }
    const now = isHeld ? emptiesHeld(textBlocks(blocks)) : blocks;
    const written = await orRefuse<ItemWritten[]>(
      () => [
        {
          item,
          paragraphs: markdownParagraphs(now, before, roles, undefined, undefined, {
            spaced:
              read && keepsLineEnds ? (each) => alertsParted(each, before, read, roles) : spaced,
            sizes,
            keepsLineEnds,
            ends,
            levels: levelWritten && {
              written: levelWritten,
              onUnknown: (each) => unknownLevels.push({ item, ...each }),
            },
          }),
        },
      ],
      (reason) => {
        refused.push({ item, reason });
        return [];
      },
    );
    changed.push(...written);
  }
  const made = await itemEdits(model, items, changed, roles, looks);
  return { ...made, refused: [...refused, ...made.refused], left, unknownLevels };
}

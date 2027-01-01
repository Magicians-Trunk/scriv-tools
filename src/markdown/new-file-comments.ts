/**
 * The comments that go into the items of new files with their words. A trial of the ingest gives those
 * items their text, so the uncompile sees where the words of a comment went.
 */
import * as path from 'pathe';
import type { BinderItem } from '../binder/binder-item.ts';
import type { ItemEdit } from '../edit/editable.ts';
import type { NewFile } from '../compile/change-set.ts';
import type { PlacedComment } from '../compile/comment-changes.ts';
import { withLinkedEdits } from '../compile/comment-lines.ts';
import type { UncompileInput } from '../compile/uncompile-input.ts';
import { checkingModel } from './checking-model.ts';
import type { ClassifiedSource } from './classified-source.ts';
import { writingOf } from './compile-writing.ts';
import type { Intake, SharedIntake } from './intake-files.ts';
import { blockEdits } from './item-imports.ts';
import type { ItemBlocks } from './item-imports.ts';
import { writtenRoles } from './written-roles.ts';
import type { StyleRoles } from './style-mapping.ts';

/** Gives the edits that the items of new files take, by a trial that changes nothing. */
export type NewTexts = NonNullable<UncompileInput['newTexts']>;

/** The comments that go into each new file, by its path from the folder. */
export type NewComments = ReadonlyMap<string, readonly PlacedComment[]>;

/** What an item that the intake makes reads as: no paragraphs. */
export const unread = (item: BinderItem) => ({
  item: item.id,
  title: item.title ?? '',
  read: [],
  first: 0,
  count: 0,
});

/** What the trial of the new items of an intake goes by. */
interface TriedItems extends Pick<SharedIntake, 'looks'> {
  intake: Intake;
  /** The blocks of each item. */
  groups: readonly ItemBlocks[];
  /** The new items of a file, by its path from the folder. */
  madeIn: (name: string) => ReadonlySet<string>;
  classified: ClassifiedSource;
  roles: StyleRoles;
}

/** The edits that give the new items of some files their text, by a trial that changes nothing. */
export async function triedTexts(
  files: readonly NewFile[],
  { intake: { model, root, made }, groups, madeIn, classified, roles, looks }: TriedItems,
): Promise<ItemEdit[]> {
  const items = new Set(files.flatMap(({ file }) => [...madeIn(path.relative(root, file))]));
  const own = groups.filter(({ item }) => items.has(item));
  const forms = made.filter(({ item }) => items.has(item.id)).map(({ item }) => unread(item));
  const { edits } = await blockEdits(
    checkingModel(model, own, {
      rawStyle: classified.classification.rawStyle,
      model: classified.model,
    }),
    forms,
    own,
    writtenRoles(classified.model, roles),
    { looks, writing: await writingOf(classified.model) },
  );
  return edits;
}

/**
 * The edits of an intake with the comments that go into the items of each new file. `madeIn` gives the
 * new items of a file.
 */
export function withNewComments(
  edits: readonly ItemEdit[],
  comments: NewComments = new Map(),
  madeIn: (name: string) => ReadonlySet<string>,
): ItemEdit[] {
  let all = [...edits];
  for (const [name, placed] of comments) {
    const items = madeIn(name);
    all = [
      ...all.filter(({ item }) => !items.has(item)),
      ...withLinkedEdits(
        all.filter(({ item }) => items.has(item)),
        placed,
      ),
    ];
  }
  return all;
}

/**
 * The trial of the styles that fit a text. A style that a text can be in by the way it starts can
 * still compile to other text than the file holds, so each is tried first, in a compile of its own
 * item alone. A compile of one item takes a small part of the time of the project's.
 */
import type { BinderItem } from '../binder/binder-item.ts';
import { SeveralStylesError } from '../markdown/style-fits.ts';
import type { OpenText } from '../markdown/style-fits.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { flatten } from '../project/project.ts';
import { compiledChanges } from './compiled-changes.ts';
import type { CompiledChange } from './compiled-changes.ts';
import { withoutItems } from './document-places.ts';
import { blockOf } from './block-says.ts';
import { recompiled, reproduced } from './recompile.ts';
import type { Committed, ReadFile } from './recompile.ts';

/** Text of a compiled file that is read back, where several styles can fit it. */
export interface StyledText<T> {
  /** Reads the text, by the styles that the settings of `committed` hold. */
  make: (committed: Committed) => Promise<T>;
  /** The project as committed, with the text in it. */
  modelOf: (made: T) => ScrivenerModel;
  /** The binder IDs of the items that the text is of. */
  itemsOf: (made: T) => ReadonlySet<string>;
  /** The changes that the text makes. */
  own: readonly CompiledChange[];
}

/** Text that was read back, and the compile whose settings hold the style of each part of it. */
export interface StyledBack<T> {
  made: T;
  committed: Committed;
}

/** A model whose compile holds only the items of `ids`. */
function onlyItems(model: ScrivenerModel, ids: ReadonlySet<string>): ScrivenerModel {
  const others = flatten(model.project.binder).filter(({ id }: BinderItem) => !ids.has(id));
  return withoutItems(model, new Set(others.map(({ id }) => id)));
}

/** The settings of the compile with a style for each of some texts. */
const pickedIn = (
  committed: Committed,
  texts: readonly OpenText[],
  styles: readonly string[],
): Committed => ({
  ...committed,
  fits: {
    ...committed.fits,
    picked: [
      ...committed.fits.picked,
      ...texts.map((text, at) => ({ ...text, file: '', style: styles[at]! })),
    ],
  },
});

/** Whether the items of a text, compiled alone, take the text's changes as the file holds them. */
async function makesAlone<T>(
  committed: Committed,
  file: ReadFile,
  markdown: string,
  { modelOf, itemsOf, own }: StyledText<T>,
  made: T,
): Promise<boolean> {
  const { styles } = committed;
  const ids = itemsOf(made);
  const was = await recompiled(committed, onlyItems(committed.model, ids), file.name);
  const now = await recompiled(committed, onlyItems(modelOf(made), ids), file.name);
  const text = file.notes.again(now);
  const says = (source: string, changes: readonly CompiledChange[]) =>
    JSON.stringify(
      changes.map((change) => blockOf(source, change, styles, file.links) ?? '').toSorted(),
    );
  return says(text, compiledChanges(was, text, {}, styles)) === says(markdown, own);
}

/**
 * A text read back, with a style for each part of it that several styles fit. It tries each style of
 * each part, and takes the only one that is left.
 *
 * @param committed - The compile at the last commit, whose settings hold what the person picked.
 * @param file - The compiled file, as the compile at the last commit wrote it.
 * @param markdown - The file's Markdown now.
 * @param text - The text.
 * @returns The text. Where no style of a part compiles to the file, the text has the first of them,
 *   so that the check of the whole says why.
 * @throws {@link SeveralStylesError} Which names each part that more than one style is left of, with
 *   those styles.
 */
export async function styledText<T>(
  committed: Committed,
  file: ReadFile,
  markdown: string,
  text: StyledText<T>,
): Promise<StyledBack<T>> {
  let texts: readonly OpenText[];
  try {
    return { made: await text.make(committed), committed };
  } catch (error) {
    if (!(error instanceof SeveralStylesError)) {
      throw error;
    }
    ({ texts } = error);
  }
  const held = new Set(committed.model.project.styles.map(({ name }) => name));
  const all = texts.map(({ styles }) => {
    const own = styles.filter((style) => held.has(style));
    return own.length === 0 ? styles : own;
  });
  const kept = texts.map((): string[] => []);
  const usual = () => all.map((styles, at) => kept[at]![0] ?? styles[0]!);
  // An item alone can compile with other numbers than in its file. Then the whole project counts.
  let isWhole = false;
  const isBorneOut = async (styles: readonly string[], checksWhole: boolean): Promise<boolean> => {
    const by = pickedIn(committed, texts, styles);
    const made = await text.make(by);
    if (!isWhole && (await makesAlone(committed, file, markdown, text, made))) {
      return true;
    }
    if (!isWhole && !checksWhole) {
      return false;
    }
    const { found } = await reproduced(committed, file, markdown, text.modelOf(made), text.own);
    isWhole ||= text.own.every((change) => found.has(change));
    return text.own.every((change) => found.has(change));
  };
  for (let nth = 0; nth < Math.max(...all.map(({ length }) => length)); nth += 1) {
    const tried = all.flatMap((styles, at) => (nth < styles.length ? [at] : []));
    const together = usual().map((style, at) => all[at]![nth] ?? style);
    if (await isBorneOut(together, nth === 0)) {
      for (const at of tried) {
        kept[at]!.push(all[at]![nth]!);
      }
      continue;
    }
    for (const at of tried.length > 1 ? tried : []) {
      const alone = usual().with(at, all[at]![nth]!);
      if (await isBorneOut(alone, false)) {
        kept[at]!.push(all[at]![nth]!);
      }
    }
  }
  const open = texts.flatMap((each, at) =>
    kept[at]!.length > 1 ? [{ ...each, styles: kept[at]! }] : [],
  );
  if (open.length > 0 && kept.every(({ length }) => length > 0)) {
    throw new SeveralStylesError(open);
  }
  const by = pickedIn(committed, texts, usual());
  return { made: await text.make(by), committed: by };
}

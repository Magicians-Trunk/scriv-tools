/**
 * The new documents that follow each item in a compiled file, as one group: their texts, the
 * blocks that move into them out of that item, and the check that the project with them compiles
 * to the file.
 */
import type { DocumentText } from '../document/document.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { SeveralStylesError } from '../markdown/style-fits.ts';
import type { OpenText } from '../markdown/style-fits.ts';
import { indexBinder } from '../project/project.ts';
import { styledText } from './tried-styles.ts';
import type { BlockPlace, CompiledChange } from './compiled-changes.ts';
import { besideOf, withDocuments } from './document-places.ts';
import { isNote } from './footnotes-back.ts';
import { separatorLoss, textKept } from './lossy-layout.ts';
import { BLANK_LINE } from './section-layout.ts';
import { saysSeparator } from './compiled-joins.ts';
import { changedBack, textBack } from './item-back.ts';
import { documentName } from './heading-rules.ts';
import type { Segment } from './new-documents.ts';
import type { Pending } from './pending-headings.ts';
import type { NoMapBack } from './no-map-back.ts';
import { orNoMapBack, textReasons } from './no-map-back.ts';
import { changeKey, layoutOf, reproduced } from './recompile.ts';
import type { Committed, ReadFile, Reproduced } from './recompile.ts';

/**
 * The new documents that follow one item, with their texts and the blocks that move out of that
 * item into them, or why none of them can map back.
 */
export type GroupTexts = Ready | { noMapBack: NoMapBack[] };

/** The new documents that follow one item, with their texts and the blocks that move into them. */
export interface Ready {
  segments: Segment[];
  /** The texts of the new documents, and of the item they follow where its text moved. */
  texts: Map<string, DocumentText>;
  moved: CompiledChange[];
}

/** The blocks of the compiled text that a new heading takes out of the item it is in. */
function movedBlocks(blocks: BlockPlace[], { followed, start, end }: Pending): CompiledChange[] {
  return blocks
    .filter((block) => block.start >= start && block.end <= end)
    .map((was) => ({ part: { kind: 'text', item: followed }, was }));
}

/**
 * A new document's text: what follows its heading, run back as one block that came. With no
 * block that stays or comes, it is the new item's empty text.
 */
async function documentText(
  committed: Committed,
  file: ReadFile,
  markdown: string,
  blank: ScrivenerModel,
  segment: Segment,
  blocks: BlockPlace[],
): Promise<DocumentText> {
  const { marked } = file;
  // The separator that the format writes after the document is no text of it.
  const last = segment.texts.findLast((change) => !isNote(change) && change.now !== undefined);
  const texts = segment.texts.filter(
    (change) =>
      !isNote(change) &&
      !(
        change === last &&
        change.was === undefined &&
        saysSeparator(marked, markdown.slice(change.now!.start, change.now!.end), committed.styles)
      ),
  );
  const gone = new Set(texts.flatMap(({ was, now }) => (now ? [] : [was!.start])));
  const kept = movedBlocks(blocks, segment).filter(({ was }) => !gone.has(was!.start));
  if (kept.length === 0 && texts.every(({ now }) => now === undefined)) {
    return await blank.documents.promises.text(segment.item.id);
  }
  const text = changedBack(marked, markdown, segment, texts);
  const came: CompiledChange = {
    part: { kind: 'text', item: segment.item.id },
    now: { start: 0, end: text.length },
    at: segment.start,
  };
  // The definitions of the footnotes that came with the text go after it, as a file holds them.
  let whole = text;
  const notes = segment.texts.filter(isNote).map((note) => {
    const start = whole.length + BLANK_LINE.length;
    whole += `${BLANK_LINE}${markdown.slice(note.now!.start, note.now!.end)}`;
    return { ...note, now: { start, end: whole.length } };
  });
  const fits = { ...committed.fits, owner: documentName(segment.key) };
  const { document } = await textBack(
    { ...committed, fits, model: blank },
    segment.item,
    marked,
    whole,
    [came, ...notes],
    file,
  );
  return document;
}

/**
 * The text of each new document that follows one item, by its item. It reads them all before it
 * stops on a text that several styles fit, so that it names each such text.
 */
async function textsOf(
  committed: Committed,
  file: ReadFile,
  markdown: string,
  blank: ScrivenerModel,
  segments: readonly Segment[],
  blocks: BlockPlace[],
): Promise<Map<string, DocumentText>> {
  const texts = new Map<string, DocumentText>();
  const open: OpenText[] = [];
  // One text after another, since each changes the styles of the committed project and puts them
  // back.
  for (const each of segments) {
    try {
      texts.set(each.item.id, await documentText(committed, file, markdown, blank, each, blocks));
    } catch (error) {
      if (!(error instanceof SeveralStylesError)) {
        throw error;
      }
      open.push(...error.texts);
    }
  }
  if (open.length > 0) {
    throw new SeveralStylesError(open);
  }
  return texts;
}

/**
 * The texts of the new documents that follow one item, or why they cannot map back. The text runs
 * back through the text steps as an item's does, and the item a heading is inside loses the text
 * that moves.
 */
export async function groupTexts(
  last: Committed,
  file: ReadFile,
  markdown: string,
  blank: ScrivenerModel,
  segments: Segment[],
  blocks: BlockPlace[],
): Promise<GroupTexts> {
  const { followed } = segments[0]!;
  const moved = segments.flatMap((each) => movedBlocks(blocks, each));
  return await orNoMapBack(
    async (): Promise<GroupTexts> => {
      const { made: texts, committed } = await styledText(last, file, markdown, {
        make: (by) => textsOf(by, file, markdown, blank, segments, blocks),
        modelOf: (made) => withDocuments(last.model, segments, made),
        itemsOf: (made) => new Set(made.keys()),
        own: segments.flatMap(({ heading, texts: after }) => [heading, ...after]),
      });
      for (const { item, texts: after } of segments) {
        const layout = layoutOf(blank, item);
        const brought = separatorLoss(layout, file.marked, markdown, after);
        const theirs = texts.get(item.id)!;
        const text =
          brought.length > 0 ? brought : await textKept(blank.project, layout, { theirs });
        if (Array.isArray(text)) {
          return { noMapBack: text };
        }
        texts.set(item.id, text);
      }
      if (moved.length > 0) {
        const item = indexBinder(committed.model.project.binder).byId.get(followed)!;
        texts.set(
          followed,
          (await textBack(committed, item, file.marked, markdown, moved, file)).document,
        );
      }
      return { segments, texts, moved };
    },
    (noMapBack): GroupTexts => ({ noMapBack }),
  );
}

/** The new documents of the groups, with their texts, and the model that holds them all. */
export function checkModel(base: ScrivenerModel, groups: readonly Ready[]) {
  const segments = groups.flatMap((each) => each.segments);
  const texts = new Map(groups.flatMap((each) => [...each.texts]));
  return { segments, texts, model: withDocuments(base, segments, texts) };
}

/** A group of new documents that can't map back, and why. */
export interface Refused {
  group: Ready;
  noMapBack: NoMapBack[];
}

/** The changes that the new documents of the groups make or bring back. */
const ownOf = (groups: readonly Ready[]) =>
  groups.flatMap(({ segments }) => segments.flatMap(({ heading, texts }) => [heading, ...texts]));

/** A group that the check refused, and what the model that refused it compiles. */
interface Tried {
  group: Ready;
  made: Reproduced;
}

/**
 * Why each group that the check refused can't map back, from the model that refused it. A group
 * whose own changes compile as the file holds them, where each other change it makes is a block
 * of the file that a group whose own changes don't compile writes too, such as a table of
 * contents, refuses for that block, which neither can write alone. Otherwise it compiles otherwise,
 * and names the first such block it shares too.
 */
function refusals(
  committed: Committed,
  { marked }: ReadFile,
  markdown: string,
  tried: readonly Tried[],
): Refused[] {
  const fits = ({ group, made }: Tried) => ownOf([group]).every((change) => made.found.has(change));
  const lost = tried.filter((each) => !fits(each));
  const writers = (change: CompiledChange) =>
    lost.find(({ made }) =>
      [...made.found, ...made.other].some((other) => changeKey(other) === changeKey(change)),
    );
  return tried.map((each): Refused => {
    const shared = fits(each) ? each.made.other.filter((change) => writers(change)) : [];
    const onlyShared = shared.length > 0 && shared.length === each.made.other.length;
    const own = onlyShared ? [] : textReasons(committed, marked, markdown, ownOf([each.group]));
    const first = shared[0];
    const block: NoMapBack[] =
      first === undefined
        ? []
        : [
            {
              reason: 'shared-block',
              was: first.was,
              at: first.at,
              refused: writers(first)!.group.segments[0]!.followed,
            },
          ];
    return { group: each.group, noMapBack: [...own, ...block] };
  });
}

/**
 * The groups that map back, and the changes that they explain. All of them, where the project with
 * them all compiles to the file. Else each in reading order, kept where the project with it and
 * those kept before it compiles to the file, so that a group that compiles otherwise refuses only
 * its own changes, and those of a group that writes a block with it.
 */
export async function checkedGroups(
  committed: Committed,
  file: ReadFile,
  markdown: string,
  base: ScrivenerModel,
  changes: CompiledChange[],
  ready: readonly Ready[],
): Promise<{ kept: Ready[]; explains: Set<CompiledChange> | undefined; refused: Refused[] }> {
  const madeBy = (groups: readonly Ready[]) =>
    reproduced(committed, file, markdown, checkModel(base, groups).model, changes);
  const explains = (made: Reproduced, groups: readonly Ready[]) =>
    made.other.length === 0 && ownOf(groups).every((change) => made.found.has(change));
  const all = await madeBy(ready);
  if (explains(all, ready)) {
    return { kept: [...ready], explains: all.found, refused: [] };
  }
  if (ready.length === 1) {
    const refused = refusals(committed, file, markdown, [{ group: ready[0]!, made: all }]);
    return { kept: [], explains: undefined, refused };
  }
  const kept: Ready[] = [];
  const tried: Tried[] = [];
  let found: Set<CompiledChange> | undefined;
  for (const group of ready) {
    const made = await madeBy([...kept, group]);
    if (explains(made, [...kept, group])) {
      kept.push(group);
      found = made.found;
    } else {
      tried.push({ group, made });
    }
  }
  return { kept, explains: found, refused: refusals(committed, file, markdown, tried) };
}

/** Whether each binder ID of `small` is in `large` too. */
const inside = (small: Set<string>, large: Set<string>) => [...small].every((id) => large.has(id));

/** The binder IDs of the new document at `at` and of those placed beside or in it, in turn. */
function leftOut(segments: readonly Segment[], at: number): Set<string> {
  const out = new Set([segments[at]!.item.id]);
  for (const { item, place } of segments) {
    if (out.has(besideOf(place))) {
      out.add(item.id);
    }
  }
  return out;
}

/**
 * The one new document that makes each change, by its place in `segments`. Leaving out a maker,
 * with the new documents placed beside or in it, the compile no longer writes the change as the
 * file holds it. Of the makers, the change goes to the one whose leaving out lies inside every
 * other's, as a document placed beside or in another does: only it writes the change. None where
 * no one maker is such, so that more than one new document writes it.
 */
export async function makersOf(
  committed: Committed,
  file: ReadFile,
  markdown: string,
  base: ScrivenerModel,
  { segments, texts }: { segments: readonly Segment[]; texts: ReadonlyMap<string, DocumentText> },
  changes: readonly CompiledChange[],
): Promise<(change: CompiledChange) => number | undefined> {
  const outs = segments.map((_, at) => leftOut(segments, at));
  const kept: Set<CompiledChange>[] = [];
  for (const out of outs) {
    const model = withDocuments(
      base,
      segments.filter(({ item }) => !out.has(item.id)),
      texts,
    );
    kept.push((await reproduced(committed, file, markdown, model, changes)).found);
  }
  return (change) => {
    const makers = kept.flatMap((found, at) => (found.has(change) ? [] : [at]));
    return makers.find((at) => makers.every((other) => inside(outs[at]!, outs[other]!)));
  };
}

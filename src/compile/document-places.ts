/**
 * Where a new heading in a compiled file can be a new document, as the compile decides it. Each
 * place in the binder that the heading's place in the file allows gets a new item, whose section
 * type, layout and TargetFile are what an item there takes. A place counts where the compile
 * writes the item's title as the file's heading: the layout's prefix and suffix, its placeholders
 * and hashes, with the title between them.
 */
import * as path from 'pathe';
import { emptyMetadata, newBinderItem } from '../binder/binder-item.ts';
import type { BinderItem } from '../binder/binder-item.ts';
import { setItemMetadata } from '../binder/item-metadata.ts';
import type { DocumentText } from '../document/document.ts';
import { documentsWith } from './changed-model.ts';
import { metadataEnd } from './metadata-place.ts';
import { compiledBlocks } from './styles-back.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { flatten, indexBinder } from '../project/project.ts';
import type { Project } from '../project/project.ts';
import type { Collection } from '../project/scrivx.ts';
import { sectionTypes } from '../project/section-types.ts';
import { ofKind } from '../rtf/bound-marks.ts';
import { blockPlace } from './compiled-changes.ts';
import { inScope } from './compile-contents.ts';
import { compileScopeSchema } from './compile-settings.ts';
import { layoutOf, recompiled } from './recompile.ts';
import type { Committed } from './recompile.ts';
import { hasLetters } from './replacements.ts';
import { pickedPlace, ruledTitle, titleChoices } from './heading-rules.ts';
import type { HeadingChoice, HeadingRules } from './heading-rules.ts';
import { inCase } from './section-layout.ts';
import type { LetterCase } from './section-layout.ts';
import { foundText } from './text-steps-back.ts';
import { stepReasons } from './step-reasons.ts';
import type { NoMapBack } from './no-map-back.ts';
import { candidatesOf, PROBE_TITLE } from './place-candidates.ts';
import type { Candidate } from './place-candidates.ts';

/** Where a new document goes in the binder. */
export type DocumentPlace =
  | {
      /** The binder ID of the item it follows, as the next item at that item's level. */
      after: string;
    }
  | {
      /**
       * The binder ID of the item it goes in: before that item's own subdocuments, after the new
       * documents that go in it before this one.
       */
      under: string;
    };

/** A new item at its place, and the list collections it joins. */
export interface Placed {
  place: DocumentPlace;
  item: BinderItem;
  /** The IDs of the list collections it joins, each after the item beside or above it. */
  collections: string[];
  /** The subdocuments of the item beside it that move into it, in their order, where any do. */
  moves?: string[] | undefined;
}

/** The ID of the item a new item goes beside or in. */
export const besideOf = (place: DocumentPlace) => ('after' in place ? place.after : place.under);

/** The collections with each new item after the item beside or above it, in order. */
function joined(collections: Collection[], placed: readonly Placed[]): Collection[] {
  return collections.map((collection) => {
    const binderIds = [...(collection.binderIds ?? [])];
    const made = new Set<string>();
    for (const { place, item, collections: ids } of placed) {
      if (ids.includes(collection.id)) {
        let at = binderIds.indexOf(besideOf(place)) + 1;
        while (made.has(binderIds[at]!)) {
          at += 1;
        }
        binderIds.splice(at, 0, item.id);
        made.add(item.id);
      }
    }
    return made.size === 0 ? collection : { ...collection, binderIds };
  });
}

/** A place where the compile writes the heading, with the title that the heading's words give. */
export interface Fitting extends Candidate {
  title: string;
  /** The case that the layout writes titles in, where the title has letters to lose it. */
  letters: LetterCase;
}

/** What a new heading comes to: a new document at its place, or why none can map back. */
export type HeadingResult =
  | Fitting
  | {
      noMapBack: NoMapBack[];
      /** What the person can say to bring it back, if anything. */
      choice?: HeadingChoice;
      /** Its title as the file has it, where only the title's case is lost. */
      written?: Pick<Fitting, 'title' | 'letters'>;
    };

/** The binder with an item at its place, each item on the way copied. */
function insertedIn(
  binder: BinderItem[],
  { place, item }: Pick<Placed, 'place' | 'item'>,
  made: ReadonlySet<string>,
): BinderItem[] {
  return binder.flatMap((each) => {
    let { children } = each;
    if ('under' in place && place.under === each.id) {
      const lead = children.findIndex(({ id }) => !made.has(id));
      const at = lead === -1 ? children.length : lead;
      children = [...children.slice(0, at), item, ...children.slice(at)];
    } else {
      const below = insertedIn(children, { place, item }, made);
      children = below.every((child, at) => child === children[at]) ? children : below;
    }
    const kept = children === each.children ? each : { ...each, children };
    return 'after' in place && place.after === each.id ? [kept, item] : [kept];
  });
}

/** The binder with an item at its place. A place beside an item the binder doesn't hold throws. */
function inserted(binder: BinderItem[], placed: Placed, made: ReadonlySet<string>): BinderItem[] {
  const found = insertedIn(binder, placed, made);
  if (!flatten(found).some(({ id }) => id === placed.item.id)) {
    throw new Error(
      `The binder holds no item ${besideOf(placed.place)} to place a new document by.`,
    );
  }
  return found;
}

/**
 * The model with the items of `ids` left out of the compile, as Include in Compile leaves an item
 * out. Their subdocuments still compile, at their own level. The scope becomes the included items,
 * and each other item is included where the compile's scope took it.
 */
export function withoutItems(model: ScrivenerModel, ids: ReadonlySet<string>): ScrivenerModel {
  if (ids.size === 0) {
    return model;
  }
  const { scope } = model.settings;
  const changed = (items: BinderItem[]): BinderItem[] =>
    items.map((item) => {
      const includeInCompile = inScope(item, scope) && !ids.has(item.id);
      const metadata = { ...emptyMetadata(), ...item.metadata, includeInCompile };
      return { ...item, metadata, children: changed(item.children) };
    });
  const settings = { ...model.settings, scope: compileScopeSchema.enum.Included };
  return {
    ...model,
    settings,
    project: { ...model.project, binder: changed(model.project.binder) },
  };
}

/**
 * The binder without the subdocuments that a new item takes from the item beside it, and the new item
 * with them in it. A subdocument that is there no more stays where it is.
 */
function takingIn(binder: BinderItem[], placed: Placed): { binder: BinderItem[]; placed: Placed } {
  const ids = new Set(placed.moves);
  if (ids.size === 0) {
    return { binder, placed };
  }
  const beside = besideOf(placed.place);
  const taken: BinderItem[] = [];
  const without = (items: BinderItem[]): BinderItem[] =>
    items.map((item) => {
      if (item.id !== beside) {
        return { ...item, children: without(item.children) };
      }
      taken.push(...item.children.filter(({ id }) => ids.has(id)));
      return { ...item, children: item.children.filter(({ id }) => !ids.has(id)) };
    });
  const left = without(binder);
  const item = { ...placed.item, children: [...placed.item.children, ...taken] };
  return { binder: left, placed: { ...placed, item } };
}

/** The project with each new item at its place, in order, and in the collections it joins. */
export function withPlaced(project: Project, placed: readonly Placed[]): Project {
  const made = new Set<string>();
  let { binder } = project;
  for (const each of placed) {
    const taking = takingIn(binder, each);
    binder = inserted(taking.binder, taking.placed, made);
    made.add(each.item.id);
  }
  return { ...project, binder, collections: joined(project.collections, placed) };
}

/** The model with each new item at its place, in order, and the texts given by item. */
export function withDocuments(
  model: ScrivenerModel,
  placed: readonly Placed[],
  texts: ReadonlyMap<string, DocumentText>,
): ScrivenerModel {
  const documents = documentsWith(model.documents, {
    text: (item, part) => (part === 'notes' ? undefined : texts.get(item)),
  });
  return { ...model, documents, project: withPlaced(model.project, placed) };
}

/**
 * What can hold a new heading, by its binder ID, once the new document of a heading before it is at
 * a place.
 *
 * @param model - The project as committed.
 * @param before - The place of the document before it, with the items that move into it.
 * @param follows - The binder ID of the item that the heading follows, or none where that is the
 *   document before it.
 */
export function holdersAfter(
  model: ScrivenerModel,
  { place, moves }: Pick<Placed, 'place' | 'moves'>,
  follows: string | undefined,
): Set<string> {
  const item = newBinderItem('Text', PROBE_TITLE);
  const placed = withDocuments(model, [{ place, moves, item, collections: [] }], new Map());
  const candidates = candidatesOf(placed, follows ?? item.id, undefined, '');
  return new Set(candidates.map(({ into }) => into));
}

/** The name of the layout that wrote an item's title. */
const layoutName = (model: ScrivenerModel, item: BinderItem) => layoutOf(model, item)!.name;

/**
 * The title that the compile, with the item at its place, writes as `block`, or why it cannot map
 * back, or none when the compile writes the item's title as another heading. A layout that writes
 * titles in capitals or small letters loses the case of a title with letters, so the title comes
 * with that case. It writes no title in other letters. A layout that leaves titles out holds none. A
 * title that the text steps don't give back compiles otherwise.
 */
async function probed(
  committed: Committed,
  model: ScrivenerModel,
  file: string,
  block: string,
  item: BinderItem,
): Promise<Pick<Fitting, 'title' | 'letters'> | NoMapBack[] | undefined> {
  // The new item goes in the file, which holds the items the compile at the last commit wrote.
  const marked = await recompiled(committed, model, file);
  const { marks, text } = marked;
  const mark = marks
    .filter(ofKind('heading'))
    .find((each) => each.part === 'title' && each.heading === item.id);
  if (mark === undefined) {
    // A layout that writes titles writes this one, unless the contents filter leaves it out.
    return layoutOf(model, item)?.includeTitles === true ? [{ reason: 'filtered-out' }] : undefined;
  }
  const written = compiledBlocks(text, committed.styles, metadataEnd(marked)).find(
    (node) => blockPlace(node).start <= mark.start && mark.end <= blockPlace(node).end,
  )!;
  const { start, end } = blockPlace(written);
  const before = text.slice(start, mark.start);
  const after = text.slice(mark.end, end);
  if (
    written.type !== 'heading' ||
    block.length < before.length + after.length ||
    !block.startsWith(before) ||
    !block.endsWith(after)
  ) {
    return undefined;
  }
  const layout = layoutOf(model, item)!;
  const { titleCase } = layout.titles;
  const title = block.slice(before.length, block.length - after.length);
  if (!layout.includeTitles) {
    return [{ reason: 'titles-off', layout: layout.name }];
  }
  if (foundText(marked, mark) !== inCase(PROBE_TITLE, titleCase)) {
    return [{ reason: 'compiles-otherwise' }, ...stepReasons(committed)];
  }
  if (inCase(title, titleCase) !== title) {
    return [{ reason: 'title-case', layout: layout.name }];
  }
  return { title, letters: hasLetters(title) ? titleCase : 'Normal' };
}

/**
 * The candidate at its place, with the title the file's heading gives it, or why it cannot map
 * back, or none. It takes the section type that an item at its place takes. Only where that
 * layout does not write the heading does it pin the section type of the item it follows.
 */
async function titled(
  committed: Committed,
  accepted: readonly Placed[],
  file: string,
  block: string,
  candidate: Candidate,
): Promise<Fitting | NoMapBack[] | undefined> {
  const at = (each: Candidate) => withDocuments(committed.model, [...accepted, each], new Map());
  const plain = await probed(committed, at(candidate), file, block, candidate.item);
  if (plain !== undefined && 'title' in plain) {
    return { ...candidate, ...plain };
  }
  const { place } = candidate;
  const model = at(candidate);
  const like =
    'after' in place ? indexBinder(model.project.binder).byId.get(place.after)! : undefined;
  const type = like && sectionTypes(model.project, like).get(like.id)?.type;
  if (type === undefined) {
    return plain;
  }
  const item = structuredClone(candidate.item);
  setItemMetadata(item, { ...emptyMetadata(), ...item.metadata, sectionType: { id: type } });
  const pinned = { ...candidate, item };
  const found = await probed(committed, at(pinned), file, block, item);
  return found !== undefined && 'title' in found ? { ...pinned, ...found } : (found ?? plain);
}

/**
 * What a new heading comes to, by the places the compile can write it from: a new document at the
 * one place it can, or why it cannot map back, or none where no place writes it, so that it is
 * text of the item it is in. Where more than one place writes it, the one place needs items moved
 * in the binder, or the layout loses the case of its title, `rules` decide. Only the person's own
 * answer moves items. Where they don't decide, it cannot map back, and it comes with the choices.
 *
 * @param committed - The compile at the last commit.
 * @param accepted - The new documents before this heading, each at its place.
 * @param current - The binder ID of the item whose compiled text the heading follows.
 * @param file - The compiled file, by the path the compile at the last commit gave it.
 * @param block - The heading's Markdown in the file.
 * @param rules - What decides its place and the case of its title.
 * @param nameOf - The name of an item for an answer: its binder ID, or that of a new document.
 */
export async function headingResult(
  committed: Committed,
  accepted: readonly Placed[],
  current: string,
  file: string,
  block: string,
  rules: HeadingRules,
  nameOf: (id: string) => string,
): Promise<HeadingResult | undefined> {
  const { field, output } = committed;
  const model = withDocuments(committed.model, accepted, new Map());
  const results: Awaited<ReturnType<typeof titled>>[] = [];
  for (const candidate of candidatesOf(model, current, field, path.relative(output, file))) {
    results.push(await titled(committed, accepted, file, block, candidate));
  }
  const found = results
    .filter((result): result is Fitting => result !== undefined && !Array.isArray(result))
    .map((each) => ({ ...each, into: nameOf(each.into) }));
  const reasons = results.filter((result): result is NoMapBack[] => Array.isArray(result));
  if (found.length === 0) {
    // A place whose layout writes the heading, but whose title can't come back, says why.
    const written = reasons.find(([first]) => first!.reason !== 'filtered-out');
    const none = reasons.length === results.length ? reasons[0] : undefined;
    return (written ?? none) && { noMapBack: (written ?? none)! };
  }
  const layoutAt = (each: Fitting) =>
    layoutName(withDocuments(committed.model, [...accepted, each], new Map()), each.item);
  const [first, ...others] = found;
  const isOne = others.length === 0 && first!.moves.length === 0;
  const only = isOne ? first! : pickedPlace(found, rules);
  if (only === undefined) {
    const { byId } = indexBinder(model.project.binder);
    const places = found.map(({ place }) => place);
    const layoutNames = [...new Set(found.map(layoutAt))];
    return {
      noMapBack: [
        others.length === 0
          ? { reason: 'binder-move', items: first!.moves }
          : { reason: 'several-places', places, layouts: layoutNames },
      ],
      choice: {
        follows: current,
        places: found.map(({ into, level, place, moves }) => {
          const { id, title } = byId.get(besideOf(place))!;
          return { into, level, place, title: title || id, moves };
        }),
      },
    };
  }
  if (only.letters === 'Normal') {
    return only;
  }
  return rules.titleCase === undefined
    ? {
        noMapBack: [{ reason: 'title-case', layout: layoutAt(only) }],
        choice: { titles: titleChoices(only.title) },
        written: { title: only.title, letters: only.letters },
      }
    : { ...only, title: ruledTitle(only.title, rules.titleCase) };
}

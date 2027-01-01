/** What a compile compiles, in order: the front matter, the Draft and the back matter. */
import { settingLabel } from './register/setting-stop.ts';
import type { BinderItem } from '../binder/binder-item.ts';
import { compileScopeSchema } from './compile-settings.ts';
import type { CompileScope, CompileSettings } from './compile-settings.ts';
import { EditError } from '../edit/edit-pieces.ts';
import { compileInput } from '../project/model.ts';
import type { CompileInput, ScrivenerModel } from '../project/model.ts';
import { isMetadataDocument } from '../project/metadata.ts';
import { adaptiveTitleAsync, binderTitle, draftFolder, sectionTypeId } from '../project/project.ts';
import { inheritedType, levelIn } from '../project/section-types.ts';
import type { Project } from '../project/project.ts';
import type { ImageNotFound } from '../document/compiled-images.ts';
import type { CompileFix } from './code-fences.ts';
import type { LeftOutId } from './register/left-out-id.ts';
import type { CompileOptions } from './compile.ts';
import { filterMatches } from './contents-filter.ts';
import { filterWarnings, groupWarnings } from './contents-warnings.ts';
import { groupSetting } from './group-setting.ts';
import type { Matches } from './contents-filter.ts';
import { chosenIds } from './chosen-items.ts';
import { DRAFT_GROUP } from './compile-group.ts';
import type { CompileGroup } from './compile-group.ts';
import { foundMatter } from './matter-folders.ts';
import type { MatterFolders } from './matter-folders.ts';

/**
 * What the compile does as Scrivener does, but Literature & Latte advises against. Or what it
 * writes as the format says, though that breaks the output. Or a setting that it goes on without.
 * It also says where.
 */
export interface CompileWarning {
  /** What it did, as a sentence. */
  message: string;
  /** The binder ID of the item it is about, if it is about one. */
  item?: string;
  /** The image that the compile did not find, if it is about one. */
  missingImage?: ImageNotFound;
  /** The text file that an include names and the compile did not find, if it is about one. */
  missingText?: ImageNotFound;
  /** The files that the compile took from outside the project, if it is about them. */
  outsideFiles?: string[];
  /** The one change that clears it, if there is one. */
  fix?: CompileFix;
  /** The setting that the compile goes on without, if it is about one. */
  setting?: {
    /** Its ID in the register of settings. */
    id: LeftOutId;
    /** Its name, in Scrivener's own words. */
    name: string;
    /** The tab or pane that Scrivener shows it in. */
    pane: string;
  };
}

/** Which matter folder an item is in: the front matter, or the back matter. */
export type MatterKind = 'front' | 'back';

/** An item to compile, its level, and the section type its parent sets for its subdocuments. */
export interface CompiledItem {
  item: BinderItem;
  /** The level that its title takes, from 1 at the top of the compile. */
  level: number;
  /**
   * How deep the item is in the binder, from 0 at its top. The section type that the binder's
   * structure gives goes by it, whatever level the title takes.
   */
  depth: number;
  inherited?: string;
  /**
   * An item outside the compile group, which the compile evaluates only so that counters count
   * it, and does not write.
   */
  outside?: true;
  /** Which matter folder the item is in, if it is in one. */
  matter?: MatterKind;
}

/** The section type a compiled item takes. */
export const compiledTypeId = (project: Project, { item, depth, inherited }: CompiledItem) =>
  sectionTypeId(project, item, depth, inherited);

/** The section type the Draft gives its subdocuments, kept where every group keeps it. */
const draftDefault = (draft: BinderItem) => draft.metadata?.sectionType?.childDefault;

/** Whether the compile's scope takes the item, by its Include in Compile. */
export function inScope(item: BinderItem, scope: CompileScope): boolean {
  const included = item.metadata?.includeInCompile === true;
  return scope === 'All' || (scope === 'Excluded' ? !included : included);
}

/** Whether the compile takes the item: its Include in Compile, as the scope reads it, and the filter. */
const takenBy =
  ({ scope, filter }: CompileSettings, matches: Matches | undefined): Matches =>
  (item) =>
    inScope(item, scope) && (matches === undefined || matches(item) === (filter?.keep === true));

/** What a compile takes the contents for, besides the model. */
export interface ContentsOptions extends Pick<
  CompileOptions,
  'group' | 'selection' | 'now' | 'onClockRead'
> {
  /** Hears of each warning about the contents. */
  onWarning?: CompileOptions['onWarning'];
}

/** Where a walk of the items to compile stands. */
interface Walk {
  /** How many items the items are under, in the binder. */
  level: number;
  /** The section type a group above gives them, if one does. */
  inherited?: string | undefined;
  /** The matter folders inside the Draft, whose items compile only as matter. */
  moved?: ReadonlySet<BinderItem>;
}

/** The items to compile, each with its level in the binder. */
function compiledItems(
  items: BinderItem[],
  takes: Matches,
  { level, inherited, moved }: Walk,
): CompiledItem[] {
  return items.flatMap((item) => {
    // An excluded item's own included items still compile, at their own level.
    // A section type set for subdocuments reaches every descendant, until one sets its own.
    const childType = item.metadata?.sectionType?.childDefault ?? inherited;
    const children = moved?.has(item) ? [] : item.children;
    const below = { level: level + 1, inherited: childType, moved };
    const descendants = compiledItems(children, takes, below);
    const entry: CompiledItem =
      inherited === undefined
        ? { item, level, depth: level }
        : { item, level, depth: level, inherited };
    return takes(item) ? [entry, ...descendants] : descendants;
  });
}

/**
 * The folder whose items a matter folder compiles. A complete work takes the folder's subfolder of
 * its own name, when there is one.
 */
function matterOf(folder: BinderItem | undefined, work?: BinderItem): BinderItem | undefined {
  const own = work && folder?.children.find((child) => binderTitle(child) === binderTitle(work));
  return own ?? folder;
}

/**
 * The items a compile compiles, in order. A matter folder's items move before or after the Draft's,
 * wherever the folder is in the binder. A matter folder inside the Draft compiles only as matter,
 * and `warn` hears of it. The Draft folder itself as matter stops the compile. So does one folder
 * as both front and back matter, whose items would compile twice. The Draft folder's own text never
 * compiles, even with "Include text of containing group" on: Scrivener 3.5.2 adds the text of a
 * group picked inside the Draft only.
 *
 * A `group` other than the Draft takes part of it, as {@link groupContents} says. A group that is
 * empty and a filter that matches no document warn. It reads a document only to name an untitled
 * folder that stops the compile or that `warn` hears of, and for a search.
 */
export async function compileContentsAsync(
  input: CompileInput,
  { onWarning: warn, ...options }: ContentsOptions = {},
): Promise<CompiledItem[]> {
  const matter = foundMatter(input);
  const titleOf = (folder: BinderItem) => adaptiveTitleAsync(folder, input.documents.promises);
  for (const finding of matter.findings) {
    if ('stop' in finding) {
      throw finding.stop(await titleOf(finding.folder));
    }
    warn?.(finding.warning(await titleOf(finding.folder)));
  }
  const { group = DRAFT_GROUP } = options;
  const matches = await filterMatches(input, options);
  const chosen = await chosenIds(input, group, options, matter);
  const contentsBy = (taken: Matches) => contentsWith(input, options, matter, { taken, chosen });
  if (warn) {
    // Every document of the group, whatever the scope and the filter say.
    const every = contentsBy(() => true)
      .filter((entry) => entry.matter === undefined && !entry.outside)
      .map(({ item }) => item);
    const isListed = group.kind === 'collection' || group.kind === 'selection';
    const said = isListed ? await groupWarnings(input, group, chosen, options) : [];
    const { filter, scope } = input.settings;
    const isEmpty = isListed && every.length === 0;
    if (isEmpty) {
      said.push(`${settingLabel(groupSetting(input.project, group))}: The compile group is empty.`);
    }
    if (filter && matches && !isEmpty) {
      const scoped = every.filter((item) => inScope(item, scope));
      said.push(...(await filterWarnings(input, filter, { every, scoped, matches }, options)));
    }
    said.forEach((message) => warn({ message }));
  }
  return contentsBy(takenBy(input.settings, matches));
}

/** Which items a compile takes. */
interface Taking {
  /** Whether the scope and the filter take an item. */
  taken: Matches;
  /** The binder IDs of a collection's or a selection's items, in their order. */
  chosen: readonly string[];
}

/** The items of a compile group, once nothing about the matter folders stops the compile. */
function contentsWith(
  input: CompileInput,
  options: ContentsOptions,
  { front, back, moved }: MatterFolders,
  taking: Taking,
): CompiledItem[] {
  const { project, settings, index } = input;
  const { group = DRAFT_GROUP } = options;
  const draft = draftFolder(project);
  // The contents filter narrows the Draft's items, not the front and back matter, as Scrivener
  // 3.5.2 compiled the sitting's sitting-groups project.
  const inMatter: Matches = (item) => inScope(item, settings.scope);
  /**
   * A matter folder's items. Each takes the section type that the folder, or a folder above it,
   * gives its subdocuments. Their level is that of the binder, also where the items of the
   * compile group start again at level 1, as in the sitting's `2-group-complete`.
   */
  const ofMatter = (folder: BinderItem | undefined, kind: MatterKind): CompiledItem[] =>
    folder
      ? compiledItems(folder.children, inMatter, {
          level: levelIn(index, folder) + 1,
          inherited: inheritedType(index, folder),
        }).map((entry) => ({ ...entry, matter: kind }))
      : [];
  /** The items of the front matter, then `items`, then the back matter. */
  const withMatter = (items: CompiledItem[], work?: BinderItem) => [
    ...ofMatter(matterOf(front, work), 'front'),
    ...items,
    ...ofMatter(matterOf(back, work), 'back'),
  ];
  const fromDraft = draftDefault(draft);
  const manuscript = () =>
    withMatter(
      compiledItems(draft.children, taking.taken, {
        level: 1,
        inherited: fromDraft,
        moved,
      }),
    );
  if (group.kind === 'draft') {
    return manuscript();
  }
  return groupContents(input, group, { manuscript, withMatter, moved }, taking);
}

/** How {@link groupContents} makes the lists it starts from. */
interface Lists {
  /** The whole manuscript: the Draft's items, with the front and back matter. */
  manuscript: () => CompiledItem[];
  /** The items, with the front and back matter, or a complete work's own. */
  withMatter: (items: CompiledItem[], work?: BinderItem) => CompiledItem[];
  /** The matter folders inside the Draft, whose items compile only as matter. */
  moved: ReadonlySet<BinderItem>;
}

/**
 * The items of a compile group other than the Draft, as Scrivener 3.5.2 compiled the sitting's
 * projects:
 *
 * - A container takes the items inside it, and its own text with "Include text of containing
 *   group". They keep their levels, and the rest of the manuscript counts for the counters but
 *   does not compile. With "Treat compile group as complete manuscript", the front and back matter
 *   come too, the items are the levels below the top, and the counters count only what compiles.
 * - A collection is a flat list of its items, in its order, each at the top level. A search is a
 *   list of what it finds, in binder order. The front and back matter come with "Treat compile
 *   group as complete manuscript".
 * - A selection takes the selected items in binder order, at their levels, and with "Include
 *   subdocuments" the items inside them too. It has no front or back matter, and its counters
 *   count only what compiles.
 *
 * A collection and a selection also take items from outside the Draft folder. In each group, the
 * section type goes by the item's place in the binder.
 */
function groupContents(
  { project, settings, index }: CompileInput,
  group: Exclude<CompileGroup, { kind: 'draft' }>,
  { manuscript, withMatter, moved }: Lists,
  { taken: takes, chosen: ids }: Taking,
): CompiledItem[] {
  const draft = draftFolder(project);
  // Every item of the binder, whatever the scope and the filter say, with its level and the section
  // type it takes from above. The Draft folder's own text never compiles.
  const everything = compiledItems(project.binder, () => true, { level: 0, moved }).filter(
    ({ item }) => item !== draft,
  );
  const byId = new Map(everything.map((entry) => [entry.item.id, entry]));
  const taken = (entries: CompiledItem[]) => entries.filter(({ item }) => takes(item));
  const within = (item: BinderItem, above: ReadonlySet<BinderItem>) => {
    for (let up = index.parents.get(item); up; up = index.parents.get(up)) {
      if (above.has(up)) {
        return true;
      }
    }
    return false;
  };
  if (group.kind === 'container') {
    const container = byId.get(group.id);
    if (!container?.item.children.length || !within(container.item, new Set([draft]))) {
      throw new Error(`The compile group ${group.id} is not a container in the Draft folder.`);
    }
    const top = new Set([container.item]);
    const own = (item: BinderItem) =>
      within(item, top) || (settings.includeGroupText && item === container.item);
    if (!settings.treatAsComplete) {
      return manuscript().map((entry) => (own(entry.item) ? entry : { ...entry, outside: true }));
    }
    const shift = container.level - (settings.includeGroupText ? 1 : 0);
    const items = taken(everything.filter(({ item }) => own(item)));
    return withMatter(
      items.map((entry) => ({ ...entry, level: entry.level - shift })),
      container.item,
    );
  }
  if (group.kind === 'collection') {
    const chosen = ids.flatMap((id) => byId.get(id) ?? []);
    const items = taken(chosen).map((entry) => ({ ...entry, level: 1 }));
    return settings.treatAsComplete ? withMatter(items) : items;
  }
  const selected = new Set(ids.map((id) => index.byId.get(id)!));
  return taken(
    everything.filter(
      ({ item }) =>
        selected.has(item) || (settings.includeSelectionDescendants && within(item, selected)),
    ),
  );
}

/** The items of a compile, with a first document called Metadata apart from its sections. */
interface SplitContents {
  /** The first document, where it is called Metadata. It adds to the metadata block. */
  metadata?: CompiledItem;
  /** The items that are sections. */
  sections: CompiledItem[];
}

/** Sets a first document called Metadata apart from the items that a compile writes as sections. */
export function splitMetadata(listed: CompiledItem[]): SplitContents {
  const [metadata, ...sections] = listed;
  return metadata !== undefined && isMetadataDocument(metadata.item)
    ? { metadata, sections }
    : { sections: listed };
}

/**
 * What a compile writes of a group. An item outside the group counts for the counters alone, so it
 * is not here. The items hold a media item too, which the compile itself stops on.
 */
export async function writtenContents(
  input: CompileInput,
  options?: ContentsOptions,
): Promise<SplitContents> {
  const { metadata, sections } = splitMetadata(await compileContentsAsync(input, options));
  return {
    ...(metadata === undefined || metadata.outside ? {} : { metadata }),
    sections: sections.filter(({ outside }) => !outside),
  };
}

/** What to change where a compile takes nothing, by what leaves the documents out. */
function nextStep({ settings }: CompileInput, group: CompileGroup, isFiltered: boolean): string {
  if (isFiltered) {
    return 'The filter leaves no document to compile. Choose another filter, or turn the filter off.';
  }
  if (group.kind === 'collection' || group.kind === 'selection') {
    return 'The compile group has no document to compile. Choose another compile group.';
  }
  const { Excluded } = compileScopeSchema.enum;
  const wanted = settings.scope === Excluded ? 'off' : 'on';
  return `The compile group has no document with Include in Compile ${wanted}. Turn it ${wanted} for a document, or choose other documents to include.`;
}

/**
 * Stops where a compile takes no document, as Scrivener 3.5.2 refuses to compile then. With
 * Documents to include: All, one document with Include in Compile on is enough, and with none of them it refuses too.
 *
 * @param model - The project, its format and its settings.
 * @param options - The compile group, the current selection, and when the compile runs.
 * @throws {@link EditError} Which says what to change.
 */
export async function stopOnNothing(
  model: ScrivenerModel,
  { group = DRAFT_GROUP, selection, now }: Pick<CompileOptions, 'group' | 'selection' | 'now'> = {},
): Promise<void> {
  const input = compileInput(model);
  const { scope, filter } = input.settings;
  const takes = async (settings: CompileSettings) => {
    const listed = await compileContentsAsync({ ...input, settings }, { group, selection, now });
    const items = listed.filter(({ outside }) => !outside).map(({ item }) => item);
    return scope === compileScopeSchema.enum.All
      ? items.some((item) => inScope(item, compileScopeSchema.enum.Included))
      : items.length > 0;
  };
  if (await takes(input.settings)) {
    return;
  }
  const { filter: _filter, ...unfiltered } = input.settings;
  const isFiltered = filter !== undefined && (await takes(unfiltered));
  throw new EditError(`There is nothing to compile. ${nextStep(input, group, isFiltered)}`);
}

/**
 * The items that a model's compile writes as sections, in its order, without a write of any.
 *
 * @param model - The project, its format and its settings.
 * @param group - The compile group. The Draft folder by default.
 * @param options - The current selection, and when the compile runs.
 * @returns The items.
 */
export async function compileOrder(
  model: ScrivenerModel,
  group?: CompileGroup,
  options: Pick<CompileOptions, 'selection' | 'now'> = {},
): Promise<BinderItem[]> {
  const { sections } = await writtenContents(compileInput(model), { ...options, group });
  return sections.map(({ item }) => item);
}

/** The compile with every document in scope and no filter. */
export function widened(input: CompileInput): CompileInput {
  const { filter: _filter, ...settings } = input.settings;
  return { ...input, settings: { ...settings, scope: compileScopeSchema.enum.All } };
}

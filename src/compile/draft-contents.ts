/**
 * The contents list of a compile: each document of the Draft folder, whether it goes in, and why
 * the compile leaves out each one that doesn't. It asks the compile what it takes, as the project
 * sets it, and again with every document in scope and no filter. What only the second gives, the
 * scope or the filter leaves out.
 */
import type { BinderItem } from '../binder/binder-item.ts';
import { compileInput } from '../project/model.ts';
import type { CompileInput, ScrivenerModel } from '../project/model.ts';
import { adaptiveTitleAsync, draftFolder, flatten } from '../project/project.ts';
import type { Project } from '../project/project.ts';
import { UnsupportedError } from '../project/unsupported.ts';
import { compiledTypeId, inScope, widened, writtenContents } from './compile-contents.ts';
import type { CompiledItem, MatterKind } from './compile-contents.ts';
import { DRAFT_GROUP } from './compile-group.ts';
import type { CompileGroup } from './compile-group.ts';
import { AS_IS_LAYOUT } from './compile-settings.ts';
import type { CompileOptions } from './compile.ts';
import { filterMatches } from './contents-filter.ts';
import type { Matches } from './contents-filter.ts';
import { foundMatter } from './matter-folders.ts';

/**
 * Why the compile leaves a document out:
 *
 * - `stop` - the compile stops, so it writes no document.
 * - `matter` - it is in a front or back matter folder inside the Draft, and the compile group takes
 *   no matter.
 * - `group` - it is outside the compile group.
 * - `folder` - it is the folder or the document that the compile group names, whose own text goes in
 *   only with Include text of containing group.
 * - `scope` - Documents to include leaves it out, by its Include in Compile.
 * - `filter` - the filter leaves it out.
 * - `metadata` - it is the first document, and called Metadata, so it adds to the metadata block and
 *   is no section.
 */
export type LeftOutBy = 'stop' | 'matter' | 'group' | 'folder' | 'scope' | 'filter' | 'metadata';

/** One document of the Draft in the contents list. */
export interface DraftDocument {
  /** The document's binder ID. */
  id: string;
  /** The document's title, as the binder shows it. */
  title: string;
  /** How deep the document is below the Draft folder, from 0. */
  depth: number;
  /** Whether the document's own Include in Compile is on. */
  included: boolean;
  /** Why the compile leaves the document out. None for one that goes in. */
  leftOut?: LeftOutBy;
  /**
   * The ID of the section type that the document takes, where the project gives one. One that does
   * not go in takes the type of its place in the Draft.
   */
  type?: string;
}

/** The documents that a matter folder outside the Draft adds to the compile. */
export interface MatterAdded {
  /** Whether the folder is the front matter or the back matter. */
  kind: MatterKind;
  /** The folder's binder ID. */
  id: string;
  /** The folder's title, as the binder shows it. */
  title: string;
  /** The documents that it adds, each with the ID of the section type that it takes. */
  documents: Pick<DraftDocument, 'id' | 'type'>[];
}

/** What a compile takes of the Draft, and what its matter folders add. */
export interface DraftContents {
  /** The documents of the Draft, in binder order. */
  documents: DraftDocument[];
  /** The matter folders outside the Draft that add documents. */
  matter: MatterAdded[];
  /** How many documents of the compile group the filter matches, of how many. None with no filter. */
  matched?: {
    /** How many documents the filter matches. */
    count: number;
    /** How many documents the compile group has. */
    of: number;
  };
  /** How many documents of the Draft have a section type that the format compiles As-Is. */
  asIs: number;
  /** Why the compile stops on its contents, where it does. */
  stop?: string;
}

/** What the compile takes: as the project sets it, and with every document in scope. */
interface Taken {
  now: Written;
  widest: Written;
  /** Whether the filter matches a document. Nothing with no filter. */
  matches: Matches | undefined;
}

/** What a compile writes of a group. */
type Written = Awaited<ReturnType<typeof writtenContents>>;

/** What `read` gives of the compile, or why the compile stops. */
async function orStop<Read>(read: () => Promise<Read>): Promise<Read | string> {
  try {
    return await read();
  } catch (stopped) {
    if (stopped instanceof UnsupportedError) {
      return stopped.message;
    }
    throw stopped;
  }
}

/** Every item of what a compile writes, with the document that adds to its metadata. */
const everyItem = ({ metadata, sections }: Written): CompiledItem[] =>
  metadata === undefined ? sections : [metadata, ...sections];

/** The IDs of the items of some entries. */
const idsOf = (entries: readonly CompiledItem[]) => new Set(entries.map(({ item }) => item.id));

/** Why the compile leaves out each document of the Draft, by the document. */
function reasonsBy(
  { settings }: CompileInput,
  taken: Taken | string,
  matter: ReadonlySet<BinderItem>,
  group: CompileGroup,
): (item: BinderItem) => LeftOutBy | undefined {
  if (typeof taken === 'string') {
    return () => 'stop';
  }
  const now = idsOf(taken.now.sections);
  const widest = idsOf(everyItem(taken.widest));
  return (item) => {
    if (now.has(item.id)) {
      return undefined;
    }
    if (item.id === taken.now.metadata?.item.id) {
      return 'metadata';
    }
    if (!widest.has(item.id)) {
      if (group.kind === 'container' && group.id === item.id) {
        return 'folder';
      }
      return matter.has(item) ? 'matter' : 'group';
    }
    return inScope(item, settings.scope) ? 'filter' : 'scope';
  };
}

/** Each document of the Draft with its depth, in binder order. */
const inDraft = (items: readonly BinderItem[], depth = 0): { item: BinderItem; depth: number }[] =>
  items.flatMap((item) => [{ item, depth }, ...inDraft(item.children, depth + 1)]);

/** How many documents of the compile group the filter matches. It narrows no matter folder. */
function matchedBy({ widest, matches }: Taken) {
  if (matches === undefined) {
    return {};
  }
  const group = everyItem(widest).filter(({ matter }) => matter === undefined);
  const count = group.filter(({ item }) => matches(item)).length;
  return { matched: { count, of: group.length } };
}

/** The document of an entry, with the ID of the section type that it takes. */
function typedEntry(project: Project, entry: CompiledItem): Pick<DraftDocument, 'id' | 'type'> {
  const type = compiledTypeId(project, entry);
  return { id: entry.item.id, ...(type === undefined ? {} : { type }) };
}

/** The IDs of the section types that the format compiles As-Is. */
const asIsTypes = ({ assignment }: CompileInput) =>
  new Set([...assignment.layouts].flatMap(([type, by]) => (by === AS_IS_LAYOUT ? [type] : [])));

/**
 * The contents list of a compile, from what the compile itself takes. It reads a document only for
 * the title of one that has none in the binder.
 *
 * @param model - The project, its format and its settings.
 * @param group - The compile group. The Draft folder by default.
 * @param options - The current selection, which a filter on it takes, and when the compile runs.
 * @returns Each document of the Draft, and what the matter folders add.
 * @throws Error When the compile group names a container or a collection that the project lacks.
 */
export async function draftContents(
  model: ScrivenerModel,
  group: CompileGroup = DRAFT_GROUP,
  options: Pick<CompileOptions, 'selection' | 'now'> = {},
): Promise<DraftContents> {
  const input = compileInput(model);
  const titleOf = (item: BinderItem) => adaptiveTitleAsync(item, input.documents.promises);
  const rows = inDraft(draftFolder(input.project).children);
  const drafted = new Set(rows.map(({ item }) => item.id));
  const taken = await orStop(async (): Promise<Taken> => ({
    now: await writtenContents(input, { ...options, group }),
    widest: await writtenContents(widened(input), { ...options, group }),
    matches: await filterMatches(input, options),
  }));
  const { front, back, moved } = foundMatter(input);
  const reasonOf = reasonsBy(
    input,
    taken,
    new Set(flatten([...moved].flatMap(({ children }) => children))),
    group,
  );
  const whole = await orStop(() => writtenContents(widened(input)));
  const every = typeof whole === 'string' ? [] : whole.sections;
  const now = typeof taken === 'string' ? [] : taken.now.sections;
  const typeOf = new Map(
    [...every, ...now].map((entry) => [entry.item.id, typedEntry(input.project, entry)]),
  );
  const documents: DraftDocument[] = [];
  for (const { item, depth } of rows) {
    const leftOut = reasonOf(item);
    documents.push({
      id: item.id,
      ...typeOf.get(item.id),
      title: await titleOf(item),
      depth,
      included: item.metadata?.includeInCompile === true,
      ...(leftOut === undefined ? {} : { leftOut }),
    });
  }
  const types = asIsTypes(input);
  const asIs = documents.filter(({ type }) => type !== undefined && types.has(type)).length;
  if (typeof taken === 'string') {
    return { documents, matter: [], asIs, stop: taken };
  }
  const matter: MatterAdded[] = [];
  for (const [kind, folder] of [['front', front] as const, ['back', back] as const]) {
    const added = now.filter((entry) => entry.matter === kind && !drafted.has(entry.item.id));
    if (folder !== undefined && added.length > 0) {
      matter.push({
        kind,
        id: folder.id,
        title: await titleOf(folder),
        documents: added.map((entry) => typedEntry(input.project, entry)),
      });
    }
  }
  return { documents, matter, ...matchedBy(taken), asIs };
}

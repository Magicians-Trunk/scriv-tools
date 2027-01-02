/**
 * The files that an intake of Markdown takes in: the walk that ties each to its item, or makes one,
 * and the read of each as its items' Markdown.
 */
import { lookingThrough } from '../project/looking-through.ts';
import * as path from 'pathe';
import { setCustomField, setItem } from '../binder/binder-edit.ts';
import { newBinderItem } from '../binder/binder-item.ts';
import type { StyleEnds } from './style-ends.ts';
import type { MarkdownStyle } from '../document/markdown-style.ts';
import type { BinderItem } from '../binder/binder-item.ts';
import type { EditingModel } from '../edit/editable.ts';
import { isFolderThere, isThere } from '../project/file-reads.ts';
import type { FileReads } from '../project/file-reads.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { matterIds } from '../compile/placed-types.ts';
import { folderLinks } from './folder-links.ts';
import type { FolderLinks, SectionedFile } from './folder-links.ts';
import { levelIn } from './landing-levels.ts';
import type { PlainLooks } from '../rtf/plain-look.ts';
import type { FormatRequest } from '../compile/format-request.ts';
import type { AlertReader } from './file-alerts.ts';
import { withItemLinks } from './block-links.ts';
import type { FileLink } from './block-links.ts';
import type { HeldItems } from './held-items.ts';
import { filesComingIn } from './ignored-files.ts';
import { rulesOf } from './classified-source.ts';
import type { AppliedRules, ClassifiedSource } from './classified-source.ts';
import type { Renamed } from './ingested.ts';
import { cutEnds } from './cut-ends.ts';
import type { ItemBlocks } from './block-edits.ts';
import { isMarkdownFile, readMarkdown } from './markdown-files.ts';
import { isAsWritten } from './as-written.ts';
import type { TextBlock } from './markdown-tree.ts';
import { plainItem } from './plain-item.ts';
import { sectionItems, withId } from './section-items.ts';
import type { Change, Placement } from './section-items.ts';

/** A file's place in a project. */
interface Placed {
  item: BinderItem;
  file: string;
}

/** A name that ends with a binder ID in brackets, after a space. */
const WITH_ID = /^(?<title>.*) \[(?<id>[^[\]]+)\]$/s;

/** The title a file or folder name gives, without its extension, and the binder ID at its end. */
export function nameParts(name: string): { title: string; id?: string } {
  const named = WITH_ID.exec(name)?.groups;
  return named ? { title: named.title!, id: named.id! } : { title: name };
}

/** What the intakes of one project share, so that none of them reads, walks or compiles it again. */
export interface SharedIntake {
  /** The paths, from the folder, of the files that the project's compile writes before them. */
  held: ReadonlySet<string>;
  /** The items that the binder holds, with those that the intakes put there. */
  items: HeldItems;
  /** The look of plain text in the project's items. */
  looks: PlainLooks;
  /** The compile format that writes the files with no classification. By default, the one last used. */
  asked?: FormatRequest | undefined;
  /** How the compile writes the lists of files with no classification. As Scrivener does by default. */
  markdownStyle?: MarkdownStyle | undefined;
  /** Which styles of the format end their text, for files with no classification. */
  ends?: StyleEnds | undefined;
  /**
   * The links of the file that go to items of the project. Without them, an intake with a
   * classification finds them itself.
   */
  links?: readonly FileLink[];
  /**
   * Whether a file or a folder that comes in on its own goes under the items of the folders that hold
   * it, which the intake makes where there are none. Without it, the caller places the file.
   */
  makesFolders?: true;
  /**
   * The binder ID that the item of each of the file's sections takes, in order, then that of its front
   * matter. New ones by default.
   */
  ids?: readonly string[];
}

/** What an intake keeps track of as it walks the files. */
export interface Intake {
  model: EditingModel;
  /** Reads the model of the compile that writes an item's text, once. */
  compiling: () => Promise<ScrivenerModel>;
  /** The reads of the files that come in. */
  reads: FileReads;
  /** The folder the paths in a custom field start from. */
  root: string;
  /** The custom field that holds each path, if one does. */
  field: string | undefined;
  /** The alerts of the files that come in with no classification. */
  alerts: AlertReader;
  /** How the compile writes the lists of those files. */
  markdownStyle: MarkdownStyle;
  added: string[];
  renames: Renamed[];
  problems: string[];
  /** The items that the binder holds, by what ties a file to one. */
  items: HeldItems;
  /** The file or folder that names each ID, to find two that name the same item. */
  named: Map<string, string>;
  /** The items that the intake makes, which go in the binder once nothing stops it. */
  made: Placement[];
  /** The changes to items the binder holds, which happen once nothing stops the intake. */
  changes: Change[];
  /** Whether a classification comes with the files. */
  classified: boolean;
  /** The item that keeps each path, where the classification comes with them. */
  tied: ReadonlyMap<string, BinderItem> | undefined;
  /** The paths, from the folder, of the files that the project's compile writes now. */
  held: ReadonlySet<string>;
  /** The files that the project's compile writes now, which come in again through the uncompile. */
  heldFiles: Set<string>;
  /** The links that go to items of the project, where the caller gives them. */
  links: readonly FileLink[] | undefined;
  /**
   * The binder ID that the item of each section takes, in order, then that of the front matter, where
   * the caller gives them.
   */
  ids: readonly string[];
  /** The paths, from the folder, of the files that the classification's `ignore` setting leaves out. */
  ignored: ReadonlySet<string>;
  /** The paths, from the folder, of the files that the classification could not read. */
  unread: ReadonlySet<string>;
  /**
   * Whether a folder that no file comes in from gets no item: with a classification, or the files
   * that one ignores, only the files that come in make items.
   */
  filesOnly: boolean;
}

/** The item a name's ID ties a file or folder to, which takes the name's title. */
function itemById(intake: Intake, file: string, title: string, id: string) {
  const { items, named, problems } = intake;
  const found = items.byId.get(id);
  const other = named.get(id);
  named.set(id, file);
  if (other !== undefined) {
    problems.push(
      `${other} and ${file} both name the item ${id}. Take the ID off the name of the one that is not that item's, and it becomes a new item.`,
    );
  } else if (!found) {
    problems.push(
      `${file} names the item ${id}, which the project does not have. Take " [${id}]" off its name, and it becomes a new item.`,
    );
  } else if ((found.title ?? '') !== title) {
    intake.changes.push({ item: found, title });
  }
  return found;
}

/**
 * The item a file or folder belongs to: by the ID in its name, else by its custom field when
 * given one, else a new item under `parent`. With a classification, the compile's own grouping says
 * which items hold a file. So a file that the compile does not write goes to the item that `tied`
 * gives its path, and else is a new one. A folder of files that all go to items already, `onlyHeld`,
 * gets no new item: `parent` stands for it.
 */
function itemFor(
  intake: Intake,
  parent: BinderItem,
  file: string,
  type: 'Text' | 'Folder',
  onlyHeld = false,
): BinderItem | undefined {
  const { model, field } = intake;
  const extension = type === 'Text' ? path.extname(file) : '';
  const { title, id } = nameParts(path.basename(file, extension));
  if (id !== undefined) {
    return itemById(intake, file, title, id);
  }
  const relative = path.relative(intake.root, file);
  const byField = type === 'Folder' || !intake.classified;
  const found =
    intake.tied?.get(relative) ?? (byField ? intake.items.byPath.get(relative) : undefined);
  if (found) {
    return found;
  }
  if (onlyHeld) {
    return parent;
  }
  const made = withId(newBinderItem(type, title), intake.ids[0]);
  if (type === 'Folder' && intake.classified) {
    // The compile would write a folder's title to a file that is not in the folder.
    setItem(model.project, made, { include: false });
  }
  intake.made.push({ item: made, parent });
  intake.added.push(title);
  // A custom field ties the item by the path, which a new name would break.
  if (field !== undefined) {
    setCustomField(model.project, made, field, relative);
  } else {
    const to = path.join(path.dirname(file), `${title} [${made.id}]${extension}`);
    intake.renames.push({ from: file, to });
  }
  return made;
}

/**
 * The item that a file, or the files in a folder, which come in on their own go under: that of the
 * file's folder, or of the folder itself. It is the same item that the whole folder gives, and `parent`
 * where the intake makes no item for it.
 */
async function holderOf(
  intake: Intake,
  parent: BinderItem,
  source: string,
  isFolder: boolean,
): Promise<BinderItem> {
  const { reads, root, held } = intake;
  const coming = await filesComingIn(reads, intake, source);
  const makesNone = coming.every((each) => held.has(each));
  const last = isFolder ? source : path.dirname(source);
  const names = path.relative(root, last).split('/').filter(Boolean);
  let [holder, folder] = [parent, root];
  for (const name of names) {
    folder = path.join(folder, name);
    holder = itemFor(intake, holder, folder, 'Folder', makesNone) ?? holder;
  }
  return holder;
}

/**
 * Every Markdown file under a folder, with its item, in name order. It goes one name after another,
 * since each adds its item to those that the intake makes.
 */
async function walk(intake: Intake, parent: BinderItem, folder: string): Promise<Placed[]> {
  const { reads } = intake;
  const placed: Placed[] = [];
  for (const name of (await reads.readdir(folder)).toSorted((a, b) => a.localeCompare(b))) {
    const file = path.join(folder, name);
    if (await isFolderThere(reads, file)) {
      const coming = await filesComingIn(reads, intake, file);
      if (intake.filesOnly && coming.length === 0) {
        continue;
      }
      const onlyHeld = intake.classified && coming.every((each) => intake.held.has(each));
      const item = itemFor(intake, parent, file, 'Folder', onlyHeld);
      placed.push(...(item ? await walk(intake, item, file) : []));
    } else if (isMarkdownFile(name)) {
      placed.push(...fileFor(intake, parent, file));
    }
  }
  return placed;
}

/**
 * A Markdown file with its item. None where it comes in again through the uncompile, or where the
 * classification's `ignore` setting leaves it out. A file that the compile writes is the project's,
 * so it comes in even where the setting matches it: through the uncompile with a classification,
 * and to its item by the custom field without one. A file that is not in UTF-8 has none.
 */
function fileFor(intake: Intake, parent: BinderItem, file: string): Placed[] {
  const relative = path.relative(intake.root, file);
  if (intake.unread.has(relative)) {
    return [];
  }
  const held = intake.held.has(relative);
  if (held && intake.classified) {
    intake.heldFiles.add(file);
    return [];
  }
  if (intake.ignored.has(relative) && !held) {
    return [];
  }
  const item = itemFor(intake, parent, file, 'Text');
  return item ? [{ item, file }] : [];
}

/** The files of a source, a folder or one file, each with its item under `parent`. */
export async function placedIn(
  intake: Intake,
  parent: BinderItem,
  source: string,
  { whole, makesFolders }: { whole: string | undefined } & Pick<SharedIntake, 'makesFolders'>,
): Promise<Placed[]> {
  const holder = makesFolders
    ? await holderOf(intake, parent, source, whole !== undefined)
    : parent;
  return whole ? await walk(intake, holder, source) : fileFor(intake, holder, source);
}

/** Whether an item holds the text of its file, whose name gives its ID, as the compile writes it. */
async function isUneditedFile(intake: Intake, { item, file }: Placed, text: string) {
  const { id } = nameParts(path.basename(file, path.extname(file)));
  const isHeld = id !== undefined && intake.items.byId.get(item.id) === item;
  return isHeld && (await isAsWritten(intake.compiling, item, text));
}

/**
 * A file's items, each with its Markdown as blocks: with its classification's sections and styles
 * where it has one, and else the file's one item. A file whose name gives its item's ID, and
 * that holds the item's text as the compile writes it, changes no text of that item.
 */
async function fileItems(
  intake: Intake,
  { item, file }: Placed,
  appliedTo: ReadonlyMap<string, AppliedRules>,
) {
  const { model, field } = intake;
  const text = await readMarkdown(intake.reads, file);
  const relative = path.relative(intake.root, file);
  const applied = appliedTo.get(relative);
  const isHeld = intake.items.byId.get(item.id) === item;
  const isUnedited = await isUneditedFile(intake, { item, file }, text);
  if (!applied) {
    if (isUnedited) {
      return { groups: [], problems: [], left: [] };
    }
    return await plainItem(intake, item.id, relative, text);
  }
  const { classified } = applied;
  const split = sectionItems({
    text,
    item,
    isHeld,
    field,
    ids: intake.ids,
    ...applied,
    tie: (each, title) => {
      // An item with no title has nothing to list it by.
      if (title) {
        intake.added.push(title);
      }
      setCustomField(model.project, each, field!, relative);
    },
  });
  intake.made.push(...split.made);
  intake.changes.push(...split.changes);
  const items = split.groups.slice(-classified.sections.length).map((group) => group.item);
  return {
    ...split,
    sectioned: { file: relative, text, classified, items },
    left: [
      ...split.left,
      ...(applied.writing.trims ? cutEnds(relative, split.groups, applied.writing.spaces) : []),
    ],
    groups: split.groups
      .filter((group) => !isUnedited || group.item !== item.id || split.made.length > 0)
      .map((group) => ({
        ...group,
        blocks: withItemLinks(group.blocks, intake.links ?? []),
      })),
  };
}

/**
 * The items that the new files go to and that the compile leaves out: each outside the Draft and the
 * front and back matter folders, and each that the project had, since a file that comes in as new is
 * none that the compile writes. A contents filter can leave each one out.
 */
function leftOutOf({ items, made }: Intake, model: ScrivenerModel, ids: readonly string[]) {
  const makes = new Map(made.map(({ item }) => [item.id, item]));
  const parents = new Map(items.parents);
  for (const placement of made) {
    const parent = 'parent' in placement ? placement.parent : parents.get(placement.beside);
    parents.set(placement.item, parent!);
  }
  const matter = matterIds(model.assignment);
  const isIn = (id: string) => levelIn(parents, matter, makes.get(id)) !== undefined;
  return new Set(ids.filter((id) => model.settings.filter !== undefined || !isIn(id)));
}

/** The links between the files of the folder, where the compile writes links and none are given. */
async function linksOf(
  intake: Intake,
  model: ScrivenerModel,
  files: readonly SectionedFile[],
): Promise<FolderLinks | undefined> {
  const { links, field, reads, root } = intake;
  if (links !== undefined || field === undefined || !model.settings.text.convertLinks) {
    return undefined;
  }
  const textOf = async (name: string) => {
    const file = path.join(root, name);
    return (await isThere(reads, file)) ? await readMarkdown(reads, file) : undefined;
  };
  const ids = files.flatMap(({ items }) => items);
  const leftOut = leftOutOf(intake, model, ids);
  const made = new Map(intake.made.map(({ item }) => [item.id, item.title]));
  return await folderLinks({ model, field, textOf, leftOut, made }, files);
}

/** The items of every file, as `fileItems` gives them, and the path of the file that each is from. */
export async function placedItems(
  intake: Intake,
  placed: readonly Placed[],
  source: ClassifiedSource | undefined,
) {
  const appliedTo = source === undefined ? new Map<string, AppliedRules>() : await rulesOf(source);
  const read: { file: string; groups: { item: string; blocks: TextBlock[] }[] }[] = [];
  const sectioned: SectionedFile[] = [];
  const problems: string[] = [];
  const left: string[] = [];
  const fileOf = new Map<string, string>();
  for (const each of lookingThrough(placed, source?.onLooked)) {
    const found = await fileItems(intake, each, appliedTo);
    const file = path.relative(intake.root, each.file);
    read.push({ file, groups: found.groups });
    sectioned.push(...('sectioned' in found ? [found.sectioned] : []));
    problems.push(...found.problems);
    left.push(...found.left);
    for (const { item } of found.groups) {
      fileOf.set(item, file);
    }
  }
  const readLinks = async () => source && (await linksOf(intake, source.model, sectioned));
  const links = sectioned.length > 0 ? await readLinks() : undefined;
  const linksPlain: string[] = [];
  const groups = read.flatMap(({ file, groups: own }) =>
    own.map((group): ItemBlocks => {
      const linked = links?.linked(file, group.item, group.blocks);
      linksPlain.push(...(linked?.stay ?? []));
      return linked === undefined ? group : { ...group, blocks: linked.blocks };
    }),
  );
  return {
    groups,
    problems,
    left,
    fileOf,
    links: async () => links ?? (await readLinks()),
    linksPlain,
  };
}

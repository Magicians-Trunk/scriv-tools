/**
 * The compile of one file of many without the rest of the project. An uncompile checks the changes of
 * each file with compiles. If each took the whole project, the time would grow with the square of
 * the number of files.
 *
 * What a file takes from the rest of the project, and what holds each to the whole compile:
 *
 * * Counters, hierarchical numbers, places, counts, dates and images - `Hears` tells of each
 *   placeholder, wherever it comes from: a text, a layout, a replacement or a placeholder's value.
 * * Included documents and files - the same, and no item of another file has another title.
 * * Front and back matter, compile groups and section types - the binder keeps the folders of each
 *   item. The settings that go by an item's place write a file at the last commit as the whole
 *   compile does, or the file has no compile alone.
 * * A shared TargetFile - each item that goes in the file is in its compile, those too that write
 *   nothing. No item of another file has other metadata, so none comes in.
 * * Links and anchors - the items that the file links to are in its compile. A heading that comes or
 *   goes has a name of its own.
 * * Footnotes - the labels count from 1 in each file.
 *
 * A tool or a script that runs after Write takes no part, since both compiles give Write's text.
 */
import type { BinderItem } from '../binder/binder-item.ts';
import { plainText } from '../compare/text-compare.ts';
import type { DocumentPart } from '../document/document.ts';
import { readParagraphs } from '../edit/edit-pieces.ts';
import { placeholdersIn } from '../markdown/filled-text.ts';
import { binderIndex } from '../project/held-index.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { ancestorsOf } from '../project/project.ts';
import { ofKind } from '../rtf/bound-marks.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import type { Hears } from './compile-context.ts';
import type { MarkedFile } from './compile-files.ts';

/**
 * Compiles a model to its files, with no warnings. It tells `hears` of each placeholder that can
 * take its value from the rest of the project.
 */
type Compiles = (model: ScrivenerModel, hears?: Hears) => Promise<MarkedFile[]>;

/** A file's compile alone, and the placeholders in it that the rest of the project can change. */
interface Alone {
  marked: BoundText;
  shared: readonly string[];
}

/** How a file at the last commit compiles alone, where that is as in the whole compile. */
interface LastAlone {
  shared: readonly string[];
}

/** A file of the whole compile, and how it compiles alone. */
interface WholeFile {
  marked: BoundText;
  /** Its items, and those that its links go to. */
  items: ReadonlySet<string>;
  /** Its items alone. */
  own: ReadonlySet<string>;
  /** How it compiles alone. None where the file compiles otherwise alone. */
  alone?: Promise<LastAlone | undefined>;
}

/** The files of a compile of the whole project, and how many headings have each name. */
interface WholeFiles {
  files: ReadonlyMap<string, WholeFile>;
  names: ReadonlyMap<string, number>;
}

/** A file of the whole compile. */
function wholeFile({ marked, items = [] }: MarkedFile): WholeFile {
  const links = marked.marks.filter(ofKind('link')).map(({ link }) => link);
  return { marked, items: new Set([...items, ...links]), own: new Set(items) };
}

/** How many headings of sections have each name in some files. */
function namesIn(files: readonly BoundText[]): Map<string, number> {
  const names = new Map<string, number>();
  for (const { firstLine } of files.flatMap((marked) => [...marked.headings().values()])) {
    names.set(firstLine, (names.get(firstLine) ?? 0) + 1);
  }
  return names;
}

/** The items of a list that are kept, each with those under it. */
const onlyKept = (items: readonly BinderItem[], kept: ReadonlySet<string>): BinderItem[] =>
  items.flatMap((item) =>
    kept.has(item.id) ? [{ ...item, children: onlyKept(item.children, kept) }] : [],
  );

/** A model whose binder holds some items alone, and the folders that they are in. */
function onlyWith(model: ScrivenerModel, items: Iterable<string>): ScrivenerModel {
  const { binder } = model.project;
  const index = binderIndex(binder);
  const kept = new Set(
    [...items].flatMap((id) => {
      const item = index.byId.get(id);
      return item === undefined ? [] : [id, ...ancestorsOf(index, item).map((each) => each.id)];
    }),
  );
  return { ...model, project: { ...model.project, binder: onlyKept(binder, kept) } };
}

/** The items of a model's binder in order, each with all that its place and its settings say. */
const placesOf = ({ project }: ScrivenerModel): string =>
  JSON.stringify(project.binder, (key, value) => (key === 'title' ? undefined : value));

/** Whether an item has the title and the metadata of another. */
const isSameEntry = (one: BinderItem, other: BinderItem): boolean =>
  one === other ||
  JSON.stringify([one.title, one.metadata]) === JSON.stringify([other.title, other.metadata]);

/** What an item's document has that reaches past its file, or that the rest of the project changes. */
async function reaching({ project, documents }: ScrivenerModel, id: string, part?: DocumentPart) {
  const document = await documents.promises.text(id, part);
  const paragraphs = readParagraphs(project, document).map(({ text }) => [
    ...placeholdersIn(plainText(text)).map((each) => each.text),
    ...text
      .map(({ note, link, links, data }) => [note, link, links, data])
      .filter((each) => each.some((one) => one !== undefined)),
  ]);
  return [document.comments.length, ...paragraphs.flat()];
}

/** What an item with nothing that reaches past its file has. */
const NO_REACH = JSON.stringify([[0], [0], []]);

/** All that an item has that reaches past its file. */
async function reachOf(model: ScrivenerModel, item: BinderItem): Promise<string> {
  const synopsis = await model.documents.promises.synopsis(item.id);
  return JSON.stringify([
    await reaching(model, item.id),
    await reaching(model, item.id, 'notes'),
    placeholdersIn(`${item.title ?? ''}\n${synopsis}`).map(({ text }) => text),
  ]);
}

/** The compile of the whole project at the last commit, which says what each file compiles to alone. */
export class WholeCompile {
  readonly #last: ScrivenerModel;
  readonly #compiles: Compiles;
  #whole: Promise<WholeFiles> | undefined;

  /**
   * @param last - The project at the last commit.
   * @param compiles - Compiles a model to its files.
   */
  constructor(last: ScrivenerModel, compiles: Compiles) {
    this.#last = last;
    this.#compiles = compiles;
  }

  async #filesOf(): Promise<WholeFiles> {
    const written = await this.#compiles(this.#last);
    const files = written.map((file) => [file.name, wholeFile(file)] as const);
    return { files: new Map(files), names: namesIn(written.map(({ marked }) => marked)) };
  }

  /** A model's compile of a file with some items alone, or none where it needs the rest. */
  async #alone(
    model: ScrivenerModel,
    name: string,
    items: Iterable<string>,
  ): Promise<Alone | undefined> {
    const shared: string[] = [];
    try {
      const files = await this.#compiles(onlyWith(model, items), (each) => shared.push(each));
      const marked = files.find((file) => file.name === name)?.marked;
      return marked && { marked, shared };
    } catch {
      return undefined;
    }
  }

  /** How a file at the last commit compiles alone, as `WholeFile` has it. */
  async #lastAlone(name: string, { marked, items }: WholeFile): Promise<LastAlone | undefined> {
    const alone = await this.#alone(this.#last, name, items);
    return alone?.marked.text === marked.text ? { shared: alone.shared } : undefined;
  }

  /**
   * The new items of a model where the rest of the project gives its file nothing, or none where it
   * can. An item that the project had keeps what reaches past its file, and a new one has nothing
   * that does.
   */
  async #newItems(
    model: ScrivenerModel,
    items: ReadonlySet<string>,
  ): Promise<string[] | undefined> {
    const last = binderIndex(this.#last.project.binder).byId;
    const { byId } = binderIndex(model.project.binder);
    const came = [...byId.values()].filter(({ id }) => !last.has(id));
    for (const id of items) {
      const [was, now] = [last.get(id)!, byId.get(id)];
      if (now !== undefined && (await reachOf(this.#last, was)) !== (await reachOf(model, now))) {
        return undefined;
      }
    }
    for (const item of came) {
      if ((await reachOf(model, item)) !== NO_REACH) {
        return undefined;
      }
    }
    return came.map(({ id }) => id);
  }

  /**
   * Whether the rest of the project gives each placeholder of a changed file what it gave at the last
   * commit. A layout, a separator or a replacement can bring a placeholder that no text of an item
   * holds. One that counts or numbers keeps its value where the same placeholders come in the same
   * order, and the binder holds the same items in the same places.
   */
  #keepsShared(model: ScrivenerModel, was: readonly string[], now: readonly string[]): boolean {
    return (
      was.join('\n') === now.join('\n') &&
      (now.length === 0 || placesOf(model) === placesOf(this.#last))
    );
  }

  /**
   * Whether an item that is not in the file has another title, by which an include can find it, or
   * other metadata, which can put it in the file. A link to it goes by its title too.
   */
  #changesOthers(model: ScrivenerModel, own: ReadonlySet<string>): boolean {
    const { byId } = binderIndex(this.#last.project.binder);
    return [...binderIndex(model.project.binder).byId.values()].some(
      (item) => !own.has(item.id) && byId.has(item.id) && !isSameEntry(item, byId.get(item.id)!),
    );
  }

  /** Whether each heading that a file gains or loses has a name of its own, so that no label changes. */
  #keepsLabels(names: ReadonlyMap<string, number>, was: BoundText, now: BoundText): boolean {
    const [old, own] = [namesIn([was]), namesIn([now])];
    return [...new Set([...old.keys(), ...own.keys()])].every((name) => {
      const [before, after] = [old.get(name) ?? 0, own.get(name) ?? 0];
      const all = names.get(name) ?? 0;
      return before === after || Math.max(all, all - before + after) <= 1;
    });
  }

  /**
   * A changed model's compile of one file, made without the rest of the project. None where the rest
   * can change what the file holds, so that only the compile of the whole project tells: where the
   * file at the last commit compiles otherwise alone, or where the change brings a placeholder, a
   * link, a note, a picture, or a heading of a name that another one has.
   *
   * It reads no text of an item that is not in the file. So the caller gives no model where such a
   * text brings a counter, or an included text, that the file takes its value from.
   *
   * @param model - The project at the last commit, with changes to the items of the file, and new
   * items that go in it.
   * @param name - The file's path.
   */
  async fileOf(model: ScrivenerModel, name: string): Promise<BoundText | undefined> {
    const { files, names } = await (this.#whole ??= this.#filesOf());
    const file = files.get(name);
    const last = await (file && (file.alone ??= this.#lastAlone(name, file)));
    if (file === undefined || last === undefined || this.#changesOthers(model, file.own)) {
      return undefined;
    }
    const came = await this.#newItems(model, file.items);
    if (came === undefined) {
      return undefined;
    }
    const alone = await this.#alone(model, name, [...file.items, ...came]);
    return alone !== undefined &&
      this.#keepsShared(model, last.shared, alone.shared) &&
      this.#keepsLabels(names, file.marked, alone.marked)
      ? alone.marked
      : undefined;
  }
}

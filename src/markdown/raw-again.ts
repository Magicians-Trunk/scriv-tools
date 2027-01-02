/**
 * The raw markup of items that a file comes in to again, where a project has a form for it. An older
 * ingest, or a change to the text beside a block, can leave a list as raw markup that would come in as
 * a list now. The text of the item then comes in again from its own compile, over what the item holds.
 */
import * as path from 'pathe';
import { same } from '../rtf/rich-text.ts';
import { madeByIngest, nowFormatted, staysRaw } from './raw-makers.ts';
import { fileMeaning } from './markdown-meaning.ts';
import { UNCOMPILE_SNAPSHOT, withEdits } from '../compile/apply-change-set.ts';
import type { ChangeSet } from '../compile/change-set.ts';
import { documentsWith } from '../compile/changed-model.ts';
import type { BlockPlace } from '../compile/compiled-changes.ts';
import { compileFiles, markedFiles } from '../compile/compile-files.ts';
import type { MarkedFile } from '../compile/compile-files.ts';
import { compileFormat } from '../compile/compiled-format.ts';
import type { FoundFormat } from '../compile/compile-format.ts';
import { readParagraphs } from '../edit/edit-pieces.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { indexBinder } from '../project/project.ts';
import type { ProjectStyle } from '../project/project-styles.ts';
import type { ItemDocumentsChange } from '../project/save-types.ts';
import { PlainLooks } from '../rtf/plain-look.ts';
import type { HeldReading } from './block-words.ts';
import { checkingModel } from './checking-model.ts';
import { classifyFile } from './classify-folder.ts';
import type { ClassifiedFile } from './classify-folder.ts';
import { frontMatter } from './front-matter.ts';
import { withSet } from '../compile/with-set.ts';
import type { HeldFiles } from './held-files.ts';
import { tagStyleOf } from './inline-tags.ts';
import { INLINE } from './inline-constructs.ts';
import { readItems } from './item-forms.ts';
import { blockEdits } from './block-edits.ts';
import type { ItemBlocks } from './block-edits.ts';
import { classifiedBlocks } from './kept-returns.ts';
import { rawParagraphs } from './raw-lines.ts';
import { writtenRoles } from './written-roles.ts';
import type { StyleRoles } from './style-mapping.ts';

/** What the raw markup of a second ingest reads. */
export interface RawAgainSource {
  /** The model that compiles the project. */
  model: ScrivenerModel;
  /** The changes of the files, which come in first. */
  set: ChangeSet | undefined;
  /** What the read of the files found. */
  again: Pick<HeldFiles, 'fronts' | 'read' | 'reading'>;
  /** The classification of the folder's files. */
  files: readonly ClassifiedFile[];
  root: string;
  /** The custom field that holds each path. */
  field: string;
  roles: StyleRoles;
  /** The items that the record proves an ingest made, by ID. */
  made?: ReadonlySet<string> | undefined;
}

/** What comes in with a form of its own where it was raw markup. */
export interface RawAgain {
  /** The documents of the items, with the changes of the files in them. */
  documents: Map<string, ItemDocumentsChange>;
  /** The items of each file, by its path from the folder. */
  items: { file: string; item: string }[];
  /** The styles of the project, with those that the items take. */
  styles: ProjectStyle[];
  /** The compile formats that take a style for a code language. */
  formats: FoundFormat[];
  /** What came in so, and what stays raw markup since a person may have typed it, in words. */
  said: string[];
}

/** The lines of a text that hold words. */
const wordLines = (text: string): string[] => text.split('\n').filter((line) => line.trim() !== '');

/** The lines of a file that come in as raw markup: its front matter, and each raw block. */
function rawLinesOf({ constructs }: ClassifiedFile, text: string): Set<string> {
  const raw = constructs.filter(({ style }) => style.by === 'raw');
  return new Set([
    ...wordLines(text.slice(0, frontMatter(text).end)),
    ...raw.flatMap(({ place }) => wordLines(text.slice(place.start, place.end))),
  ]);
}

/** Which paragraphs of an item are raw markup with words, by their number in the item. */
async function rawParagraphsOf(
  { project, documents }: ScrivenerModel,
  item: string,
  rawStyle: string,
): Promise<Map<number, string>> {
  const read = readParagraphs(project, await documents.promises.text(item), { placeholders: true });
  return new Map(
    read.flatMap(({ style, text, paragraph }) => {
      const words = text.map((piece) => piece.text).join('');
      return style === rawStyle && words.trim() !== '' ? [[paragraph, words] as const] : [];
    }),
  );
}

/** The items of the files that hold raw markup which their file no longer has as raw markup. */
async function itemsToLookAt(
  model: ScrivenerModel,
  { again, files, root }: RawAgainSource,
  named: readonly { name: string; items: readonly { id: string }[] }[],
  rawStyle: string,
): Promise<Map<string, ReadonlyMap<number, string>>> {
  const byName = new Map(files.map((each) => [each.file, each]));
  const fronts = new Set(again.fronts.map(({ item }) => item));
  const found = new Map<string, ReadonlyMap<number, string>>();
  for (const { name, items } of named) {
    const text = again.read.get(path.join(root, name));
    const classified = byName.get(name);
    if (text === undefined || classified === undefined) {
      continue;
    }
    const lines = rawLinesOf(classified, text);
    for (const { id } of items) {
      const raw = fronts.has(id) ? new Map() : await rawParagraphsOf(model, id, rawStyle);
      if ([...raw.values()].some((words) => wordLines(words).some((line) => !lines.has(line)))) {
        found.set(id, raw);
      }
    }
  }
  return found;
}

/** The front matter that starts a text, with the empty lines after it. */
function frontWithLines(text: string): string {
  const { end } = frontMatter(text);
  return text.slice(0, end + /^\n*/.exec(text.slice(end))![0].length);
}

/** The blocks of an item that has raw markup which the classification of its compile has a form for. */
function blocksAgain(
  { reading, writing }: HeldReading,
  { name, marked: { text, marks } }: MarkedFile,
  item: string,
  raw: ReadonlyMap<number, string>,
): ItemBlocks | undefined {
  const own = marks.filter((mark) => mark.kind === 'source' && mark.item === item);
  const rawPlaces = own.filter((mark) => mark.kind === 'source' && raw.has(mark.paragraph));
  const first = Math.min(...own.map((mark) => mark.start));
  const end = Math.max(...own.map((mark) => mark.end));
  const front = first < frontMatter(text).end ? frontWithLines(text) : undefined;
  const start = Math.max(first, front?.length ?? 0);
  const classified = classifyFile(reading, name, text, { notesAnywhere: true });
  const isRaw = ({ start: at }: BlockPlace) =>
    rawPlaces.some((place) => place.start <= at && at < place.end);
  const inRaw = classified.constructs.filter(({ place }) => isRaw(place));
  const hasForm = inRaw.some(({ kind, style }) => style.by !== 'raw' && !INLINE.has(kind));
  // A list whose items are raw markup in part would get empty lines around them.
  const staysInList = inRaw.some(({ isItem, style }) => isItem && style.by === 'raw');
  if (!hasForm || staysInList) {
    return undefined;
  }
  const whole = text.slice(start, end);
  const words = whole.trimEnd();
  const rest = text.slice(start + words.length);
  const place = { start, end: start + words.length };
  // The line breaks that the item holds after its words, which a form of its own can write itself.
  const held = text.slice(place.end, end);
  const after = rest.trim() === '' ? rest : held === '' ? undefined : held;
  const { blocks } = classifiedBlocks(text, classified, { place, after, isHeld: true }, writing);
  const above =
    front === undefined ? [] : rawParagraphs(front.slice(first, -1), reading.rawStyle!, writing)!;
  return { item, blocks: [...above, ...blocks] };
}

/** What comes in where no raw markup takes a form. */
const NOTHING: Omit<RawAgain, 'said'> = {
  documents: new Map(),
  items: [],
  styles: [],
  formats: [],
};

/** The model with some documents, styles and formats in it. */
function withTaken(
  model: ScrivenerModel,
  { documents, styles, formats }: Omit<RawAgain, 'items' | 'said'>,
): ScrivenerModel {
  const found = formats.find(({ file }) => file === model.format.file);
  const { markdown, fileType } = model.format;
  return {
    ...model,
    project: { ...model.project, styles },
    documents: documentsWith(model.documents, {
      text: (id, part = 'content') => documents.get(id)?.[part],
    }),
    format: found
      ? { ...compileFormat(found, fileType), ...(markdown && { markdown }) }
      : model.format,
  };
}

/** The items of the files that the project compiles to Markdown of the same meaning. */
async function itemsKept(
  source: RawAgainSource,
  before: readonly MarkedFile[],
  after: ScrivenerModel,
  items: ReadonlySet<string>,
): Promise<RawAgain['items']> {
  const now = new Map(
    (await compileFiles(after, source.field)).files.map(({ name, text }) => [name, text]),
  );
  return before.flatMap(({ name, marked: { text }, items: own = [] }) => {
    const compiled = now.get(name)!;
    const taken = own.filter((item) => items.has(item));
    return same(fileMeaning(name, text), fileMeaning(name, compiled))
      ? taken.map((item) => ({ file: name, item }))
      : [];
  });
}

/**
 * The raw markup of the items that the files come in to, with a form of its own wherever the project
 * has one for it now. An item stays as it is where its file would compile to other Markdown, or where
 * an edit of its text can't be made.
 *
 * @returns What comes in, or none where nothing does.
 */
export async function rawAgain(source: RawAgainSource): Promise<RawAgain | undefined> {
  const { again, set, field } = source;
  const held = again.reading;
  const { rawStyle } = held.reading;
  if (rawStyle === undefined) {
    return undefined;
  }
  const model = set === undefined ? source.model : withSet(source.model, set);
  const { files: named } = await compileFiles(model, field);
  const looked = await itemsToLookAt(model, source, named, rawStyle);
  if (looked.size === 0) {
    return undefined;
  }
  const before = (await markedFiles(model, field)).filter(({ items = [] }) =>
    items.some((item) => looked.has(item)),
  );
  const { byId } = indexBinder(model.project.binder);
  const found = before.flatMap((file) =>
    file.items!.flatMap((item) => {
      const raw = looked.get(item);
      const group = raw && blocksAgain(held, file, item, raw);
      return group ? [{ file: file.name, group }] : [];
    }),
  );
  const [made, typed] = [true, false].map((isMade) =>
    found.filter(({ group }) => madeByIngest(byId.get(group.item)!, source.made) === isMade),
  );
  const said = typed!.map(({ file, group }) => staysRaw(file, byId.get(group.item)!));
  const groups = made!.map(({ group }) => group);
  if (groups.length === 0) {
    return { ...NOTHING, said };
  }
  const forms = await readItems(
    model,
    groups.map(({ item }) => ({ ...byId.get(item)!, children: [] })),
  );
  const checking = checkingModel(model, groups, {
    rawStyle,
    tagStyle: tagStyleOf(model.format),
    model,
  });
  const { edits, formats = [] } = await blockEdits(
    checking,
    forms,
    groups,
    writtenRoles(model, source.roles),
    { looks: new PlainLooks(model.project, model.documents.promises), writing: held.writing },
  );
  const { styles } = checking.project;
  const documents = await withEdits(checking, new Map(), edits);
  const after = withTaken(model, { documents, styles, formats });
  const items = await itemsKept(source, before, after, new Set(documents.keys()));
  return items.length === 0
    ? { ...NOTHING, said }
    : {
        items,
        said: [...items.map(({ file, item }) => nowFormatted(file, byId.get(item)!)), ...said],
        styles,
        formats,
        documents: new Map(
          items.map(({ item }) => [item, { ...documents.get(item), snapshot: UNCOMPILE_SNAPSHOT }]),
        ),
      };
}

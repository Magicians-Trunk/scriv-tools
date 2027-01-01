/** The texts of a change set, before it and after it, with the comments and the lines in them. */
import type { DocumentText } from '../document/document.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { binderIndex } from '../project/held-index.ts';
import type { ChangeSet } from './change-set.ts';
import { documentLines, editLines } from './comment-lines.ts';
import type { CommentLine } from './comment-lines.ts';
import { withNotesApart } from './swapped-notes.ts';
import type { UncompileInput } from './uncompile-input.ts';

/** What the comments of a change set settle by. */
export type Settling = Pick<
  UncompileInput,
  'project' | 'commentAnswers' | 'newTexts' | 'tieAnswers'
>;

/** A line of a text that the change set gives, or that the project has. */
export interface HeldLine extends CommentLine {
  /** What holds it: the binder ID of the item or the new document, or the path of the new file. */
  holder: string;
  /** Which line of the holder it is. */
  line: number;
}

/** A text of the project now, with the file that its changes are in. */
export interface TextBefore {
  item: string;
  file: string;
  document: DocumentText;
  /** Whether the item keeps its text, since the whole item goes to the Trash or out of the compile. */
  isWhole: boolean;
}

/** The texts of a change set, before it and after it. */
export interface CommentTexts {
  before: TextBefore[];
  /** The lines of the texts before, in order. */
  old: HeldLine[];
  /** The lines of the texts after, in order. */
  now: HeldLine[];
  /** The texts after, by the binder ID of the item or the new document. */
  after: Map<string, DocumentText>;
}

/** The items that the person replaces with a new document. */
const replacedItems = ({ tieAnswers = [] }: Settling) =>
  new Set(tieAnswers.flatMap(({ item, fix }) => (fix === 'replace' ? [item] : [])));

/** The fixes of the ties, those that rename an item apart from those that replace one. */
export function pickedTies({ ties }: ChangeSet, input: Settling) {
  const replaced = replacedItems(input);
  return {
    renames: ties.flatMap(({ rename }) => (replaced.has(rename.item) ? [] : [rename])),
    replaces: ties.flatMap(({ rename, replace }) =>
      replaced.has(rename.item) ? [{ item: rename.item, document: replace.document }] : [],
    ),
  };
}

/** The new documents of a change set, with those that take the place of an item. */
const madeDocuments = (set: ChangeSet, input: Settling) => [
  ...set.documents,
  ...pickedTies(set, input).replaces.map(({ document }) => document),
];

/** The items that go whole from a file, by the file. */
const wholeItems = (set: ChangeSet, input: Settling) => [
  ...set.gone.flatMap(({ file, items, noMapBack }) =>
    noMapBack === undefined ? items.map((item) => ({ item, file })) : [],
  ),
  ...set.sections.map(({ file, item }) => ({ file, item })),
  ...pickedTies(set, input).replaces.map(({ item, document }) => ({ item, file: document.file })),
];

/** The lines of a document, as those of its holder. */
const linesIn = (holder: string, document: DocumentText): HeldLine[] =>
  documentLines(document).map((each, line) => ({ ...each, holder, line }));

/** The texts of a change set, before it and after it, without those of the new files. */
export async function commentTexts(set: ChangeSet, input: Settling): Promise<CommentTexts> {
  const { documents } = input.project;
  const changed = [...set.items, ...pickedTies(set, input).renames].flatMap(
    ({ item, file, text }) => (text === undefined ? [] : [{ item, file, document: text.document }]),
  );
  const sources = [
    ...changed.map(({ item, file }) => ({ item, file, isWhole: false })),
    ...wholeItems(set, input).map((each) => ({ ...each, isWhole: true })),
  ];
  const before: TextBefore[] = [];
  for (const source of sources) {
    before.push({ ...source, document: await documents.promises.text(source.item) });
  }
  const made = madeDocuments(set, input).map(({ item, text }) => ({
    item: item.id,
    document: text,
  }));
  const after = withNotesApart(before, [...changed, ...made]);
  return {
    before,
    old: before.flatMap(({ item, document }) => linesIn(item, document)),
    now: after.flatMap(({ item, document }) => linesIn(item, document)),
    after: new Map(after.map(({ item, document }) => [item, document])),
  };
}

/** The lines of the new files that come in, by a trial of the ingest. */
export async function newFileLines(
  { newFiles }: ChangeSet,
  { newTexts }: Settling,
): Promise<HeldLine[]> {
  const found: HeldLine[] = [];
  const comeIn = newFiles.filter(
    ({ noMapBack, unsureLinks }) => noMapBack === undefined && unsureLinks === undefined,
  );
  for (const each of newTexts === undefined ? [] : comeIn) {
    const lines = editLines(await newTexts!([each]));
    found.push(...lines.map((held, line) => ({ ...held, holder: each.file, line })));
  }
  return found;
}

/** How the words of a person name what holds a place: by its title, or by its file. */
export function holderName(
  holder: string,
  set: ChangeSet,
  input: Settling & { project: ScrivenerModel },
): string {
  const made = madeDocuments(set, input).find(({ item }) => item.id === holder)?.item;
  if (made !== undefined) {
    return `the new document "${made.title!}"`;
  }
  const item = binderIndex(input.project.project.binder).byId.get(holder);
  return item === undefined ? holder : `"${item.title || item.id}"`;
}

/** The file of what holds a place: of an item, of a new document, or a new file itself. */
export const holderFile = (holder: string, set: ChangeSet, input: Settling): string =>
  [...set.items, ...pickedTies(set, input).renames].find(({ item }) => item === holder)?.file ??
  madeDocuments(set, input).find(({ item }) => item.id === holder)?.file ??
  holder;

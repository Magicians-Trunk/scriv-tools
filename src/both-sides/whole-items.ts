/**
 * The items whose text an ingest without rules replaces as a whole. The record says which side changed: the
 * file, where its blocks are other ones, and the project, where something wrote the item since. Where both
 * did, or nothing tells, a person says which text the item takes.
 */
import type { EditingModel } from '../edit/editable.ts';
import { UNCOMPILE_SNAPSHOT, withEdits } from '../compile/apply-change-set.ts';
import { sealOf } from '../compile/item-compile.ts';
import type { Ingested } from '../markdown/ingested.ts';
import type { ItemDocumentsChange } from '../project/save-types.ts';
import { adaptiveTitleAsync, indexBinder } from '../project/project.ts';
import { readParagraphs } from '../edit/edit-pieces.ts';
import type { SidesSource, WrittenItem } from './settled-sides.ts';
import { answerTo } from './side-questions.ts';
import type { SideQuestion } from './side-questions.ts';
import { ID_LENGTH } from './sides-asker.ts';
import { textRecord } from './text-parts.ts';
import { isUnsure, isWrittenSince } from './text-records.ts';
import type { TextRecord, TextRecords } from './text-records.ts';

/** What an ingest without rules replaces, and what says which side changed. */
export interface WholeSource extends Pick<SidesSource, 'answers' | 'picksSide'> {
  model: EditingModel;
  ingested: Ingested;
  /** The IDs of the items that the project had before the ingest. */
  before: ReadonlySet<string>;
  /** Gives the text of a file, by its path from the folder. */
  read: (file: string) => Promise<string>;
  /** What the record has. With none, the ingest replaces each text, and names its item. */
  last: TextRecords | undefined;
}

/** What the settle of the items came to. */
export interface WholeSides {
  /** The ingest, without the edits of each item that keeps its text, and with a snapshot of each other. */
  ingested: Ingested;
  /** Each item whose text the ingest replaces. */
  replaced: WrittenItem[];
  questions: SideQuestion[];
  /** The files that the project alone changed an item of. */
  behind: string[];
}

/** Which side takes an item, or why it is a question. */
function takes(
  record: TextRecord | undefined,
  { file, text }: { file: string; text: string },
  item: string,
  isWritten: boolean,
): 'project' | 'file' | SideQuestion['cause'] {
  if (record === undefined || isUnsure(record, item)) {
    return 'unknown';
  }
  if (record.text === textRecord(file, text)) {
    return 'project';
  }
  return isWritten ? 'both' : 'file';
}

/** The text of a document, a paragraph on each line. */
const wordsOf = (paragraphs: ReturnType<typeof readParagraphs>): string =>
  paragraphs
    .map(({ text }) => text.map((piece) => piece.text).join(''))
    .filter((text) => text !== '')
    .join('\n');

/**
 * Settles each item that the project had and whose text the ingest replaces, one after another.
 *
 * @throws Error What stops the read of a file or an item.
 */
export async function settledItems(source: WholeSource): Promise<WholeSides> {
  const { model, ingested, before, read, last, answers = new Map(), picksSide } = source;
  const { project, documents } = model;
  const { byId } = indexBinder(project.binder);
  const after = await withEdits(model, new Map(), ingested.edits);
  const [replaced, questions, behind]: [WrittenItem[], SideQuestion[], string[]] = [[], [], []];
  const kept = new Set<string>();
  const saved = new Map<string, ItemDocumentsChange>(ingested.documents);
  for (const [id, { content }] of after) {
    if (!before.has(id) || content === undefined) {
      continue;
    }
    const was = readParagraphs(project, await documents.promises.text(id));
    const now = readParagraphs(project, content);
    const file = ingested.fileOf!.get(id)!;
    const found = { file, text: await read(file) };
    const item = { id, title: await adaptiveTitleAsync(byId.get(id)!, documents.promises) };
    const record = last?.files[file];
    const isWritten = record !== undefined && isWrittenSince(record, byId.get(id)!, last!.written);
    let side = last === undefined ? 'file' : takes(record, found, id, isWritten);
    if (side !== 'project' && side !== 'file') {
      const texts = { project: wordsOf(was), inFile: wordsOf(now) };
      const seal = sealOf([file, texts.project, texts.inFile, id]).slice(0, ID_LENGTH);
      const sides: SideQuestion['sides'] = ['project', 'file'];
      const question: SideQuestion = { id: seal, file, item, cause: side, ...texts, sides };
      const taken = answerTo(question, answers) ?? (await picksSide?.(question));
      questions.push(taken === undefined ? question : { ...question, taken });
      side = taken ?? 'project';
    } else if (side === 'project') {
      behind.push(file);
    }
    if (side === 'project') {
      kept.add(id);
    } else {
      replaced.push({ file, item });
      saved.set(id, { ...saved.get(id), snapshot: UNCOMPILE_SNAPSHOT });
    }
  }
  const edits = ingested.edits.filter(({ item }) => !kept.has(item));
  return { ingested: { ...ingested, edits, documents: saved }, replaced, questions, behind };
}

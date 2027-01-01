/**
 * The check that a second ingest takes no word out of the project, and adds none twice, that the
 * file did not change. The uncompile maps each change back to an item. Where what it gives does not
 * have the words of the file's own changes, the file's changes stay out, and the result says so.
 */
import * as path from 'pathe';
import type { ChangeSet, UncompiledChange } from '../compile/change-set.ts';
import { readParagraphs } from '../edit/edit-pieces.ts';
import type { EditingModel } from '../edit/editable.ts';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import { findItem, indexBinder } from '../project/project.ts';
import type { CompileFormat } from '../compile/compile-format.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { fencedLanguage } from './fence-languages.ts';
import type { HeldFiles } from './held-files.ts';
import { heldStyle } from './held-styles.ts';
import { styleRoles } from './style-mapping.ts';
import type { StyleRoles } from './style-mapping.ts';
import { wordPlaces } from './text-words.ts';

/** How many times a text holds each word, or how many more times than another does. */
type WordCounts = Map<string, number>;

/** Counts the words of a text, `by` each. */
function count(counts: WordCounts, text: string, by: 1 | -1): void {
  for (const { word } of wordPlaces(text)) {
    counts.set(word, (counts.get(word) ?? 0) + by);
  }
}

/** The words that the project would change otherwise than the file does. */
const otherwise = (project: WordCounts, file: WordCounts): string[] =>
  [...project].flatMap(([word, by]) => {
    const own = file.get(word) ?? 0;
    const isOwn = by === 0 || (by < 0 ? own < 0 && by >= own : own > 0 && by <= own);
    return isOwn ? [] : [word];
  });

/** The words of a text. A note is no part of the text around it. */
const words = (paragraphs: readonly WrittenParagraph[]): string =>
  paragraphs
    .map(({ text }) =>
      text.map((piece) => (piece.note === undefined ? piece.text : ` ${piece.text} `)).join(''),
    )
    .join('\n');

/** The languages that the styles of a text's code blocks hold in their names, once for each block. */
const languagesIn = (paragraphs: readonly WrittenParagraph[], roles: StyleRoles): string =>
  paragraphs
    .filter(({ style }, at) => style !== paragraphs[at - 1]?.style)
    .map(({ style }) => fencedLanguage(heldStyle(style)?.of ?? style, roles) ?? '')
    .join('\n');

/** Whether each of some pieces is in another style than the one before it. */
const startsRun = ({ style }: { style?: string }, at: number, all: readonly { style?: string }[]) =>
  style !== all[at - 1]?.style;

/**
 * The text that the compile writes around each run in a style of a text: a character style, or a
 * paragraph style such as the one of an alert. The name of a code language's style says its text.
 */
function marksIn(
  paragraphs: readonly WrittenParagraph[],
  { styles }: CompileFormat,
  roles: StyleRoles,
): string {
  const around = (names: (string | undefined)[], isCharacter: boolean) =>
    names
      .map((name) => styles.get(name ?? ''))
      .filter((style) => style !== undefined && (style.characterOnly === true) === isCharacter)
      .map((style) => `${style!.prefix}\n${style!.suffix}`);
  const runs = paragraphs.flatMap(({ text }) => text.filter(startsRun).map(({ style }) => style));
  const blocks = paragraphs
    .filter(startsRun)
    .map(({ style }) => style)
    .filter((style) => fencedLanguage(heldStyle(style)?.of ?? style, roles) === undefined);
  return [...around(runs, true), ...around(blocks, false)].join('\n');
}

/** Whether the uncompile refuses a change to the text of this item. */
const refusedIn =
  (item: string) =>
  ({ part, noMapBack }: UncompiledChange): boolean =>
    noMapBack !== undefined && part.kind === 'text' && part.item === item;

/** Whether a file's change set gives the item that holds the front matter alone new text. */
function goesInFront(set: ChangeSet, file: string, front: string | undefined): boolean {
  if (front === undefined) {
    return false;
  }
  // The file differs from its compile, so the uncompile has its changes.
  const { changes } = set.files.find((each) => each.file === file)!;
  return (
    set.items.some((back) => back.text && back.item === front) || changes.some(refusedIn(front))
  );
}

/** A change set without the changes of each file whose words it would change otherwise, and why. */
export async function keepingWords(
  { project, documents, format }: EditingModel & Pick<ScrivenerModel, 'format'>,
  set: ChangeSet,
  {
    changed,
    compiled,
    frontItems,
    texts,
    asWritten,
  }: Pick<HeldFiles, 'changed' | 'compiled' | 'frontItems' | 'texts' | 'asWritten'>,
  root: string,
): Promise<{ set: ChangeSet; left: string[] }> {
  const index = indexBinder(project.binder);
  const roles = styleRoles(project);
  const around = (paragraphs: readonly WrittenParagraph[]) =>
    `${languagesIn(paragraphs, roles)}\n${marksIn(paragraphs, format, roles)}`;
  const left: string[] = [];
  const refused = new Set<string>();
  for (const [file, text] of changed) {
    const name = path.relative(root, file);
    if (goesInFront(set, file, frontItems.get(file))) {
      refused.add(file);
      left.push(
        `${name}: its changes stay out, since new text right after the front matter would go in the item that holds the front matter alone. Add an item for the text after that item.`,
      );
      continue;
    }
    // A file with placeholders counts them as written, as the project holds them, so a word
    // glued to one counts on its own, as it does in the project.
    const written = asWritten.get(file);
    const own: WordCounts = new Map();
    count(own, written === undefined ? text : texts.get(file)!, 1);
    count(own, written ?? compiled.get(file)!, -1);
    const made: WordCounts = new Map();
    const byStyles: WordCounts = new Map();
    for (const { item, title, text: merged } of set.items.filter((back) => back.file === file)) {
      if (title) {
        count(made, title.title ?? '', 1);
        count(made, findItem(index, item).title ?? '', -1);
      }
      if (merged) {
        const now = readParagraphs(project, merged.document);
        const was = readParagraphs(project, await documents.promises.text(item));
        count(made, words(now), 1);
        count(made, words(was), -1);
        count(byStyles, around(now), 1);
        count(byStyles, around(was), -1);
      }
    }
    for (const { item, text: document } of set.documents.filter((each) => each.file === file)) {
      count(made, item.title ?? '', 1);
      const paragraphs = readParagraphs(project, document);
      count(made, words(paragraphs), 1);
      count(byStyles, around(paragraphs), 1);
    }
    // A word goes from the text to a style that writes it, or back, with no change to the file: a
    // language in the name of a code block's style, or the tags around a key.
    const withStyles = new Map(
      [...made].map(([word, by]) => [word, by + (byStyles.get(word) ?? 0)]),
    );
    const stillWrong = new Set(otherwise(withStyles, own));
    const wrong = otherwise(made, own).filter((word) => stillWrong.has(word));
    if (wrong.length > 0) {
      refused.add(file);
      left.push(
        `${name}: its changes stay out, since the project would lose or repeat words that the file did not change: ${wrong.join(', ')}.`,
      );
    }
  }
  const stays = ({ file }: { file: string }) => !refused.has(file);
  // The front matter's own reason stands in for the uncompile's refusal of that item's text.
  const files = set.files.map(({ file, changes }) => {
    const front = frontItems.get(file);
    return {
      file,
      changes:
        front === undefined ? changes : changes.filter((change) => !refusedIn(front)(change)),
    };
  });
  return {
    set: { ...set, files, items: set.items.filter(stays), documents: set.documents.filter(stays) },
    left,
  };
}

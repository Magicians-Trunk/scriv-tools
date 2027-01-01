/**
 * What the project and the files both changed in an item that the project changed otherwise too. The
 * base of an uncompile keeps those changes, and has the rest of the item as last committed.
 */
import type { BinderItem } from '../binder/binder-item.ts';
import type { DocumentReads, DocumentText } from '../document/document.ts';
import { documentEdits, makeEdits } from '../edit/document-edits.ts';
import type { DocumentEdit } from '../edit/editable.ts';
import type { Styles } from '../edit/edit-pieces.ts';
import type { BinderIndex } from '../project/project.ts';
import { marksOf } from '../rtf/mark-index.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import type { CompiledChange, CompiledPart } from './compiled-changes.ts';

/** Some paragraphs of a text in a row, from `first` up to `last`. */
interface Paragraphs {
  first: number;
  last: number;
}

/** Where the text of an item changed, by its paragraphs as last committed. */
interface TextPlaces {
  /** The paragraphs that changed or went. */
  changed: Paragraphs[];
  /** The paragraphs that new ones came before. */
  before: Paragraphs[];
}

/** The changes of the project to one item. */
interface ItemChanges extends TextPlaces {
  /** The kinds of its parts that the files change too. */
  settled: Set<CompiledPart['kind']>;
  /** The kinds of its parts that the project alone changed. */
  own: Set<CompiledPart['kind']>;
}

/** The paragraphs of an edit, or the paragraph that it puts new ones before. None for a comment. */
function placeOf(edit: DocumentEdit): { first: number; count: number } | undefined {
  if ('paragraph' in edit) {
    return { first: edit.paragraph, count: 1 };
  }
  return 'count' in edit ? edit : undefined;
}

const holds = (among: readonly Paragraphs[], paragraph: number) =>
  among.some(({ first, last }) => first <= paragraph && paragraph <= last);

/** Whether an edit is only of paragraphs that the files change too. */
function isIn({ changed, before }: TextPlaces, edit: DocumentEdit): boolean {
  const place = placeOf(edit);
  if (place === undefined) {
    return false;
  }
  const { first, count } = place;
  return count === 0
    ? holds(before, first)
    : Array.from({ length: count }, (_, at) => first + at).every((each) => holds(changed, each));
}

/**
 * The paragraphs that a change can be of. An empty paragraph beside one that came or went can go with
 * it or stay, so each one up to the next words counts.
 */
function paragraphsOf({ was, now, at }: CompiledChange, written: BoundText, item: string) {
  const words = marksOf(written).words.get(item) ?? [];
  const { start, end } = was ?? { start: at!, end: at! };
  const own = words.filter((mark) => mark.start < end && mark.end > start);
  if (was !== undefined && now !== undefined) {
    return own.map(({ paragraph }) => ({ first: paragraph, last: paragraph }));
  }
  const past = words.filter((mark) => mark.start < start && !own.includes(mark));
  const next = words.filter((mark) => mark.start >= end && !own.includes(mark));
  return [
    {
      first: Math.max(-1, ...past.map(({ paragraph }) => paragraph)) + 1,
      last: Math.min(...next.map(({ paragraph }) => paragraph)) - (was === undefined ? 0 : 1),
    },
  ];
}

/** The changes of the project by their items, which tell what the files have of each. */
export class SettledParts {
  readonly #items = new Map<string, ItemChanges>();

  #of(item: string): ItemChanges {
    const found = this.#items.get(item) ?? {
      changed: [],
      before: [],
      settled: new Set(),
      own: new Set(),
    };
    this.#items.set(item, found);
    return found;
  }

  /** Takes in a change of the project alone. */
  addOwn(item: string, kind: CompiledPart['kind']): void {
    this.#of(item).own.add(kind);
  }

  /** Takes in a change that the files have too, to the text that the last commit's compile wrote. */
  addSettled(item: string, change: CompiledChange, written: BoundText): void {
    const { settled, changed, before } = this.#of(item);
    const { part } = change;
    settled.add(part.kind);
    if (part.kind === 'text') {
      const places = change.was === undefined ? before : changed;
      places.push(...paragraphsOf(change, written, item));
    } else if (part.kind === 'footnote') {
      // The definition stands after all the text, and the paragraph that has the marker holds the note.
      const marker = marksOf(written).notes.get(part.marker);
      const holders = marker === undefined ? [] : marksOf(written).of('source').touching(marker);
      changed.push(...holders.map(({ paragraph }) => ({ first: paragraph, last: paragraph })));
    }
  }

  /** Whether the files have a whole part of an item as the project has it. */
  #isWhole(item: string, kind: CompiledPart['kind']): boolean {
    const { settled, own } = this.#of(item);
    return settled.has(kind) && !own.has(kind);
  }

  /** The items that the files have a change of, beside one of the project alone. */
  isShared(items: ReadonlySet<string>): boolean {
    return [...items].some((item) => this.#of(item).settled.size > 0);
  }

  /** The documents of the last commit, with each change that the files have too. */
  documents(styles: Styles, committed: DocumentReads, project: DocumentReads): DocumentReads {
    return {
      synopsis: (id) => (this.#isWhole(id, 'synopsis') ? project : committed).synopsis(id),
      text: async (id, part) => {
        if (part === 'notes') {
          return await (this.#isWhole(id, 'notes') ? project : committed).text(id, part);
        }
        const was = await committed.text(id, part);
        const places = this.#of(id);
        return places.changed.length + places.before.length > 0
          ? await withSettled(styles, was, await project.text(id, part), places)
          : was;
      },
    };
  }

  /** The binder with the title of each item whose title the files have too, where the project holds it. */
  withTitles(binder: readonly BinderItem[], project: BinderIndex['byId']): BinderItem[] {
    return binder.map((item) => ({
      ...item,
      title:
        (this.#isWhole(item.id, 'title') ? project.get(item.id) : undefined)?.title ?? item.title,
      children: this.withTitles(item.children, project),
    }));
  }
}

/** A text as last committed, with the changes to it at some places. */
async function withSettled(
  styles: Styles,
  was: DocumentText,
  now: DocumentText,
  places: TextPlaces,
): Promise<DocumentText> {
  const edits = await documentEdits(styles, was, now);
  const made = structuredClone(was);
  await makeEdits(
    styles,
    made,
    edits.filter((edit) => isIn(places, edit)),
  );
  return made;
}

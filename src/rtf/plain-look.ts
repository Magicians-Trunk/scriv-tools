/**
 * The look of plain text, which Text to Default Formatting puts text back in. It is the formatting
 * new text takes: the project's own while Project Settings' Formatting pane turns on "Use different
 * default formatting for new documents in this project", else the app's. The app's is a Mac
 * preference the project does not hold, so the library takes the nearest plain text in the binder
 * there. With no plain text in the binder, it takes the formatting the project stores, since
 * Scrivener stores the app's look in each project it makes.
 */
import * as path from 'pathe';
import type { DocumentReads, DocumentText } from '../document/document.ts';
import { firstText } from '../edit/edit-pieces.ts';
import { plainNeighbour } from '../edit/plain-neighbour.ts';
import { isThere } from '../project/file-reads.ts';
import { flatten } from '../project/project.ts';
import { PREFERENCES } from '../project/project-files.ts';
import type { Project } from '../project/project.ts';
import { preferencesFile } from '../project/project-settings.ts';
import { withoutLooks } from './font-faces.ts';
import type { CharacterFormat, ParagraphFormat } from './rich-text.ts';
import { newUnread } from '../xml/xml-codec.ts';
import { readXmlAsync } from '../xml/xml.ts';
import type { XmlElement } from '../xml/xml.ts';

/** The look of plain text: a paragraph's formatting and its text's. */
export interface PlainLook {
  /** The paragraph formatting. */
  format: ParagraphFormat;
  /** The character formatting of its text. */
  character: CharacterFormat;
}

/**
 * The look of a document's plain text nearest its start, when it has any. Bold, italic, underline and
 * strike are the words' own, and no part of it.
 */
export function plainLookIn(document: DocumentText): PlainLook | undefined {
  const paragraph = plainNeighbour(document, 0);
  const text = firstText(paragraph?.content ?? []);
  return (
    paragraph &&
    text && {
      format: paragraph.format,
      character: withoutLooks(text.format, document.fonts),
    }
  );
}

/** The path of the settings that hold a project's own formatting. */
export const preferencesPath = (dir: string) => path.join(dir, PREFERENCES);

/** The project's own formatting: whether it overrides the app's, and the look it stores. */
async function projectFormatting({ dir, files }: Pick<Project, 'dir' | 'files'>) {
  const reads = files.promises;
  const file = preferencesPath(dir);
  return (await isThere(reads, file))
    ? formattingIn(await readXmlAsync(file, preferencesFile.name, reads))
    : undefined;
}

/** The formatting that a project's settings hold. */
export function formattingIn(preferences: XmlElement) {
  const read = preferencesFile.read(preferences, newUnread());
  const look = read.textFormat && plainLookIn(read.textFormat);
  return look && { overrides: read.useProjectPreferences === true, look };
}

/**
 * The look of plain text that a project's settings store, if any. It reads no document, so it can
 * differ from the look that the text of an item gives.
 *
 * @param project - The project.
 */
export const storedLook = async (
  project: Pick<Project, 'dir' | 'files'>,
): Promise<PlainLook | undefined> => (await projectFormatting(project))?.look;

/** The binder's items by place, and the places whose text may hold plain text, in order. */
interface Places {
  ids: string[];
  at: Map<string, number>;
  open: number[];
}

/** The index in `open` of the first place at or after `place`. */
function indexFrom(open: readonly number[], place: number): number {
  let [low, high] = [0, open.length];
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (open[middle]! < place) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return low;
}

/** The index in `open` of the place nearest to `place`. Of two as near, the one before wins. */
function nearestIndex(open: readonly number[], place: number): number {
  const after = indexFrom(open, place);
  const [before, next] = [open[after - 1], open[after]];
  const isBefore = before !== undefined && (next === undefined || place - before <= next - place);
  return isBefore ? after - 1 : after;
}

/**
 * The look that plain text takes in each item of a project, for a call that asks for many. It keeps
 * the look of each text that it read, so it reads a text again only once `changed` names its item.
 * So the reads of a call grow with the items, and not with the items times each other.
 */
export class PlainLooks {
  readonly #project: Pick<Project, 'binder' | 'dir' | 'files'>;
  readonly #documents: Pick<DocumentReads, 'text'>;
  /** The look of each text read. `undefined` for one with no plain text. */
  readonly #looks = new Map<string, PlainLook | undefined>();
  #own: { formatting: Awaited<ReturnType<typeof projectFormatting>> } | undefined;
  #places: Places | undefined;

  /**
   * @param project - The project, for its binder and its own formatting.
   * @param documents - Its documents, as promises.
   */
  constructor(
    project: Pick<Project, 'binder' | 'dir' | 'files'>,
    documents: Pick<DocumentReads, 'text'>,
  ) {
    this.#project = project;
    this.#documents = documents;
  }

  /**
   * The look that plain text takes in an item now, from the texts as the documents hold them: the
   * project's own formatting where it overrides the app's, else the nearest plain text in the
   * binder, the item's own first. Scrivener uses the app's own while the override is off. With no
   * plain text in the binder, it is the formatting the project stores, else none. That is the one
   * record of the app's look the project holds.
   *
   * It reads one item's text after another, and none past the first that holds plain text.
   *
   * @param item - The item's ID. One that the binder does not hold is before its first item.
   * @returns A copy of the look, which an edit can put in a text.
   */
  async of(item: string): Promise<PlainLook | undefined> {
    this.#own ??= { formatting: await projectFormatting(this.#project) };
    const { formatting } = this.#own;
    const nearest = formatting?.overrides ? undefined : await this.#nearest(item);
    return structuredClone(nearest ?? formatting?.look);
  }

  /** Says that an item's text changed, so that the next look at it reads it again. */
  changed(item: string): void {
    this.#looks.delete(item);
    const { at, open } = this.#placesNow();
    const place = at.get(item);
    if (place !== undefined && open[indexFrom(open, place)] !== place) {
      open.splice(indexFrom(open, place), 0, place);
    }
  }

  /** Says that the binder changed, so that the next look takes its items' places from it. */
  moved(): void {
    this.#places = undefined;
  }

  /** The look of the nearest text that holds plain text. It closes each place that holds none. */
  async #nearest(item: string): Promise<PlainLook | undefined> {
    const { ids, at, open } = this.#placesNow();
    while (open.length > 0) {
      const index = nearestIndex(open, at.get(item) ?? -1);
      const id = ids[open[index]!]!;
      if (!this.#looks.has(id)) {
        this.#looks.set(id, plainLookIn(await this.#documents.text(id)));
      }
      const look = this.#looks.get(id);
      if (look) {
        return look;
      }
      open.splice(index, 1);
    }
    return undefined;
  }

  /** The places as the binder has them, without those of the texts known to hold no plain text. */
  #placesNow(): Places {
    if (!this.#places) {
      const ids = flatten(this.#project.binder).map(({ id }) => id);
      const mayHold = (id: string) => !this.#looks.has(id) || this.#looks.get(id) !== undefined;
      this.#places = {
        ids,
        at: new Map(ids.map((id, place) => [id, place])),
        open: [...ids.keys()].filter((place) => mayHold(ids[place]!)),
      };
    }
    return this.#places;
  }
}

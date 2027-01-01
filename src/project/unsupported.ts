import { utf8Text } from './files.ts';
import { unreadList } from '../xml/xml-codec.ts';
import type { Unread } from '../xml/xml-codec.ts';
import { NOT_UTF8 } from '../xml/xml.ts';

/** The correction of a stop that no change to the project or its settings gets past. */
export const NO_WAY_PAST = 'No change to the project or its settings gets past this stop';

/** A stop's message: what is not supported, then the change that gets past it, or that none does. */
const stopMessage = (feature: string, correction: string) =>
  `Unsupported: ${feature}. ${correction}`;

/**
 * A project or compile format uses something that the CLI does not implement. The CLI stops and
 * names it, and never approximates a compile. The message ends with the change to the project or
 * its settings that gets past the stop, or says that no change to them gets past it.
 */
export class UnsupportedError extends Error {
  /** What the CLI does not implement, and where it is once `placeIn` names that. */
  #feature: string;
  /** The change to the project or its settings that gets past the stop, as a sentence. */
  readonly #correction: string;

  constructor(feature: string, correction: string) {
    super(stopMessage(feature, correction));
    this.name = 'UnsupportedError';
    this.#feature = feature;
    this.#correction = correction;
  }

  /** What the CLI does not implement, and where it is once `placeIn` names that. */
  get feature(): string {
    return this.#feature;
  }

  /** The change to the project or its settings that gets past the stop, as a sentence. */
  get correction(): string {
    return this.#correction;
  }

  /** The binder ID of the item that the stop is in, where `placeIn` names one. */
  item: string | undefined;

  /**
   * Names where the stop is, such as `in "Title" (ID)`, after what it stops on.
   *
   * @param where - Where it is, in words.
   * @param item - The binder ID of the item that it is in, where it is in one.
   */
  placeIn(where: string, item?: string): void {
    this.#feature = `${this.#feature} ${where}`;
    this.message = stopMessage(this.#feature, this.#correction);
    this.item ??= item;
  }
}

/**
 * Runs a step, and names where it is on a stop that it makes.
 *
 * @param run - The step.
 * @param where - Where the step is, in words, asked only on a stop.
 * @param item - The binder ID of the item that it is in, where it is in one.
 */
export async function namingStops<T>(
  run: () => Promise<T>,
  where: () => string | Promise<string>,
  item?: string,
): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof UnsupportedError) {
      error.placeIn(await where(), item);
    }
    throw error;
  }
}

/** A refusal to write over a file whose bytes are not all UTF-8, which names that file. */
export class NotUtf8Error extends UnsupportedError {
  /** The file, as the refusal names it: its path, or what it is, such as `the styles file`. */
  readonly file: string;

  constructor(file: string) {
    super(`a write of ${file}, which holds ${NOT_UTF8}`, NO_WAY_PAST);
    this.file = file;
  }
}

/** How many of the things a file holds a refusal names, before it counts the rest. */
const NAMED = 5;

/**
 * Refuses to write a file whose read found something that the library does not know. A write from
 * the model would lose it. It names the first five, and counts the rest. For a file whose only
 * unknown is bytes that are not UTF-8, the refusal is a {@link NotUtf8Error}.
 */
export function refuseUnknown(file: string, unread: Unread): void {
  const found = unreadList(unread);
  if (found.length === 1 && found[0] === NOT_UTF8) {
    throw new NotUtf8Error(file);
  }
  if (found.length === 0) {
    return;
  }
  // A damaged file holds too many to read: the first few say what kind of thing is wrong.
  const rest = found.length - NAMED;
  const named = found.slice(0, NAMED).join(', ');
  throw new UnsupportedError(
    `a write of ${file}, which holds ${rest > 0 ? `${named} and ${rest} more` : named}`,
    NO_WAY_PAST,
  );
}

/**
 * Refuses to write over a file whose bytes are not all UTF-8: the text read from them holds U+FFFD
 * where those bytes were, and would not write back as them.
 *
 * @param file - The file's path, as the refusal names it.
 * @param bytes - The bytes it holds now.
 * @throws {@link NotUtf8Error} When a byte is not UTF-8.
 */
export function refuseNotUtf8(file: string, bytes: Uint8Array): void {
  if (!utf8Text(bytes).utf8) {
    throw new NotUtf8Error(file);
  }
}

/** Stops a compile on what a file holds that the library does not know, which could change it. */
export function stopOnUnknown(file: string, { unknown }: Unread): void {
  if (unknown.size > 0) {
    throw new UnsupportedError(`${file} with ${[...unknown].join(', ')}`, NO_WAY_PAST);
  }
}

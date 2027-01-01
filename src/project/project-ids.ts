/**
 * Where a project's new IDs and dates come from. A project made by hand takes random ones, as Scrivener
 * gives. A project that a tool makes again and again from the same source, such as the docs sync's
 * package projects, takes derived ones, so each run writes the same bytes.
 */
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { newId } from './files.ts';

/**
 * Gives a new project an ID.
 *
 * @param of - What the ID is for: the template's own ID that it takes the place of, or the name of
 *   a stamp, such as `identifier`.
 * @returns An ID as Scrivener writes them.
 */
export type IdSource = (of: string) => string;

/** A random ID for each, as Scrivener gives a new project. */
export const randomIds: IdSource = () => newId();

/** Where the IDs and the dates of what is new in a project come from. */
export interface NewFrom {
  /** Gives each new thing its ID. It takes the kind and the name of the thing, such as `item Scene`. */
  ids: IdSource;
  /** The time that new items, snapshots and saves say. */
  now: Date;
  /** The offset from UTC that dates are written in, in minutes east of UTC. */
  offset: number;
}

/** A project's own source of new IDs and dates, where it has one. */
export interface TakesNew {
  /**
   * Where new IDs and dates come from, for a project that a tool makes again and again with the
   * same bytes. Without it, IDs are random, and dates are this machine's time and zone.
   */
  newFrom?: NewFrom;
}

/** The source of a project's new IDs: its own, or random ones. */
export const idsOf = ({ newFrom }: TakesNew): IdSource => newFrom?.ids ?? randomIds;

/** A UUID's bytes, and where its version and its variant are. */
const UUID_BYTES = 16;
const VERSION_BYTE = 6;
const VARIANT_BYTE = 8;
/** The bits of the version byte and the variant byte that the hash keeps. */
const VERSION_KEPT = 0x0f;
const VARIANT_KEPT = 0x3f;
/** The bits that name a UUID derived by its own rule: version 8, and the RFC 9562 variant. */
const VERSION_8 = 0x80;
const VARIANT = 0x80;

/** The five groups of a UUID's 32 hex digits. */
const UUID_GROUPS = /^(.{8})(.{4})(.{4})(.{4})(.{12})$/;

/**
 * IDs derived from a seed: the same seed gives the same ID for the same `of` each time, and
 * another seed gives others. Each is a version 8 UUID, in capitals, from the SHA-256 of the seed
 * and `of`.
 *
 * @param seed - What the project is made from, such as its source section's binder ID.
 */
export function derivedIds(seed: string): IdSource {
  return (of) => {
    const bytes = sha256(utf8ToBytes(`${seed}\n${of}`)).slice(0, UUID_BYTES);
    bytes[VERSION_BYTE] = (bytes[VERSION_BYTE]! & VERSION_KEPT) | VERSION_8;
    bytes[VARIANT_BYTE] = (bytes[VARIANT_BYTE]! & VARIANT_KEPT) | VARIANT;
    return bytesToHex(bytes).toUpperCase().replace(UUID_GROUPS, '$1-$2-$3-$4-$5');
  };
}

/**
 * An ID for something new that is the same each time for the same seed. So what two changes add from
 * one seed, such as a style for a language's code from its name, is one thing.
 *
 * @param seed - What tells it apart.
 * @param held - The IDs that others have. It takes none of those.
 */
export function freeId(seed: string, held: ReadonlySet<string>): string {
  const idOf = derivedIds(seed);
  let time = 0;
  while (held.has(idOf(`${time}`))) {
    time += 1;
  }
  return idOf(`${time}`);
}

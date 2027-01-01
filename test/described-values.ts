/**
 * Values as a description holds them: JSON that says only what differs from a value that code makes,
 * and each text as its paragraphs and runs, with each look listed once.
 */
import { documentRichText, readDocumentText } from '../src/document/document.ts';
import type { DocumentText } from '../src/document/document.ts';
import type { RichDocument, Run } from '../src/rtf/rich-text.ts';
import { writeRichText } from '../src/rtf/rich-text-writer.ts';

/** A value of a description. */
export type Json = string | number | boolean | null | Json[] | { [key: string]: Json };
type JsonObject = Record<string, Json>;

/** What marks a text, bytes, a changed value and a list by name in a description. */
const TEXT = '$text';
const BYTES = '$bytes';
const LEFT_OUT = '$leftOut';
const NAMED = '$named';

/** A value as the type that its writer in this file gave it, which JSON does not say. */
// oxlint-disable-next-line typescript/no-unnecessary-type-parameters -- the caller names the type.
export const heldAs = <Value>(value: unknown): Value =>
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the same file writes what it reads here.
  value as Value;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = (value: Record<string, unknown>): value is DocumentText & Record<string, unknown> =>
  'paragraphs' in value && 'fonts' in value && 'source' in value;
const same = (one: Json | undefined, other: Json | undefined) =>
  JSON.stringify(one) === JSON.stringify(other);

/** The looks of a description's texts, each once, by the place that its paragraphs and runs name. */
export class Looks {
  readonly list: Json[];
  readonly #places = new Map<string, number>();

  constructor(list: Json[] = []) {
    this.list = list;
  }

  placeOf(look: unknown): number {
    const json = plainJson(look, this);
    const key = JSON.stringify(json);
    if (!this.#places.has(key)) {
      this.#places.set(key, this.list.push(json) - 1);
    }
    return this.#places.get(key)!;
  }

  at(place: number): object {
    return heldAs(valueOf(this.list[place]!, this));
  }
}

/** A run: its text, the place of its look, and that of what else it holds. */
type DescribedRun = [text: string, look: number, others?: number];
/** A paragraph: the places of its look and its end, its runs, and the place of what else it holds. */
type DescribedParagraph = [look: number, end: number, runs: DescribedRun[], others?: number];
/** A text: the place of its settings, tables and lists, and its paragraphs. */
type DescribedText = [document: number, ...paragraphs: DescribedParagraph[]];

const holdsAny = (value: object) => Object.keys(value).length > 0;

/** A text as its description, whose looks go in `looks`. */
function describeText(document: DocumentText, looks: Looks): DescribedText {
  const run = ({ text, format, ...others }: Run): DescribedRun => [
    text,
    looks.placeOf(format),
    ...(holdsAny(others) ? ([looks.placeOf(others)] as const) : ([] as const)),
  ];
  const { paragraphs, ...rich } = documentRichText(document);
  return [
    looks.placeOf(rich),
    ...paragraphs.map(({ format, content, end, ...others }): DescribedParagraph => [
      looks.placeOf(format),
      looks.placeOf(end),
      content.map(run),
      ...(holdsAny(others) ? ([looks.placeOf(others)] as const) : ([] as const)),
    ]),
  ];
}

/** The text of a description, read from the RTF that the library writes for it. */
function textOf([document, ...paragraphs]: DescribedText, looks: Looks): DocumentText {
  const run = ([text, look, others]: DescribedRun): Run => ({
    text,
    format: looks.at(look),
    ...(others === undefined ? {} : looks.at(others)),
  });
  const rich = {
    ...looks.at(document),
    paragraphs: paragraphs.map(([look, end, runs, others]) => ({
      format: looks.at(look),
      content: runs.map(run),
      end: looks.at(end),
      ...(others === undefined ? {} : looks.at(others)),
    })),
  };
  return readDocumentText(writeRichText(heldAs<RichDocument>(rich)));
}

/** A value as JSON, with each text described and bytes in base 64. */
function plainJson(value: unknown, looks: Looks): Json {
  if (value instanceof Uint8Array) {
    return { [BYTES]: Buffer.from(value).toString('base64') };
  }
  if (Array.isArray(value)) {
    return value.map((each) => plainJson(each, looks));
  }
  if (!isObject(value)) {
    return heldAs(value);
  }
  if (isText(value)) {
    const { styleIds } = value;
    return {
      [TEXT]: heldAs(describeText(value, looks)),
      ...(styleIds.length > 0 ? { styleIds } : {}),
    };
  }
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, each]) => each !== undefined)
      .map(([key, each]) => [key, plainJson(each, looks)]),
  );
}

/** The value of plain JSON. */
function valueOf(json: Json, looks: Looks): unknown {
  if (Array.isArray(json)) {
    return json.map((each) => valueOf(each, looks));
  }
  if (!isObject(json)) {
    return json;
  }
  if (TEXT in json) {
    const text = textOf(heldAs<DescribedText>(json[TEXT]), looks);
    return { ...text, styleIds: heldAs<string[]>(json['styleIds'] ?? []) };
  }
  if (BYTES in json) {
    return new Uint8Array(Buffer.from(heldAs<string>(json[BYTES]), 'base64'));
  }
  return Object.fromEntries(Object.entries(json).map(([key, each]) => [key, valueOf(each, looks)]));
}

const nameOf = (value: Json) =>
  isObject(value) ? heldAs<string | undefined>(value['name']) : undefined;
const areNamed = (values: Json[]) =>
  new Set(values.map(nameOf)).size === values.length &&
  !values.some((each) => nameOf(each) === undefined);

/** What sets a value apart from another, both as JSON. */
function changesOf(base: Json | undefined, value: Json): Json {
  if (Array.isArray(base) && Array.isArray(value) && areNamed(value) && areNamed(base)) {
    const byName = new Map(base.map((each) => [nameOf(each)!, each]));
    return {
      [NAMED]: value.map((each) => {
        const name = nameOf(each)!;
        const was = byName.get(name);
        return same(was, each) ? name : [name, was === undefined ? each : changesOf(was, each)];
      }),
    };
  }
  if (!isObject(base) || !isObject(value) || TEXT in value) {
    return value;
  }
  const was = heldAs<JsonObject>(base);
  const leftOut = Object.keys(was).filter((key) => !(key in value));
  return {
    ...Object.fromEntries(
      Object.entries(heldAs<JsonObject>(value))
        .filter(([key, each]) => !same(was[key], each))
        .map(([key, each]) => [key, changesOf(was[key], each)]),
    ),
    ...(leftOut.length > 0 ? { [LEFT_OUT]: leftOut } : {}),
  };
}

/** A value with the changes of a description, both as JSON. */
function withChanges(base: Json | undefined, changes: Json): Json {
  if (!isObject(changes)) {
    return changes;
  }
  if (NAMED in changes) {
    const byName = new Map(heldAs<Json[]>(base).map((each) => [nameOf(each)!, each]));
    return heldAs<(string | [string, Json])[]>(changes[NAMED]).map((each) =>
      typeof each === 'string' ? byName.get(each)! : withChanges(byName.get(each[0]), each[1]),
    );
  }
  if (!isObject(base) || TEXT in changes) {
    return changes;
  }
  const { [LEFT_OUT]: leftOut = [], ...changed } = changes;
  const was = heldAs<JsonObject>(base);
  const kept = Object.entries(was).filter(([key]) => !heldAs<string[]>(leftOut).includes(key));
  return Object.fromEntries([
    ...kept,
    ...Object.entries(changed).map(([key, each]) => [key, withChanges(was[key], each)]),
  ]);
}

/** What sets a value apart from one that code makes. The looks of its texts go in `looks`. */
export const describeValue = <Value>(base: Value, value: Value, looks: Looks): Json =>
  changesOf(plainJson(base, looks), plainJson(value, looks));

/** The value of a description, from the one that code makes. */
export const describedValue = <Value>(base: Value, changes: Json, looks: Looks): Value =>
  heldAs(valueOf(withChanges(plainJson(base, looks), changes), looks));

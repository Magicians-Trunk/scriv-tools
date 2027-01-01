/**
 * The shape of an element: the schema of what it can hold, by the codec that reads it.
 */
import type { Codec, Field } from './xml-codec.ts';

/** What an element can hold, by the codec that reads it: the schema of one element of a file. */
export interface ElementShape {
  /** The element's name, or `*` for one that takes the name of what it holds. */
  name: string;
  /** The names of its attributes. */
  attributes: readonly string[];
  /** The elements it can hold. */
  children: readonly ElementShape[];
  /** Whether its codec reads its own text. */
  text?: true;
}

/** The name in a shape of an element that takes the name of what it holds. */
export const ANY_NAME = '*';

/** What an element can hold, by its codec, or its name alone when the codec does not say. */
export const shapeOf = ({
  name,
  shape = { name, attributes: [], children: [] },
}: Pick<Codec<never>, 'name' | 'shape'>): ElementShape => shape;

/** What an element holds, by the fields of its codec. */
export const elementShape = (
  name: string,
  attributes: ReadonlySet<string>,
  fields: readonly Field<unknown>[],
): ElementShape => ({
  name,
  attributes: [...attributes],
  children: fields.flatMap((field) => field.shapes ?? []),
  ...(fields.some((field) => field.readsText) ? { text: true as const } : {}),
});

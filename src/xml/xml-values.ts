/** The kinds of value that settings hold besides text, numbers and Yes or No. */
import { decimal, mapField, optionalAttribute, optionalTextChild, yesNo } from './xml-codec.ts';
import type { Field, Value } from './xml-codec.ts';

/**
 * A child element that Scrivener writes only where its value is not the one given, such as the
 * `<EndnotesTitle>` of a format, which is not there for an empty title. No element reads as that
 * value, and a write leaves the element out for it, as Scrivener's save does. So a round trip with
 * Scrivener leaves the file as it was. A write keeps the element where the file gave it an attribute
 * that the model does not read.
 */
export function childUnless<T extends string | number | boolean>(
  name: string,
  value: Value<T>,
  unless: T,
  cdata = false,
): Field<T> {
  const child = optionalTextChild(name, value, cdata);
  return {
    ...child,
    optional: false,
    marked: undefined,
    read: (...from) => child.read(...from) ?? unless,
    write: (written, node, marked) =>
      child.write(written === unless && !marked?.includes(name) ? undefined : written, node),
  };
}

/** A child element with only `Yes` in it, which Scrivener writes only for Yes, such as `<IncludeInCompile>`. */
export const yesOnlyChild = (name: string): Field<boolean> => childUnless(name, yesNo, false);

/**
 * An attribute that Scrivener writes only for Yes, such as the `Generate` of the table of contents.
 * A write leaves it out for false, as {@link yesOnlyChild} does for an element.
 */
export function yesOnlyAttribute(name: string): Field<boolean> {
  return mapField(
    optionalAttribute(name, yesNo),
    (value) => value === true,
    (value) => (value ? true : undefined),
  );
}

/** The values besides `No` that a file can hold for a setting that is off. */
const OFF = ['', 'Off', '0'] as const satisfies readonly Switch[];

/**
 * A setting that is on or off. An empty text, `Off` and `0` are off too, and a write keeps each as the
 * file holds it.
 */
export type Switch = boolean | '' | 'Off' | '0';

/**
 * `Yes` or `No`, where an empty element, `Off` and `0` are off too, and stay as they are in the file.
 * Another value goes to `unread`, as `yesNo` has it.
 */
export const onOff: Value<Switch> = {
  read: (raw, unread, place) => OFF.find((off) => off === raw) ?? yesNo.read(raw, unread, place),
  write: (value) => (typeof value === 'string' ? value : yesNo.write(value)),
};

/**
 * One of the values the library knows. The codec adds another to `unread` and reads it as
 * `fallback`, so that the library can still read the project, though not write it.
 */
export function oneOf<T extends string>(what: string, known: readonly T[], fallback: T): Value<T> {
  return {
    read: (raw, unread) => {
      const found = known.find((candidate) => candidate === raw);
      if (found !== undefined) {
        return found;
      }
      unread.unknown.add(`the ${what} ${raw}`);
      return fallback;
    },
    write: (value) => value,
  };
}

/** Values written one after another, with `separator` between them. */
export function listOf<T>(value: Value<T>, separator: string): Value<T[]> {
  return {
    read: (raw, unread, place) =>
      raw === '' ? [] : raw.split(separator).map((part) => value.read(part, unread, place)),
    write: (values) => values.map(value.write).join(separator),
  };
}

/** A colour as Scrivener writes one: red, green and blue, each from 0 to 1. */
export const color = listOf(decimal, ' ');

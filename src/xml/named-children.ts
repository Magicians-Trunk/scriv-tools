/** Child elements named for what they hold, read and written as a record by their names. */
import { childNames, children as childElements } from './xml.ts';
import { addChild, element } from './xml-codec.ts';
import { ANY_NAME, shapeOf } from './xml-shape.ts';
import type { Codec, Field } from './xml-codec.ts';

/**
 * Child elements named for what they hold, such as a compile setting for each file type, by name,
 * in order.
 */
export function byName<T>(codec: (name: string) => Codec<T>): Field<Record<string, T>> {
  return {
    attributes: [],
    children: [],
    shapes: [shapeOf(codec(ANY_NAME))],
    anyChild: true,
    read: (parent, unread, owner) =>
      Object.fromEntries(
        childNames(parent).map((name) => {
          const [first, ...more] = childElements(parent, name);
          if (more.length > 0) {
            unread.unknown.add(`more than one ${name} element in ${owner}`);
          }
          return [name, codec(name).read(first!, unread)];
        }),
      ),
    write: (values, node) => {
      for (const [name, value] of Object.entries(values)) {
        addChild(node, codec(name).write(value));
      }
    },
  };
}

/** An element that holds only children named for what they hold, as a record by name. */
export function namedChildren<T>(
  name: string,
  codec: (child: string) => Codec<T>,
): Codec<Record<string, T>> {
  const wrapper = element<{ entries: Record<string, T> }>(name, { entries: byName(codec) });
  return {
    name,
    shape: wrapper.shape,
    read: (found, unread) => wrapper.read(found, unread).entries,
    write: (entries) => wrapper.write({ entries }),
  };
}

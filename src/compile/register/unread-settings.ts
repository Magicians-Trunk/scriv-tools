/**
 * The settings that a file holds, that its model keeps, and that the model does not read. Each that
 * the register holds has no effect, and passes. One that the register does not hold stops the compile.
 */
import { NO_WAY_PAST, UnsupportedError } from '../../project/unsupported.ts';
import type { XmlNode } from '../../xml/xml-codec.ts';
import { ANY_NAME } from '../../xml/xml-shape.ts';
import type { ElementShape } from '../../xml/xml-shape.ts';
import { SETTINGS } from './register.ts';

/** What ends a path that takes in all that its element holds. */
export const ALL_INSIDE = '/**';

/** The path of each setting that a file's schema keeps and does not read. */
const UNREAD = new Set([...SETTINGS.values()].flatMap(({ unread = [] }) => unread));

/** The paths of the elements that each take in all that they hold, by the state of their entries. */
const INSIDE = Map.groupBy(
  [...SETTINGS.values()].flatMap(({ at = [], state }) =>
    at
      .filter((path) => path.endsWith(ALL_INSIDE))
      .map((path) => ({ path: path.slice(0, -ALL_INSIDE.length), is: state.is })),
  ),
  ({ path }) => path,
);

/** The paths of the elements where nothing has an effect, whatever they hold. */
const NO_EFFECT_INSIDE = [...INSIDE]
  .filter(([, entries]) => entries.every(({ is }) => is === 'no effect'))
  .map(([path]) => path);

/** An attribute or element that a file holds and its schema does not read. */
interface UnreadSetting {
  /** The attribute or element, in words, such as `the Foo attribute of Bar`. */
  words: string;
  /** Its path. */
  at: string;
}

/** The elements that an element holds. */
const elementsOf = ({ content }: XmlNode): XmlNode[] =>
  Array.isArray(content) ? content.filter((child) => 'name' in child) : [];

/**
 * What an element holds that its shape does not name. What an unread element holds belongs to it.
 *
 * @yields Each attribute and element, in the order of the file.
 */
function* unreadIn(node: XmlNode, at: string, shape: ElementShape): Generator<UnreadSetting> {
  for (const [name] of node.attributes) {
    if (!shape.attributes.includes(name)) {
      yield { words: `the ${name} attribute of ${node.name}`, at: `${at}@${name}` };
    }
  }
  for (const child of elementsOf(node)) {
    const read = shape.children.find(({ name }) => name === child.name || name === ANY_NAME);
    if (read) {
      yield* unreadIn(child, `${at}/${read.name}`, read);
    } else {
      yield { words: `a ${child.name} element in ${node.name}`, at: `${at}/${child.name}` };
    }
  }
}

/** Whether the path is one that the register says has no effect, or inside an element where nothing has. */
const hasNoEffect = (at: string) =>
  UNREAD.has(at) ||
  NO_EFFECT_INSIDE.some((inside) => at.startsWith(`${inside}/`) || at.startsWith(`${inside}@`));

/**
 * Stops the compile on what a file holds that its schema keeps and does not read, but for what the
 * register says has no effect.
 *
 * @param file - The file, as the stop names it.
 * @param node - The file, as its model writes it.
 * @param shape - The file's schema.
 * @throws {@link UnsupportedError} When there is one.
 */
export function stopOnUnreadSettings(file: string, node: XmlNode, shape: ElementShape): void {
  const stopping = [...unreadIn(node, shape.name, shape)].filter(({ at }) => !hasNoEffect(at));
  if (stopping.length > 0) {
    const words = stopping.map((unread) => unread.words).join(', ');
    throw new UnsupportedError(`${file} with ${words}`, NO_WAY_PAST);
  }
}

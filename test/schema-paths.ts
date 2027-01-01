/**
 * Which settings of a file's schema the register has: each attribute, and each element that holds no
 * other element. An element that holds others is there for them, and needs no entry of its own.
 */
import type { ElementShape } from '../src/xml/xml-shape.ts';
import { SETTINGS } from '../src/compile/register/register.ts';
import { ALL_INSIDE } from '../src/compile/register/unread-settings.ts';

/** Every path of a schema: each element and attribute, with whether it holds a value. */
interface SchemaPath {
  /** The path, as an entry of the register has it. */
  at: string;
  /** Whether it is a setting: an attribute, an element whose text the codec reads, or a bare one. */
  holdsValue: boolean;
}

/**
 * Every path of a schema, in its order.
 *
 * @yields Each element and attribute, each element before what it holds.
 */
export function* schemaPaths(shape: ElementShape, above = ''): Generator<SchemaPath> {
  const at = above + shape.name;
  const bare = shape.children.length === 0 && shape.attributes.length === 0;
  yield { at, holdsValue: shape.text === true || bare };
  for (const name of shape.attributes) {
    yield { at: `${at}@${name}`, holdsValue: true };
  }
  for (const child of shape.children) {
    yield* schemaPaths(child, `${at}/`);
  }
}

/** Each path that the register has in what the schemas read. */
const ENTERED = [...SETTINGS.values()].flatMap(({ at = [] }) => at);

/** Whether a path is one of the register's, or is inside one that takes in all that it holds. */
const isEntered = (at: string): boolean =>
  ENTERED.some((path) => {
    const inside = path.endsWith(ALL_INSIDE) ? path.slice(0, -ALL_INSIDE.length) : undefined;
    return (
      at === path ||
      (inside !== undefined &&
        (at === inside || (/^[/@]/.test(at.slice(inside.length)) && at.startsWith(inside))))
    );
  });

/**
 * The settings of a schema that the register has no entry for.
 *
 * @param shape - The schema.
 * @returns The path of each.
 */
export const missingSettings = (shape: ElementShape): string[] =>
  [...schemaPaths(shape)]
    .filter(({ at, holdsValue }) => holdsValue && !isEntered(at))
    .map(({ at }) => at);

/**
 * The paths of the register that no schema reads.
 *
 * @param shapes - The schemas.
 * @returns Each path.
 */
export function strayPaths(shapes: readonly ElementShape[]): string[] {
  const known = new Set(shapes.flatMap((shape) => [...schemaPaths(shape)].map(({ at }) => at)));
  return ENTERED.filter(
    (path) => !known.has(path.endsWith(ALL_INSIDE) ? path.slice(0, -ALL_INSIDE.length) : path),
  );
}

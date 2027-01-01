/**
 * The write of an XML file that changes only what differs from the text it was read from. Every
 * element that is as it was keeps its bytes: its quotes, its CDATA, its empty pair of tags, its
 * indent and its place among the others.
 */
import type { XmlComment, XmlNode } from './xml-codec.ts';
import { lineBreakOf, openTag, xmlSpans } from './xml-spans.ts';
import type { XmlSpan } from './xml-spans.ts';
import { indentOf, writeNode } from './xml-write.ts';

/** An element or a comment that a file holds. */
type Held = XmlNode | XmlComment;

/** A child in the text, and what the model wrote for it when it read that text. */
interface Slot {
  span: XmlSpan;
  /** What the model wrote for it. Missing where the model wrote nothing for it. */
  was?: Held;
  /** Its place among what the model wrote. */
  rank: number;
}

/** The text that a file was read from. */
interface Source {
  text: string;
  lineBreak: string;
}

const COMMENT_OPEN = '<!--';

/** The name of an element, or `''` for a comment, as a span gives it. */
const nameOf = (held: Held): string => ('name' in held ? held.name : '');

/** Whether the library writes two elements or comments the same way. */
const same = (a: Held, b: Held): boolean => writeNode(a, 0) === writeNode(b, 0);

/** What an element holds as a list, which is empty for one that holds text or nothing. */
const listOf = ({ content }: XmlNode): Held[] => (Array.isArray(content) ? content : []);

/** Whether an element or a comment is at a span. Any other markup is part of what is between them. */
const isHeld = ({ text }: Source, { name, start }: XmlSpan): boolean =>
  name !== '' || text.startsWith(COMMENT_OPEN, start);

/** Each child in the text, with what the model wrote for it: the children of one name go in order. */
function slotsOf(source: Source, span: XmlSpan, was: XmlNode): Slot[] {
  const written = [...listOf(was).entries()];
  const slots: Slot[] = [];
  for (const child of span.children.filter((each) => isHeld(source, each))) {
    const at = written.findIndex(([, held]) => nameOf(held) === child.name);
    const [found] = at === -1 ? [] : written.splice(at, 1);
    slots.push(found ? { span: child, rank: found[0], was: found[1] } : { span: child, rank: -1 });
  }
  return slots;
}

/** The ID attribute of an element, by which a list's elements differ. */
const idOf = (held: Held): string | undefined =>
  'name' in held ? held.attributes.find(([name]) => name === 'ID')?.[1] : undefined;

/** Whether two elements have one name and one ID. */
const sameId = (a: Held, b: Held): boolean =>
  nameOf(a) === nameOf(b) && idOf(a) !== undefined && idOf(a) === idOf(b);

/** How a child to write finds its place in the text, the surest way first. */
const WAYS: readonly ((slot: Slot, held: Held) => boolean)[] = [
  ({ was }, held) => was !== undefined && same(was, held),
  ({ was }, held) => was !== undefined && sameId(was, held),
  ({ span }, held) => span.name === nameOf(held),
];

/** The child in the text that each child to write takes the place of, where there is one. */
function placesOf(slots: Slot[], now: Held[]): Map<Held, Slot> {
  const places = new Map<Held, Slot>();
  const free = new Set(slots);
  for (const fits of WAYS) {
    for (const held of now.filter((each) => !places.has(each))) {
      const slot = [...free].find((each) => fits(each, held));
      if (slot) {
        places.set(held, slot);
        free.delete(slot);
      }
    }
  }
  return places;
}

/** The longest run of slots whose order is the order that the model wrote them in. */
function inOrder(slots: Slot[]): Set<Slot> {
  const runs: Slot[][] = [];
  for (const slot of slots) {
    const before = runs
      .filter((run) => run.at(-1)!.rank < slot.rank)
      .reduce<Slot[]>((longest, run) => (run.length > longest.length ? run : longest), []);
    runs.push([...before, slot]);
  }
  return new Set(runs.reduce((longest, run) => (run.length > longest.length ? run : longest), []));
}

/** An element or comment as it goes in the text, with no indent before it. */
function respelled(source: Source, slot: Slot | undefined, now: Held, depth: number): string {
  if (slot?.was === undefined || !('name' in slot.was) || !('name' in now)) {
    return writeNode(now, depth, source.lineBreak).slice(indentOf(depth).length);
  }
  return elementOver(source, slot.span, slot.was, now, depth);
}

/** What goes between an element's tags when its children change, from the text's own children. */
function childrenOver(
  source: Source,
  span: XmlSpan,
  slots: Slot[],
  now: Held[],
  depth: number,
): string {
  const { text, lineBreak } = source;
  const places = placesOf(slots, now);
  const taken = now.flatMap((held) => places.get(held) ?? []);
  // A child that the model wrote nothing for has no order to keep, so it stays where it is.
  const stays = inOrder(taken.filter(({ was }) => was !== undefined));
  const [first] = slots;
  const lead = text.slice(span.open, first!.span.start).includes('\n')
    ? lineBreak + indentOf(depth)
    : '';
  const written = new Map<Slot, string>();
  const added = new Map<Slot | undefined, string[]>();
  let after: Slot | undefined;
  for (const held of now) {
    const slot = places.get(held);
    const spelled = respelled(source, slot, held, depth);
    if (slot && (slot.was === undefined || stays.has(slot))) {
      written.set(slot, spelled);
      after = slot;
    } else {
      added.set(after, [...(added.get(after) ?? []), lead + spelled]);
    }
  }
  const out = [...(added.get(undefined) ?? [])];
  let from = span.open;
  for (const slot of slots) {
    const { start, end } = slot.span;
    const spelled = written.get(slot);
    if (spelled !== undefined) {
      out.push(text.slice(from, start), spelled);
    } else if (slot.was === undefined) {
      out.push(text.slice(from, end));
    }
    out.push(...(added.get(slot) ?? []));
    from = end;
  }
  return [...out, text.slice(from, span.close)].join('');
}

/** An element's open tag as the library writes it, without its `>`. */
const openOf = ({ name, attributes }: XmlNode): string =>
  writeNode({ name, attributes }, 0).slice(0, -'/>'.length);

/** An element as it goes over the one that the text holds at a span. */
function elementOver(
  source: Source,
  span: XmlSpan,
  was: XmlNode,
  now: XmlNode,
  depth: number,
): string {
  const { text } = source;
  if (same(was, now)) {
    return text.slice(span.start, span.end);
  }
  const bare = { ...now, attributes: [] };
  const held = openTag(text, span);
  const tag = openOf(was) === openOf(now) ? held : openOf(now);
  if (same({ ...was, attributes: [] }, bare)) {
    return tag + text.slice(span.start + held.length, span.end);
  }
  const slots = slotsOf(source, span, was);
  const children = listOf(now);
  if (slots.length === 0 || children.length === 0) {
    const opened = indentOf(depth).length + `<${now.name}`.length;
    return tag + writeNode(bare, depth, source.lineBreak).slice(opened);
  }
  return `${tag}>${childrenOver(source, span, slots, children, depth + 1)}${text.slice(span.close, span.end)}`;
}

/**
 * An XML file's text with a change laid over it. Only the lines of what differs between `was` and
 * `now` change.
 *
 * @param text - The text that the file was read from.
 * @param was - The root element as its model writes it, read from that text.
 * @param now - The root element to write.
 * @returns The text to write, which is `text` itself when nothing differs.
 */
export function writeXmlOver(text: string, was: XmlNode, now: XmlNode): string {
  const root = xmlSpans(text).find(({ name }) => name === now.name)!;
  const source = { text, lineBreak: lineBreakOf(text) };
  return text.slice(0, root.start) + elementOver(source, root, was, now, 0) + text.slice(root.end);
}

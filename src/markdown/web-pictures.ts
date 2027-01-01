/**
 * Pictures on other sites at Markdown's edge. Scrivener links a picture only to a file or to an
 * item of the binder, so a document holds a picture on the web as the words that name it. An
 * example is `![A chart](https://site.example/a.png)`. The compile writes them as they stand. The
 * reader here gives such a picture as those words, and the writer writes them with no escapes.
 * Nothing asks the site for the picture.
 */
import type { Image, Nodes, Parents, Text } from 'mdast';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { defaultHandlers, toMarkdown } from 'mdast-util-to-markdown';
import type { Info, State } from 'mdast-util-to-markdown';

/** The start of an address on the web, which may leave out its scheme, as `//site.example` does. */
const WEB_ADDRESS = /^(?:https?:)?\/\//i;

/** Whether a picture is on the web, and no file of the computer's. */
export const isWebPicture = ({ url }: Image): boolean => WEB_ADDRESS.test(url);

/** An ampersand that the serialiser escapes, since a letter after it can start a character reference. */
const ESCAPED_AMPERSAND = /\\&/g;

/**
 * A picture on the web as the words that a document holds of it. An address with an ampersand keeps it
 * as a file writes it, where the words then name the same picture.
 */
export function webPictureText(node: Image): string {
  const escaped = toMarkdown({ type: 'paragraph', children: [node] }).trimEnd();
  const words = escaped.replaceAll(ESCAPED_AMPERSAND, '&');
  const [read] = picturesIn(fromMarkdown(words));
  return read?.node.url === node.url && read.node.alt === node.alt ? words : escaped;
}

/** Where a picture stands in a text. */
interface PlacedPicture {
  node: Image;
  start: number;
  end: number;
}

/** The pictures on the web under a node, each where it stands in the text that the parser read. */
function picturesIn(node: Nodes): PlacedPicture[] {
  if (node.type === 'image') {
    const { start, end } = node.position!;
    return isWebPicture(node) ? [{ node, start: start.offset!, end: end.offset! }] : [];
  }
  return 'children' in node ? node.children.flatMap(picturesIn) : [];
}

/** What every picture's words have in them, so that a text with none needs no parser. */
const PICTURE_START = '![';

/**
 * The pictures on the web that a document's text names, as the reader gives their words. Words that
 * name one in another way would read back changed, so they stay words.
 */
function picturesNamed(text: string): PlacedPicture[] {
  if (!text.includes(PICTURE_START)) {
    return [];
  }
  return picturesIn(fromMarkdown(text)).filter(
    ({ node, start, end }) => webPictureText(node) === text.slice(start, end),
  );
}

/** Writes a text node, as the serialiser calls it. */
type WriteText = (node: Text, parent: Parents | undefined, state: State, info: Info) => string;

/**
 * A text handler that writes each picture on the web that the text names as a picture, and the
 * words around it as `write` writes them.
 */
export const webPicturesText =
  (write: WriteText): WriteText =>
  (node, parent, state, info) => {
    const pictures = picturesNamed(node.value);
    if (pictures.length === 0) {
      return write(node, parent, state, info);
    }
    const written: string[] = [];
    const words = (start: number, end: number) => {
      if (start < end) {
        const before = start === 0 ? info.before : ')';
        const after = end === node.value.length ? info.after : '!';
        const value = node.value.slice(start, end);
        written.push(write({ ...node, value }, parent, state, { ...info, before, after }));
      }
    };
    let from = 0;
    for (const { node: picture, start, end } of pictures) {
      words(from, start);
      written.push(defaultHandlers.image(picture, parent, state, info));
      from = end;
    }
    words(from, node.value.length);
    return written.join('');
  };

/**
 * Compiled text read back as the paragraphs that it compiles from, in the format's styles: the
 * text of a change, and each paragraph of the compile with a placeholder.
 */
import { EditError } from '../edit/edit-pieces.ts';
import { writtenPiece } from '../edit/paragraph-cells.ts';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import { readItems, shownOf } from '../markdown/item-forms.ts';
import { bulletLines } from '../markdown/character-runs.ts';
import type { ListLines } from '../markdown/character-runs.ts';
import { levelWritten } from '../markdown/list-levels.ts';
import { markdownParagraphs, readParagraphs } from '../markdown/markdown-form.ts';
import type { IsHidden } from '../markdown/markdown-pieces.ts';
import { OpenTexts } from '../markdown/style-fits.ts';
import { binderIndex } from '../project/held-index.ts';
import { ofKind } from '../rtf/bound-marks.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import { withOwnNotes } from './footnotes-back.ts';
import type { BlockPlace } from './compiled-changes.ts';
import type { RunBack } from './item-back.ts';
import { holdsPlaceholders, readsLike } from './placeholders-back.ts';
import type { Elsewhere, Printed } from './placeholders-back.ts';
import { readingOf } from './linked-notes.ts';
import { linksGone, printedLinks } from './link-runs.ts';
import type { PrintedLink } from './link-runs.ts';
import type { FileLinks } from './page-links.ts';
import { rawItemsBack } from './raw-items-back.ts';
import type { ReadFile, TouchedBlock } from './recompile.ts';
import { styledBlocks } from './styles-back.ts';

/** What tells a list line from a line whose first words are in a style. */
type ListBack = Pick<RunBack, 'styles' | 'roles'>;

/** The marks of a bullet list's items. */
const BULLETS = ['*', '+', '-'];

/** A space at the start of text, which a bullet's mark needs after it. */
const SPACE_FIRST = /^[ \t]/;

/**
 * Whether the compile starts a paragraph as it does a bullet list's item: with the mark that a
 * character style writes before the paragraph's first words, which start with a space.
 */
function startsMarked({ text, list }: WrittenParagraph, { styles, roles }: ListBack): boolean {
  const first = text[0] && writtenPiece(text[0], roles);
  return (
    list === undefined &&
    first !== undefined &&
    SPACE_FIRST.test(first.text) &&
    styles.characters.some(
      ({ style, text: mark }) => style === first.style && BULLETS.includes(mark),
    )
  );
}

/**
 * Which lines that start with a bullet mark are list lines. Each is one, as Markdown reads it, but a
 * line that reads like a paragraph whose first words are in a character style that writes that mark.
 * That line keeps the style, as Map to style of original decides.
 */
function listLines(text: string, shown: readonly WrittenParagraph[], back: ListBack): ListLines {
  const listed = new Set(
    bulletLines(text).filter((rest) => {
      const like = shown.filter((paragraph) => readsLike(readingOf(paragraph), rest));
      return like.length === 0 || like.some((paragraph) => !startsMarked(paragraph, back));
    }),
  );
  return (rest) => listed.has(rest);
}

/** Which notes of a paragraph the compile leaves out, by the options of the Options tab. */
function leftOutBy({ model }: RunBack): IsHidden {
  const { removeAnnotations, removeFootnotes } = model.settings.text;
  return ({ note }) =>
    (note === 'annotation' && removeAnnotations) || (note === 'footnote' && removeFootnotes);
}

/**
 * Compiled text, run back through the text steps, read as paragraphs in the format's styles, as
 * `styledBlocks` reads them, in the place of `shown`. A bullet mark at a line's start is a list's
 * where `listLines` says so.
 *
 * @throws {@link EditError} When the text does not read as Markdown.
 */
export function readBack(
  back: RunBack,
  text: string,
  shown: WrittenParagraph[],
): WrittenParagraph[] {
  const styles = { ...back.styles, rawItems: rawItemsBack(back, shown) };
  const { blocks, problems } = styledBlocks(text, styles, listLines(text, shown, back));
  if (problems.length > 0) {
    throw new EditError(problems[0]!);
  }
  return markdownParagraphs(blocks, shown, back.roles, back.fits, leftOutBy(back), {
    sizes: back.sizes,
    hidesStarts: back.model.format.markdown?.listNumbers !== 'own',
    levels: { written: levelWritten(back.model.project, back.model.format.markdown) },
  });
}

/**
 * What reads a text as the last compile wrote it. A text in it that several styles fit keeps the
 * style of the paragraph that it was.
 */
export const asItWas = (back: RunBack): RunBack => ({
  ...back,
  fits: { ...back.fits, texts: new OpenTexts('') },
});

/** Whether a place in a text is at the start of a line. */
export const startsLine = (text: string, at: number) => at === 0 || text[at - 1] === '\n';

/** Whether a paragraph holds a link to another item. */
const holdsLinks = ({ text }: WrittenParagraph) =>
  text.some(({ link }) => link?.kind === 'document');

/** A paragraph of the compile with placeholders or links, with its item and its place in the compile. */
interface PlacedParagraph extends Printed {
  item: string;
  place: BlockPlace;
}

/** The paragraphs of each compile, with placeholders or links, as the items hold them and as it printed them. */
const PRINTED = new WeakMap<BoundText, Promise<PlacedParagraph[]>>();

/** The paragraphs of the compile with placeholders or links, as their items hold them and as it printed them. */
function printedParagraphs(back: RunBack, marked: BoundText): Promise<PlacedParagraph[]> {
  const known = PRINTED.get(marked);
  if (known !== undefined) {
    return known;
  }
  const found = markedParagraphs(back, marked);
  PRINTED.set(marked, found);
  return found;
}

/** The paragraphs of the compile with placeholders or links, as `printedParagraphs` gives them. */
async function markedParagraphs(back: RunBack, marked: BoundText): Promise<PlacedParagraph[]> {
  const marks = marked.marks.filter(ofKind('source'));
  const ids = new Set(marks.map(({ item }) => item));
  const items = [...binderIndex(back.model.project.binder).byId.values()].filter(({ id }) =>
    ids.has(id),
  );
  // An item comes with the items under it, which come again on their own.
  const reads = new Map((await readItems(back.model, items)).map((read) => [read.item, read]));
  const found: PlacedParagraph[] = [];
  for (const read of reads.values()) {
    const shown = shownOf(read, back.roles);
    const shownAt = new Map(read.read.map(({ paragraph }, at) => [paragraph, at]));
    const own = marks.filter(({ item, paragraph }) => item === read.item && shownAt.has(paragraph));
    for (const mark of own) {
      const held = shown[shownAt.get(mark.paragraph)!]!;
      if (!holdsPlaceholders(held) && !holdsLinks(held)) {
        continue;
      }
      const text = withOwnNotes(marked, marked.text.slice(mark.start, mark.end));
      const { blocks, problems } = styledBlocks(
        text,
        back.styles,
        undefined,
        !startsLine(marked.text, mark.start),
      );
      // A paragraph of the compile that reads as Markdown no paragraph can stand for, such as HTML.
      const printed =
        problems.length === 0
          ? markdownParagraphs(blocks, [held], back.roles, back.fits, leftOutBy(back))
          : [];
      if (printed.length === 1) {
        found.push({ held, printed: printed[0]!, item: read.item, place: mark });
      }
    }
  }
  return found;
}

/**
 * The readings of the paragraphs of a piece of compiled text, as `readingOf` reads each. With
 * `begun`, the piece goes on in a line. Only the words count, so a block that no project keeps has
 * its reading too.
 */
export function readingsOf(back: RunBack, text: string, begun = false): string[] {
  const { blocks } = styledBlocks(text, back.styles, undefined, begun);
  return readParagraphs(blocks, back.roles).map(readingOf);
}

/**
 * How many paragraphs a piece of compiled text reads as, in the place of `shown`, as `readBack` reads
 * it.
 */
export const paragraphCount = (
  back: RunBack,
  text: string,
  shown: readonly WrittenParagraph[],
): number =>
  readParagraphs(styledBlocks(text, back.styles, listLines(text, shown, back)).blocks, back.roles)
    .length;

/**
 * The paragraphs with placeholders of the blocks that changes touched, each with whether its words
 * went from its place: the change took its block out, or put there no paragraph that reads like it.
 */
export async function touchedParagraphs(
  back: RunBack,
  marked: BoundText,
  blocks: readonly TouchedBlock[],
): Promise<Elsewhere[]> {
  const printed = await printedParagraphs(back, marked);
  return printed
    .filter(({ held }) => holdsPlaceholders(held))
    .flatMap((each) => {
      const block = blocks.find(
        ({ was }) => was.start <= each.place.start && each.place.end <= was.end,
      );
      if (block === undefined) {
        return [];
      }
      const words = readingOf(each.printed);
      const stays = readingsOf(back, block.now).some((now) => readsLike(words, now));
      return [{ ...each, went: !stays }];
    });
}

/** The links that went from the blocks that the file's changes touched, as the compile printed them. */
export async function touchedLinks(
  back: RunBack,
  marked: BoundText,
  blocks: readonly TouchedBlock[],
  links: FileLinks,
): Promise<PrintedLink[]> {
  const printed = await printedParagraphs(back, marked);
  return blocks.flatMap(({ was, now }) => {
    const inBlock = printed.filter(({ place }) => was.start <= place.start && place.end <= was.end);
    const old = inBlock.flatMap((each) => printedLinks([each.held], [each.printed], links));
    return old.length === 0
      ? []
      : linksGone(old, readParagraphs(styledBlocks(now, back.styles).blocks, back.roles));
  });
}

/** The readings of what a file's changes wrote, and the styles and the roles that they go by. */
interface WrittenReadings extends Pick<RunBack, 'styles' | 'roles'> {
  readings: string[];
}

/** The readings for each file's list of the texts that its changes wrote, which never changes. */
const readWritten = new WeakMap<readonly string[], WrittenReadings>();

/** The readings of what a file's changes wrote, read once for all the items that they touch. */
function writtenReadings(back: RunBack, written: readonly string[]): string[] {
  const { styles, roles } = back;
  const held = readWritten.get(written);
  if (held?.styles === styles && held.roles === roles) {
    return held.readings;
  }
  const readings = written.flatMap((text) => readingsOf(back, text));
  readWritten.set(written, { styles, roles, readings });
  return readings;
}

/**
 * The paragraphs with placeholders of the blocks that the file's changes touched, as
 * `touchedParagraphs` gives them, and the readings of each paragraph that the changes wrote. With
 * `takes` off, none.
 */
export async function otherPlaces(
  back: RunBack,
  marked: BoundText,
  file: Pick<ReadFile, 'blocks' | 'written'>,
  takes: boolean,
): Promise<{ elsewhere: Elsewhere[]; writ: string[] }> {
  if (!takes) {
    return { elsewhere: [], writ: [] };
  }
  return {
    elsewhere: await touchedParagraphs(back, marked, file.blocks),
    writ: writtenReadings(back, file.written),
  };
}

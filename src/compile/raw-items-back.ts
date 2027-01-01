/** The parts of a list that a project can't hold, read back as the raw markup that an item holds. */
import type { RootContent } from 'mdast';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import { rawStyleOf } from '../markdown/classify-constructs.ts';
import { compileWriting } from '../markdown/compile-writing.ts';
import type { CompileWriting } from '../markdown/compile-writing.ts';
import { heldLoss, rawInList } from '../markdown/held-losses.ts';
import { heldStyle } from '../markdown/held-styles.ts';
import { lostWords } from '../markdown/lost-words.ts';
import { notesIn } from '../markdown/notes-in.ts';
import type { TextBlock } from '../markdown/markdown-tree.ts';
import { looksMarked } from '../markdown/marked-looks.ts';
import { meaningLoss, notesReferredTo } from '../markdown/meaning-kept.ts';
import type { MeaningReading } from '../markdown/meaning-kept.ts';
import { isPlaced } from '../markdown/placed-blocks.ts';
import { indentBefore } from '../markdown/raw-lines.ts';
import { tagStyleOf } from '../markdown/inline-tags.ts';
import { tagPlaces } from '../markdown/tag-places.ts';
import { rawStyleFor } from '../markdown/raw-style.ts';
import type { RawItems, ReadOptions } from '../markdown/read-markdown.ts';
import type { StyleRun } from '../markdown/styled-text.ts';
import { heldPlace, startsInside } from '../markdown/split-lists.ts';
import { spanOf } from '../markdown/typed-places.ts';
import type { BlockPlace } from './compiled-changes.ts';
import { textWithCharacters } from './character-cuts.ts';
import type { RunBack } from './item-back.ts';
import type { StylesBack } from './styles-back.ts';
import { rawBlocksBack, rawStyleIn } from './raw-back.ts';

/** Whether a paragraph is an item of a list, or a block that one holds. */
const isInList = ({ list, style }: WrittenParagraph): boolean =>
  list !== undefined || heldStyle(style) !== undefined;

/** How raw markup reads back: its style, how the compile writes it, and the text of a place. */
interface RawBack {
  style: string;
  writing: CompileWriting;
  textAt: (place: BlockPlace) => string;
}

/** What reads the raw markup in the lists of an item back. */
export interface RawItemsBack extends Pick<RawItems, 'lostIn'> {
  /**
   * A part of a list as raw markup, or none where a project can hold it. `textAt` gives the text of a
   * place of the Markdown, with what the character styles write there.
   */
  blocksOf: (
    node: RootContent,
    markdown: string,
    textAt: (place: BlockPlace) => string,
  ) => TextBlock[] | undefined;
}

/** A part of a list as raw markup, as far in as the ingest puts it. */
function linesBack(
  node: RootContent,
  markdown: string,
  { style, writing, textAt }: RawBack,
): TextBlock[] {
  const { start, end } = spanOf(node);
  const indent = indentBefore(markdown, start);
  const text = rawInList(node, textAt({ start: start - indent, end }), indent, writing.markdown);
  // Its lines stand together, whatever the space of the text beside them.
  return rawBlocksBack(text, style, writing).map((block) => ({ ...block, linesAfter: 0 }));
}

/**
 * What reads the raw markup in the lists of a stretch of an item, by the paragraphs that the item holds
 * there. New raw markup takes the style that an ingest gives it. Where the item holds no list there, only
 * an item that starts with a list reads back so.
 */
export function rawItemsBack(
  { model, roles }: Pick<RunBack, 'model' | 'roles'>,
  held: readonly WrittenParagraph[],
): RawItemsBack {
  const [style = rawStyleOf(model) ?? rawStyleFor(model).style] = held.flatMap(
    (paragraph) => rawStyleIn(model.format, [paragraph]) ?? [],
  );
  const isNew = !held.some(isInList);
  const writing = compileWriting(model);
  // The style for tags holds each tag in a sentence as it is typed.
  const tagsIn = (nodes: readonly RootContent[], body: string) =>
    tagStyleOf(model.format) === undefined ? [] : tagPlaces(body, nodes);
  const meaningOf = (nodes: readonly RootContent[], body: string): MeaningReading => ({
    body,
    roles,
    given: {},
    scripts: writing.scripts,
    escapes: writing.escapes,
    escapesEmphasis: writing.escapesEmphasis,
    looksMarked: looksMarked(model),
    markdown: model.format.markdown,
    writesStruck: model.format.writesStruck === true && !model.settings.text.deleteStruckThrough,
    notes: new Set(notesReferredTo(nodes)),
    typed: tagsIn(nodes, body),
    runs: [],
    ownFrom: undefined,
    quotesByLine: writing.ownLines(roles.quote),
  });
  return {
    lostIn: (nodes, markdown) =>
      isNew
        ? new Map()
        : new Map(
            nodes
              .filter((node) => node.type === 'list')
              .flatMap((list) => lostWords(list, meaningOf(nodes, markdown), notesIn([...nodes]))),
          ),
    blocksOf: (node, markdown, textAt) => {
      if (isNew && !startsInside(node)) {
        return undefined;
      }
      const place = heldPlace(node);
      const isLost =
        place !== undefined &&
        (heldLoss(markdown, { model, roles }, node) !== undefined ||
          !isPlaced(node, new Map(), tagsIn([node], markdown)) ||
          meaningLoss(node, meaningOf([node], markdown)) !== undefined);
      return isLost ? linesBack(node, markdown, { style, writing, textAt }) : undefined;
    },
  };
}

/** What reads text that `withoutCharacters` cut, with the raw parts of a list in it. */
export function readOptions(
  { rawItems, ...styles }: StylesBack,
  cut: string,
  runs: readonly StyleRun[],
): Omit<StylesBack, 'rawItems'> & Pick<ReadOptions, 'rawItems'> {
  if (rawItems === undefined) {
    return styles;
  }
  const textAt = (place: BlockPlace) => textWithCharacters(cut, place, runs, styles.characters);
  return {
    ...styles,
    rawItems: {
      lostIn: rawItems.lostIn,
      blocksOf: (node) => rawItems.blocksOf(node, cut, textAt),
    },
  };
}

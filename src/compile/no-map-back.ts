/**
 * Why a change to a compiled file cannot map back to the project, from the steps of the compile
 * that wrote it, as `stepRunsBack` gives their reasons.
 */
import { alignWords } from '../compare/align.ts';
import { BoundText } from '../rtf/bound-text.ts';
import type { CompiledChange, CompiledPart } from './compiled-changes.ts';
import type { StepToRunBack } from '../steps/runs-back.ts';
import { NoteGoneError } from './footnotes-back.ts';
import type { RunBack } from './item-back.ts';
import { LayoutLossError } from './lossy-layout.ts';
import { newReplacer } from './replacements.ts';
import { innerItemReasons, listReasons } from './list-reasons.ts';
import { pictureReasons } from './picture-reasons.ts';
import { stepReasons } from './step-reasons.ts';
import { tableReasons, marksWritten } from './table-reasons.ts';
import { wordReasons } from './text-reasons.ts';
import { replacementsOf } from './text-steps.ts';
import { REPLACEMENT_STEPS } from './text-steps-back.ts';
import { refusing } from '../markdown/import-check.ts';
import { SeveralStylesError } from '../markdown/style-fits.ts';
import { JoinedCellError } from './table-back.ts';
import { PlaceholderWordsError } from './placeholders-back.ts';
import { UnsureLinkError } from './page-links.ts';
import type { NoMapBack } from './no-map-back-reason.ts';

export type { NoMapBack } from './no-map-back-reason.ts';

/** Why text that the format writes, and no layout, cannot map back, by what gives it. */
const FROM_REASONS = {
  separator: 'separator',
  'document-suffix': 'document-suffix',
  metadata: 'metadata-block',
  'metadata-lost': 'metadata-lost',
  'metadata-moved': 'metadata-moved',
  'metadata-gap': 'metadata-gap',
  'before-sections': 'before-sections',
  footnote: 'footnote-elsewhere',
  'after-footnotes': 'after-footnotes',
} as const satisfies Record<string, NoMapBack['reason']>;

/** Why a change to text that no item gives cannot map back: by what gives it, or the layout. */
export function layoutReasons(part?: Extract<CompiledPart, { kind: 'layout' }>): NoMapBack[] {
  if (part?.subtitle) {
    return [{ reason: 'subtitles' }];
  }
  return [{ reason: part?.from === undefined ? 'layout-text' : FROM_REASONS[part.from] }];
}

/** The words that changes bring, each stretch on its own. */
const broughtWords = ({ text }: BoundText, markdown: string, changes: readonly CompiledChange[]) =>
  changes.flatMap(({ was, now }) => {
    const said = now === undefined ? '' : markdown.slice(now.start, now.end);
    const old = was === undefined ? '' : text.slice(was.start, was.end);
    return alignWords(old, said).map(({ nowStart, nowEnd }) => said.slice(nowStart, nowEnd));
  });

/** Each replacement row that finds words that the changes bring, by its list and place. */
function rowsFinding({ chain, model }: RunBack, words: readonly string[]): NoMapBack[] {
  const replace = newReplacer();
  return REPLACEMENT_STEPS.filter((step) => chain.includes(step)).flatMap((step) =>
    replacementsOf(step, model).flatMap((row, at): NoMapBack[] => {
      const finds = words.some((each) => replace(BoundText.of(each), [row]).text !== each);
      const list = step === 'project-replacements' ? 'project' : 'format';
      return finds ? [{ reason: 'row-finds', list, row: at }] : [];
    }),
  );
}

/**
 * Why changes compile otherwise. A list, a table or text that the compile doesn't write explains
 * all of it. Else it is each replacement row that finds words that they bring, then the steps that
 * change text and cannot run back. `styles` are those of the item's text that the changes touch.
 */
export function textReasons(
  committed: RunBack & { steps: readonly StepToRunBack[] },
  marked: BoundText,
  markdown: string,
  changes: readonly CompiledChange[],
  styles: ReadonlySet<string> = new Set(),
): NoMapBack[] {
  const forms = [
    ...pictureReasons(marked.text, markdown),
    ...listReasons(marked, markdown, changes, committed.model.format.markdown),
    ...innerItemReasons(committed.model, markdown, changes, styles),
    ...tableReasons({ markdown, ...marksWritten(committed.model) }, changes),
    ...wordReasons(
      committed.steps,
      marked,
      markdown,
      changes,
      committed.model.format.markdown?.looksAroundCode === true,
    ),
  ];
  if (forms.length > 0) {
    return forms;
  }
  const words = broughtWords(marked, markdown, changes);
  return [
    { reason: 'compiles-otherwise' },
    ...rowsFinding(committed, words),
    ...stepReasons(committed, { styles, words }),
  ];
}

/**
 * What `make` gives, or why the text that it runs back cannot map back: the styles that fit text
 * where none wins, or why the item's text refuses the change, as `item import` refuses it.
 */
export async function orNoMapBack<T>(
  make: () => Promise<T>,
  reasons: (noMapBack: NoMapBack[]) => T,
): Promise<T> {
  try {
    return await make();
  } catch (error) {
    if (error instanceof SeveralStylesError) {
      return reasons(error.texts.map((text) => ({ reason: 'several-styles', ...text })));
    }
    if (error instanceof UnsureLinkError) {
      return reasons([{ reason: 'unsure-link', ...error.link }]);
    }
    if (error instanceof LayoutLossError) {
      return reasons([error.loss]);
    }
    if (error instanceof NoteGoneError) {
      return reasons([{ reason: 'footnote-gone' }]);
    }
    if (error instanceof JoinedCellError) {
      return reasons([{ reason: 'joined-cell' }]);
    }
    if (error instanceof PlaceholderWordsError) {
      return reasons([{ reason: 'placeholder-words' }]);
    }
    return refusing(error, (why) => reasons([{ reason: 'refused', why }]));
  }
}

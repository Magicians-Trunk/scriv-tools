/**
 * The compile's text steps: the steps that change each piece of compiled text, in the order the
 * compile runs them. A piece is a section's text, a value of the metadata block, a footnote
 * or a layout's late suffix. Scrivener runs these steps on one piece, then on the next, and the
 * auto-numbering counts on from one piece to the next. So each piece goes through every text step
 * before the next piece starts.
 */
import type { BinderItem } from '../binder/binder-item.ts';
import type { Shaper } from '../rtf/shaper.ts';
import { BoundText } from '../rtf/bound-text.ts';
import type { StepType } from '../steps/step-types.ts';
import { escapeTyped } from '../document/escape-markdown.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { SMART_PUNCTUATION } from './compile-format.ts';
import { parsePlaceholders } from './placeholder-syntax.ts';
import type { Evaluated, Placeholders } from './placeholders.ts';
import { withoutFilledGaps } from './filled-gaps.ts';
import { writeLooks } from './look-marks.ts';
import { writeStruck } from './struck-marks.ts';
import type { Replacement, Replacer } from './replacements.ts';

/** The steps that change each piece of compiled text, in Scrivener's order. */
export const TEXT_STEPS = [
  'placeholders',
  'project-replacements',
  'format-replacements',
  'late-placeholders',
  'punctuation',
] as const satisfies readonly StepType[];

/** The name of a text step. */
export type TextStepName = (typeof TEXT_STEPS)[number];

/** What the text steps read of a model: its replacements and its punctuation setting. */
type TextModel = Pick<ScrivenerModel, 'settings' | 'format'>;

/** What the text steps read as they run on one piece. */
interface TextRun {
  /** The text steps that run, in order. */
  chain: readonly TextStepName[];
  /** Where in the chain the step that runs now is. */
  at: number;
  /** The placeholders of the whole compile, whose counters count on from piece to piece. */
  placeholders: Placeholders;
  /** The model, whose replacements and punctuation setting the steps read. */
  model: TextModel;
  /** The binder item the piece is in, if any. */
  item: BinderItem | undefined;
}

/** The replacements of one replacement step. */
export function replacementsOf(step: TextStepName, model: TextModel): Replacement[] {
  return step === 'project-replacements' ? model.settings.replacements : model.format.replacements;
}

/**
 * The text after some replacements of one replacement step. A stop on a replacement names the
 * step's setting: of the project's replacements, or of the format's.
 */
const replacedBy = (
  replacer: Replacer,
  step: TextStepName,
  text: BoundText,
  entries: Replacement[],
  by?: Shaper,
): BoundText => replacer(text, entries, step === 'project-replacements' ? 'project' : 'format', by);

/** The settings of a row of a replacement step. */
const rowShaper = (step: TextStepName, row: number): Shaper => ({
  settings:
    step === 'project-replacements'
      ? ['replacements/project-replace', 'replacements/project-with']
      : ['replacements/format-replace', 'replacements/format-with'],
  row,
});

/**
 * Runs the replacements of one replacement step. When the late placeholders run after it, each
 * replacement that changes the text fills in the placeholders it wrote in the last paragraph, as
 * Scrivener does, so the replacements after it see their values. One that changes only the layout's
 * text fills in none.
 */
async function replace(piece: Evaluated, run: TextRun): Promise<Evaluated> {
  const { chain, at, placeholders, model, item } = run;
  const late = chain.indexOf('late-placeholders', at) > at;
  let { text } = piece;
  const { keepsShapers } = placeholders.input;
  for (const [row, replacement] of replacementsOf(chain[at]!, model).entries()) {
    const by = keepsShapers ? rowShaper(chain[at]!, row) : undefined;
    const replaced = replacedBy(placeholders.input.replace, chain[at]!, text, [replacement], by);
    const fills = late && replaced.ownText() !== text.ownText();
    text = fills
      ? await placeholders.evaluateFrom(replaced, replaced.lastParagraphStart(), item)
      : replaced;
  }
  return { ...piece, text };
}

/** Fills in the placeholders that it can fill in before the replacements. */
async function placeholdersStep(
  piece: Evaluated,
  { placeholders, item }: TextRun,
): Promise<Evaluated> {
  return { ...piece, text: await placeholders.evaluateKnown(piece.text, item) };
}

/** Fills in every placeholder left, and keeps each one it leaves as written, and each image. */
async function latePlaceholders(
  piece: Evaluated,
  { placeholders, item }: TextRun,
): Promise<Evaluated> {
  const done = await placeholders.evaluate(piece.text, item);
  return {
    text: done.text,
    leftAsWritten: [...piece.leftAsWritten, ...done.leftAsWritten],
    missingImages: [...piece.missingImages, ...done.missingImages],
  };
}

/** The quotation marks that only other languages use, which the compile keeps. */
const OTHER_QUOTES = /[„‚«»‹›「」『』]/;

/** The setting that takes the smart punctuation out of the text. */
const PLAIN_PUNCTUATION: Shaper = { settings: ['transformations/plain-punctuation'] };

/** Takes the smart punctuation out of the text, when the format's setting is on. */
function punctuation(piece: Evaluated, { model, placeholders, item }: TextRun): Evaluated {
  if (!model.format.removeSmartPunctuation) {
    return piece;
  }
  const how = placeholders.input.keepsShapers ? { by: PLAIN_PUNCTUATION } : {};
  const text = SMART_PUNCTUATION.reduce(
    (result, [from, to]) => result.replace(from, () => to, how),
    piece.text,
  );
  if (OTHER_QUOTES.test(text.text)) {
    placeholders.input.leftOut.in(item?.id).add('transformations/other-quotes');
  }
  return { ...piece, text };
}

/** What each text step does to one piece. */
const TEXT_STEP_RUNS: Record<
  TextStepName,
  (piece: Evaluated, run: TextRun) => Evaluated | Promise<Evaluated>
> = {
  placeholders: placeholdersStep,
  'project-replacements': replace,
  'format-replacements': replace,
  'late-placeholders': latePlaceholders,
  punctuation,
};

/**
 * Runs the text steps on one piece of compiled text, one after another, in the order of `chain`.
 *
 * @param text - The piece's text.
 * @param item - The binder item the piece is in, if any.
 * @param chain - The text steps that run, in order.
 * @param placeholders - The placeholders of the whole compile.
 * @param model - The model, whose replacements and punctuation setting the steps read.
 * @returns The piece's text after the steps, its typed text escaped and its looks marked, each `<$…>` that it leaves as written, the names of
 *   the images its placeholders include, and the images that they name and the compile did not find.
 * @throws Error When the read of a document fails, which names its file.
 */
export async function finishText(
  text: string | BoundText,
  item: BinderItem | undefined,
  chain: readonly TextStepName[],
  placeholders: Placeholders,
  model: TextModel,
): Promise<Evaluated> {
  let piece: Evaluated = {
    text: typeof text === 'string' ? BoundText.of(text) : text,
    leftAsWritten: [],
    missingImages: [],
  };
  for (const [at, step] of chain.entries()) {
    piece = await TEXT_STEP_RUNS[step](piece, { chain, at, placeholders, model, item });
  }
  const leftOut = placeholders.input.leftOut.in(item?.id);
  // The late placeholders tell the ones that stay as written, which are typed text. With no such
  // step, each one is still a placeholder.
  const done = chain.includes('late-placeholders') ? piece.text : withPlaceholdersApart(piece.text);
  const looked = writeLooks(
    escapeTyped(withoutFilledGaps(done), placeholders.input.keepsShapers),
    leftOut,
  );
  return { ...piece, text: writeStruck(looked, leftOut) };
}

/** The text with none of its placeholders typed text, so that no escape goes in them. */
const withPlaceholdersApart = (text: BoundText): BoundText =>
  text.edit(
    parsePlaceholders(text.text).flatMap((part) => {
      if (part.kind === 'text') {
        return [];
      }
      const start = part.start - part.slashes;
      return [{ start, end: part.end, text: text.text.slice(start, part.end) }];
    }),
  );

/**
 * The text after the replacement steps of `chain`, in their order, with no placeholder filled in.
 *
 * @param text - The text.
 * @param chain - The text steps that run, in order.
 * @param model - The model, whose replacements the steps read.
 * @param replacer - What runs the replacements of the compile.
 * @returns The text after the replacements.
 */
export function replacedText(
  text: BoundText,
  chain: readonly TextStepName[],
  model: TextModel,
  replacer: Replacer,
): BoundText {
  return chain
    .filter((step) => step === 'project-replacements' || step === 'format-replacements')
    .reduce(
      (result, step) => replacedBy(replacer, step, result, replacementsOf(step, model)),
      text,
    );
}

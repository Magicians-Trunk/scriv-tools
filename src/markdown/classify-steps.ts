/**
 * Which of the compile's steps the classification runs back, by the order of the model's
 * compile. A step that is off wrote nothing, and a step that a person's own tool stands in for
 * wrote what the tool chose, so neither runs back. The styles run back as `stepRunsBack`
 * says, by the text that `styleMarks` gives each.
 */
import { orderedSteps } from '../compile/compile-order.ts';
import type { CompileStep } from '../compile/compile-order.ts';
import { keepsAsTyped } from '../document/paragraph-styles.ts';
import { escapeMarks } from '../rtf/markdown-escapes.ts';
import { lookOpenings } from '../compile/look-openings.ts';
import { isFenceLineName, LIST_FENCE_LINE } from './fence-words.ts';
import { underlines } from './written-underlines.ts';
import { isAllInLook } from './style-looks.ts';
import { TEXT_STEPS } from '../compile/text-steps.ts';
import type { TextStepName } from '../compile/text-steps.ts';
import { stepRunsBack, styleMarks } from '../steps/runs-back.ts';
import type { NoWayBack } from '../steps/runs-back.ts';
import type { StepSettings } from '../steps/step-catalog.ts';
import { stylesOf } from '../steps/scrivener-steps.ts';
import type { ScrivenerModel } from '../project/model.ts';

/** The text that a style writes before and after its own, as the compile escapes it, and the style. */
export interface Opening {
  /** The text before. */
  text: string;
  /** The text after: a paragraph style's after the last paragraph of a run in the style. */
  closing: string;
  /** The text at the start of each line after the first, which a paragraph style writes. */
  line: string;
  /** The text at the end of each line but the last, which a paragraph style writes. */
  lineEnd: string;
  /** The style's name. */
  style: string;
  /** The marks of the style's bold or italics, where its text holds them. */
  marker?: string;
}

/** Whether a line run back holds the text that a style writes before and after its own. */
export const holdsBoth = (line: string, { text, closing }: Opening): boolean =>
  line.length > text.length + closing.length && line.startsWith(text) && line.endsWith(closing);

/**
 * Whether a line run back is a paragraph of a style in bold or italics, as the compile writes it: the
 * text between what the style writes is all in its look.
 */
export const isInMarks = (line: string, opening: Opening): boolean =>
  opening.marker !== undefined &&
  holdsBoth(line, opening) &&
  isAllInLook(
    line.slice(opening.text.length, line.length - opening.closing.length),
    opening.marker,
  );

/** What of the compile runs back. */
export interface RunBack {
  /** The text steps that ran, in the compile's order, which run back where their rows can. */
  chain: TextStepName[];
  /**
   * The paragraph styles that run back, by their text, the longest first. A style in bold or italics
   * has its text with those marks too, where the compile writes them.
   */
  openings: Opening[];
  /**
   * The character styles that run back, by their text, the longest first. The code span is left
   * out, since Markdown's backticks give it.
   */
  characters: Opening[];
  /**
   * The paragraph styles that open alike, which cannot run back each by its own text, the longest
   * text first. Each style's text starts what any of them makes.
   */
  alike: Opening[];
  /**
   * The styles that write a line of `=` or `-` under their own text, which Markdown reads as a
   * heading, also those that can't run back.
   */
  underlining: Record<'paragraphs' | 'characters', Opening[]>;
  /** The styles that the format writes text for, around or in their own. Any other writes none. */
  marked: ReadonlySet<string>;
  /**
   * The section types whose layout step did not run, so that the layout left no marks. Such a
   * section type counts as one with no layout.
   */
  layoutsOff: ReadonlySet<string | undefined>;
}

/** Whether a step ran as the compile's own: on, and with no tool in its place. */
const ran = (step: CompileStep) => !step.bypassed && step.output === undefined;

/** Whether a step's type is a text step's. */
const isTextStep = (type: string): type is TextStepName =>
  (TEXT_STEPS as readonly string[]).includes(type);

/** The styles that a reason why the styles cannot run back names: one style, or styles alike. */
const namedStyles = (reason: NoWayBack): string[] => [
  ...('styles' in reason ? reason.styles : []),
  ...('style' in reason ? [reason.style] : []),
];

/** The styles, each with its own text as the compile escapes it. The compile's own marks get no escape. */
const withEscapes = (settings: StepSettings<'styles'>): StepSettings<'styles'> => ({
  ...settings,
  styles: Object.fromEntries(
    Object.entries(settings.styles).map(([name, style]) => [
      name,
      keepsAsTyped({ name, style }, settings)
        ? style
        : {
            ...style,
            prefix: escapeMarks(style.prefix),
            suffix: escapeMarks(style.suffix),
            paraPrefix: escapeMarks(style.paraPrefix),
            ...(style.paraSuffix === undefined
              ? {}
              : { paraSuffix: escapeMarks(style.paraSuffix) }),
          },
    ]),
  ),
});

/** Openings in the order that a reader takes them: the longest text first. */
const longestFirst = (openings: readonly Opening[]) =>
  openings.toSorted((a, b) => b.text.length - a.text.length);

/**
 * The paragraph styles and the character styles that run back, each by their text, the longest
 * first, as a reader takes the longer text first. The character style of code spans is left out.
 * The fence of a code block says its own style, so the style of code whose first line is its fence's
 * is left out too: its text would open each code block. So is the style of that line in a list item.
 * Styles that open alike run back by their marks, where those of only one read as they do.
 */
function openingsOf(
  model: ScrivenerModel,
): Pick<RunBack, 'openings' | 'characters' | 'alike' | 'marked' | 'underlining'> {
  const settings = stylesOf(model);
  const { noWayBack } = stepRunsBack({ type: 'styles', bypassed: false, settings });
  const stuck = new Set(noWayBack.flatMap(namedStyles));
  const alikeNames = new Set(
    noWayBack.flatMap((reason) => (reason.reason === 'styles-alike' ? reason.styles : [])),
  );
  const escapes = model.settings.text.richText?.escape === true;
  const marks = [...styleMarks(escapes ? withEscapes(settings) : settings)];
  const runs = marks
    .filter(([style, { character }]) => !character || style !== settings.codeSpanStyle)
    .toSorted(([, a], [, b]) => b.opening.length - a.opening.length);
  const kind = (character: boolean, take: (style: string) => boolean) =>
    runs.flatMap(([style, mark]) =>
      mark.character === character &&
      take(style) &&
      !isFenceLineName(style) &&
      style !== LIST_FENCE_LINE
        ? [
            {
              text: mark.opening,
              closing: mark.closing,
              line: mark.line,
              lineEnd: mark.lineEnd,
              style,
            },
          ]
        : [],
    );
  const writes = ([style, { opening, closing, line }]: (typeof marks)[number]) =>
    opening + closing + line !== '' || settings.styles[style]!.deleteText;
  const own = kind(false, (style) => !stuck.has(style));
  const alike = kind(false, (style) => alikeNames.has(style));
  const converts = model.settings.text.richText !== undefined;
  const looksOf = (openings: readonly Opening[]) =>
    converts ? openings.flatMap((opening) => lookOpenings(opening, model)) : [];
  const looked = looksOf([...own, ...alike]);
  const underlining = (character: boolean) => {
    const every = kind(character, () => true);
    return [...every, ...looksOf(every)].filter(underlines);
  };
  const isShared = ({ text, style }: Opening) =>
    [...own, ...alike, ...looked].some((each) => each.text === text && each.style !== style);
  return {
    openings: longestFirst([...own, ...looked.filter((each) => !isShared(each))]),
    characters: kind(true, (style) => !stuck.has(style)),
    alike: longestFirst([...alike, ...looked.filter(isShared)]),
    marked: new Set(marks.filter(writes).map(([style]) => style)),
    underlining: { paragraphs: underlining(false), characters: underlining(true) },
  };
}

/** No style runs back, and none writes text: the Styles part did not run. */
const NO_STYLES = {
  openings: [],
  characters: [],
  alike: [],
  marked: new Set<string>(),
  underlining: { paragraphs: [], characters: [] },
};

/** The section types whose layout step did not run. */
function layoutsOff(steps: readonly CompileStep[]): RunBack['layoutsOff'] {
  const off = steps.filter((step) => step.type === 'layout' && !ran(step));
  return new Set(off.map(({ sectionType }) => sectionType));
}

/**
 * What of the compile runs back, by the order of the model's compile.
 *
 * @param model - The model, whose format gives the styles.
 * @returns The text steps, the styles and the layouts that run back.
 */
export async function runBackOf(model: ScrivenerModel): Promise<RunBack> {
  const steps = orderedSteps(model);
  const styles = steps.find(({ type }) => type === 'styles');
  return {
    chain: steps.flatMap((step) => (ran(step) && isTextStep(step.type) ? [step.type] : [])),
    ...(styles !== undefined && ran(styles) ? openingsOf(model) : NO_STYLES),
    layoutsOff: layoutsOff(steps),
  };
}

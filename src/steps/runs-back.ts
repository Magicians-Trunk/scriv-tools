/**
 * Whether each step runs back, from the compiled text to the project, and why not where it cannot.
 * `STEP_CATALOG` gives what a step does in general. A step's own settings can say more: a
 * replacement row that is a regular expression cannot run back, and the punctuation step with its
 * setting off changes nothing, so it runs back both ways.
 */
import { AS_IS_LAYOUT } from '../compile/compile-settings.ts';
import { feeds } from '../compile/replacement-feeds.ts';
import { rowLoss, runs, textComesBack } from '../compile/replacements.ts';
import type { Replacement, RowLoss } from '../compile/replacements.ts';
import { CHARACTER, PARAGRAPH } from '../compile/compile-format.ts';
import { styleClosing, styleOpening } from '../compile/style-clashes.ts';
import { lineMarker } from '../document/paragraph-styles.ts';
import { STEP_CATALOG } from './step-catalog.ts';
import type { RunsBack, StepSettings } from './step-catalog.ts';
import type { StepType } from './step-types.ts';

/** The options of the Options tab that leave text out of the compile. */
export const LEAVES_OUT = [
  'removeAnnotations',
  'removeComments',
  'removeFootnotes',
  'deleteStruckThrough',
] as const;

/** An option of the Options tab that leaves text out of the compile. */
export type LeavesOut = (typeof LEAVES_OUT)[number];

/**
 * The list of replacements that a row is in: the project's, on the Replacements tab of the compile
 * panel, or the format's, on its Replacements pane.
 */
export type ReplacementList = 'project' | 'format';

/** A replacement row that cannot run back whole. */
export interface RowNoWayBack {
  /** What the row loses, as `rowLoss` gives it. */
  reason: RowLoss;
  /** The list that the row is in. */
  list: ReplacementList;
  /** The row's place in the list, from 0. */
  row: number;
}

/** A replacement row whose text later rows change, so that its text never reaches the output. */
export interface RowFeedsLater {
  /** Always `feeds-later`. */
  reason: 'feeds-later';
  /** The list that the row and the later row are in. */
  list: ReplacementList;
  /** The row's place in the list, from 0. */
  row: number;
  /** The place of each later row that finds the row's text, in the list's order. */
  later: number[];
}

/** A style that cannot run back. */
export interface StyleNoWayBack {
  /**
   * `style-left-out`: the compile leaves out the style's text. `style-unmarked`: the style writes no
   * text before its own, so the compiled text shows no sign of where it starts. `style-unclosed`: a
   * character style writes no text after its own, so the compiled text shows no sign of where it
   * ends.
   */
  reason: 'style-left-out' | 'style-unmarked' | 'style-unclosed';
  /** The style's name. */
  style: string;
}

/** Styles that write the same text before their own, so the compiled text cannot tell them apart. */
export interface StylesAlike {
  /** Always `styles-alike`. */
  reason: 'styles-alike';
  /** The styles' names, in the order of the format. */
  styles: string[];
  /** The text that each of them writes before its own. */
  opening: string;
}

/** An option of the Options tab that leaves text out of the compile. */
export interface OptionNoWayBack {
  /** Always `left-out`. */
  reason: 'left-out';
  /** The option. */
  option: LeavesOut;
}

/** A step whose own work cannot run back, whatever its settings. */
export interface StepNoWayBack {
  /**
   * `smart-punctuation`: curly quotes, dashes and ellipses become plain text. `layout-text`: the
   * layout writes its own text around the section's, such as a prefix. `metadata-block`: the
   * format writes lines of its own in the metadata block, and fills in the placeholders of the
   * project's rows. The rest of the rows run back. `placeholders`: the step fills in placeholders,
   * whose values say nothing of the placeholders. `items-left-out`: the step chooses the items that
   * the compile takes, so the compiled text says nothing of the items it leaves out.
   */
  reason:
    | 'smart-punctuation'
    | 'layout-text'
    | 'metadata-block'
    | 'placeholders'
    | 'items-left-out';
}

/** Why a part of what a step writes cannot run back to the project. */
export type NoWayBack =
  | RowNoWayBack
  | RowFeedsLater
  | StyleNoWayBack
  | StylesAlike
  | OptionNoWayBack
  | StepNoWayBack;

/** Whether a step runs back, and why not, for each part of it that cannot. */
export interface StepRunsBack {
  /** `both` ways, in `part`, or `one-way` only. */
  runsBack: RunsBack;
  /** Why each part that cannot run back cannot, in the order of the step's settings. */
  noWayBack: NoWayBack[];
}

/** Runs back both ways, with nothing lost. */
const BOTH: StepRunsBack = { runsBack: 'both', noWayBack: [] };

/** Why one running replacement row cannot run back whole, or nothing when it can. */
function rowNoWayBack(
  running: readonly { row: Replacement; at: number }[],
  index: number,
  list: ReplacementList,
): RowNoWayBack | RowFeedsLater | undefined {
  const { row, at } = running[index]!;
  const loss = rowLoss(row);
  if (loss !== undefined) {
    return { reason: loss, list, row: at };
  }
  const later = running
    .slice(index + 1)
    .filter((next) => feeds(row, next.row))
    .map((next) => next.at);
  return later.length === 0 ? undefined : { reason: 'feeds-later', list, row: at, later };
}

/**
 * The replacements run back row by row. A list runs one way only when no row that runs can run
 * back whole: what it writes then says nothing of what it read.
 */
function replacementsRunBack(
  settings: StepSettings<'project-replacements'>,
  list: ReplacementList,
): StepRunsBack {
  const running = settings.rows.flatMap((row, at) => (runs(row) ? [{ row, at }] : []));
  const noWayBack = running.flatMap((_, index) => rowNoWayBack(running, index, list) ?? []);
  const whole =
    running.length -
    noWayBack.filter(({ reason }) => reason === 'feeds-later' || !textComesBack(reason)).length;
  if (noWayBack.length === 0) {
    return BOTH;
  }
  return { runsBack: whole === 0 ? 'one-way' : 'part', noWayBack };
}

/** The text that the compile writes around a style's own, and the kind of style it is. */
export interface StyleMarks {
  /** The text before the style's own, as `styleOpening` gives it. */
  opening: string;
  /** The text after it, as `styleClosing` gives it. */
  closing: string;
  /**
   * The text at the start of each line after the first: a paragraph style's line marker and
   * paragraph prefix. A character style writes none.
   */
  line: string;
  /** The text at the end of each line but the last: a paragraph style's paragraph suffix. */
  lineEnd: string;
  /** It is a character style, which marks a run of text inside a paragraph. */
  character: boolean;
}

/**
 * The text that the compile writes around each style's own. A character style is one that the
 * format gives the type `Char`. A paragraph style that the format uses for code spans writes no
 * backticks.
 *
 * @param settings - The Styles part's settings.
 * @returns Each style's marks, by the style's name, in the order of the settings.
 */
export function styleMarks(settings: StepSettings<'styles'>): Map<string, StyleMarks> {
  return new Map(
    Object.entries(settings.styles).map(([name, style]) => {
      const character = style.characterOnly === true;
      const ends = { ...style, name, type: character ? CHARACTER : PARAGRAPH };
      const marks: StyleMarks = {
        opening: styleOpening(ends, settings),
        closing: styleClosing(ends, settings),
        line: character || style.deleteText ? '' : lineMarker(name, settings) + style.paraPrefix,
        lineEnd: character || style.deleteText ? '' : (style.paraSuffix ?? ''),
        character,
      };
      return [name, marks];
    }),
  );
}

/**
 * The styles run back by the text that the compile writes around each, as `styleMarks` gives it.
 * A style whose text the compile leaves out, one with no text before its own, a character style
 * with no text after its own, and styles that open the same way cannot.
 */
function stylesRunBack(settings: StepSettings<'styles'>): StepRunsBack {
  const byOpening = new Map<string, string[]>();
  const noWayBack: NoWayBack[] = [];
  for (const [name, { opening, closing, character }] of styleMarks(settings)) {
    if (settings.styles[name]!.deleteText) {
      noWayBack.push({ reason: 'style-left-out', style: name });
    } else if (opening === '') {
      noWayBack.push({ reason: 'style-unmarked', style: name });
    } else if (character && closing === '') {
      noWayBack.push({ reason: 'style-unclosed', style: name });
    } else {
      byOpening.set(opening, [...(byOpening.get(opening) ?? []), name]);
    }
  }
  for (const [opening, styles] of byOpening) {
    if (styles.length > 1) {
      noWayBack.push({ reason: 'styles-alike', styles, opening });
    }
  }
  return noWayBack.length === 0 ? BOTH : { runsBack: 'part', noWayBack };
}

/** The text options run back, except where an option leaves text out. */
function optionsRunBack(settings: StepSettings<'options'>): StepRunsBack {
  const noWayBack = LEAVES_OUT.filter((option) => settings[option]).map((option): NoWayBack => ({
    reason: 'left-out',
    option,
  }));
  return noWayBack.length === 0 ? BOTH : { runsBack: 'part', noWayBack };
}

/**
 * A section type with no layout, Scrivener's As-Is, or a layout that writes nothing of its own around the
 * text runs back both ways.
 */
function layoutRunsBack({ layout, ownText }: StepSettings<'layout'>): StepRunsBack | undefined {
  return layout === undefined || layout === AS_IS_LAYOUT || ownText === false ? BOTH : undefined;
}

/** A metadata step that writes no block runs back both ways. */
function metadataRunsBack({ block }: StepSettings<'metadata'>) {
  return block === false ? BOTH : undefined;
}

/**
 * A step, with its settings where they are known, for {@link stepRunsBack}. A step that is off
 * changes nothing.
 */
export type StepToRunBack = {
  [Type in StepType]: {
    /** The step. */
    type: Type;
    /** The step is off. */
    bypassed: boolean;
    /** The step's settings, where they are known. */
    settings?: StepSettings<Type> | undefined;
  };
}[StepType];

/** What a step that its settings decide gives, from its settings. */
function settledBack(step: StepToRunBack): StepRunsBack | undefined {
  switch (step.type) {
    case 'project-replacements':
      return step.settings && replacementsRunBack(step.settings, 'project');
    case 'format-replacements':
      return step.settings && replacementsRunBack(step.settings, 'format');
    case 'styles':
      return step.settings && stylesRunBack(step.settings);
    case 'options':
      return step.settings && optionsRunBack(step.settings);
    case 'layout':
      return step.settings && layoutRunsBack(step.settings);
    case 'punctuation':
      return step.settings && !step.settings.removeSmartPunctuation ? BOTH : undefined;
    case 'metadata':
      return step.settings && metadataRunsBack(step.settings);
    default:
      return undefined;
  }
}

/** Why a step that runs back only in part or one way does, when its settings say no more. */
const TYPE_NO_WAY_BACK: Partial<Record<StepType, NoWayBack>> = {
  contents: { reason: 'items-left-out' },
  placeholders: { reason: 'placeholders' },
  'late-placeholders': { reason: 'placeholders' },
  punctuation: { reason: 'smart-punctuation' },
  metadata: { reason: 'metadata-block' },
  layout: { reason: 'layout-text' },
};

/**
 * Whether a step runs back, from the compiled text to the project, and why each part of it that
 * cannot run back cannot. A step that is off changes nothing, so it runs back both ways. A step
 * with no settings given runs back as `STEP_CATALOG` says.
 *
 * @param step - The step.
 * @returns Whether the step runs back, and why not, for each part of it that cannot.
 */
export function stepRunsBack(step: StepToRunBack): StepRunsBack {
  if (step.bypassed) {
    return BOTH;
  }
  const settled = settledBack(step);
  if (settled !== undefined) {
    return settled;
  }
  const typeNoWayBack = TYPE_NO_WAY_BACK[step.type];
  return {
    runsBack: STEP_CATALOG[step.type].runsBack,
    noWayBack: typeNoWayBack === undefined ? [] : [typeNoWayBack],
  };
}

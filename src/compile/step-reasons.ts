/** Which steps of the compile that cannot run back explain a change that compiles otherwise. */
import { stepRunsBack } from '../steps/runs-back.ts';
import type { NoWayBack, StepToRunBack } from '../steps/runs-back.ts';
import type { RunBack } from './item-back.ts';

/** What some changes touch, by which the reasons of the styles count. */
interface Touched {
  /** The styles of the item's text that the changes touch. */
  styles: ReadonlySet<string>;
  /** The words that the changes bring. */
  words: readonly string[];
}

/** No text of an item. */
const NOTHING_TOUCHED: Touched = { styles: new Set(), words: [] };

/**
 * Whether a reason of a style can explain a change: the change touches text in the style, or brings
 * the text that several styles open with. Any other reason can.
 */
function isTouched(each: NoWayBack, { styles, words }: Touched): boolean {
  switch (each.reason) {
    case 'style-unmarked':
    case 'style-unclosed':
      return styles.has(each.style);
    case 'styles-alike':
      return (
        each.styles.some((style) => styles.has(style)) ||
        words.some((said) => said.includes(each.opening))
      );
    default:
      return true;
  }
}

/** Why the steps that match cannot run back, each reason once, in the order of the steps. */
function reasonsOf(
  steps: readonly StepToRunBack[],
  matches: (step: StepToRunBack) => boolean,
): NoWayBack[] {
  const reasons = steps.filter(matches).flatMap((step) => stepRunsBack(step).noWayBack);
  const keys = reasons.map((reason) => JSON.stringify(reason));
  return reasons.filter((_, at) => keys.indexOf(keys[at]!) === at);
}

/**
 * The steps that change text and cannot run back, which explain text that compiles otherwise. A
 * style explains it only where the changes touch its text.
 */
export function stepReasons(
  { chain, steps }: Pick<RunBack, 'chain'> & { steps: readonly StepToRunBack[] },
  touched: Touched = NOTHING_TOUCHED,
): NoWayBack[] {
  const types = new Set<string>([...chain, 'styles', 'options']);
  return reasonsOf(steps, (step) => types.has(step.type)).filter((each) =>
    isTouched(each, touched),
  );
}

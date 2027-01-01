/** A change to the separators of a compile format, and of its layouts, from their design. */
import { keptOf } from '../xml/xml-kept.ts';
import { NO_SEPARATOR } from './design-choices.ts';
import type { LayoutDesign } from './format-design.ts';
import type { SeparatorsDesign } from './separators-design.ts';
import type {
  LayoutSeparators,
  SectionLayoutModel,
  Separator,
  SeparatorChoices,
} from './scrformat-layouts.ts';

/** The separator a design's two fields make, which keeps what the one before it, `was`, keeps. */
const separatorFrom = (type: string, text: string, was: Separator | undefined): Separator => ({
  type,
  text,
  ...keptOf(was),
});

/** The "after" separator a design's two fields make, which the file says whether to use. */
const afterFrom = (type: string, text: string, was: Separator | undefined): Separator =>
  type === NO_SEPARATOR
    ? { use: false, ...separatorFrom('Single', text, was) }
    : { use: true, ...separatorFrom(type, text, was) };

/** A format's default separators, as their design gives them. */
export const choicesFrom = (design: SeparatorsDesign, was: SeparatorChoices): SeparatorChoices => ({
  before: separatorFrom(design.before, design.beforeText, was.before),
  between: separatorFrom(design.between, design.betweenText, was.between),
  afterOverride: afterFrom(design.after, design.afterText, was.afterOverride),
  ...keptOf(was),
});

/** The fields of a layout's design that its own separators take. */
const SEPARATOR_FIELDS: (keyof LayoutDesign)[] = [
  'ownSeparators',
  'separatorBefore',
  'separatorBeforeText',
  'separatorBetween',
  'separatorBetweenText',
  'separatorAfter',
  'separatorAfterText',
];

/** A layout's separators, as its design gives them. */
export const separatorsOf = (design: LayoutDesign, was?: LayoutSeparators): LayoutSeparators => ({
  useDefault: !design.ownSeparators,
  before: separatorFrom(design.separatorBefore, design.separatorBeforeText, was?.before),
  between: separatorFrom(design.separatorBetween, design.separatorBetweenText, was?.between),
  afterOverride: afterFrom(design.separatorAfter, design.separatorAfterText, was?.afterOverride),
  ...keptOf(was),
});

/** Puts a layout's separators on its model, when its design changes them. */
export function setSeparators(model: SectionLayoutModel, design: LayoutDesign, was: LayoutDesign) {
  if (SEPARATOR_FIELDS.every((field) => design[field] === was[field])) {
    return;
  }
  model.separators = separatorsOf(design, model.separators);
}

/** The trial of every setting of the register, by its pane's trials or from what its entry says. */
import { ALL_INSIDE } from '../../src/compile/register/unread-settings.ts';
import type { SettingEntry } from '../../src/compile/register/setting-entry.ts';
import type { PaneTrials, Trial } from '../setting-trial.ts';
import { contentsTrials } from './contents.ts';
import { fileTypesTrials } from './file-types.ts';
import { footnotesCommentsTrials } from './footnotes-comments.ts';
import { generalOptionsTrials } from './general-options.ts';
import { markdownOptionsTrials } from './markdown-options.ts';
import { metadataTrials } from './metadata.ts';
import { placeholdersItemsTrials } from './placeholders-items.ts';
import { placeholdersNumbersTrials } from './placeholders-numbers.ts';
import { placeholdersPagesTrials } from './placeholders-pages.ts';
import { placeholdersProjectTrials } from './placeholders-project.ts';
import { processingTrials } from './processing.ts';
import { replacementsTrials } from './replacements.ts';
import { RICH } from './rich-project.ts';
import { sectionLayoutsTrials } from './section-layouts.ts';
import { sectionTypesTrials } from './section-types.ts';
import { separatorsTrials } from './separators.ts';
import { statisticsTrials } from './statistics.ts';
import { stylesTrials } from './styles.ts';
import { tablesTrials } from './tables.ts';
import { tableOfContentsTrials } from './table-of-contents.ts';
import { textLayoutTrials } from './text-layout.ts';
import { textToMarkdownTrials } from './text-to-markdown.ts';
import { titleLinksTrials } from './title-links.ts';
import { transformationsTrials } from './transformations.ts';

/** The trials written by hand, by pane. */
const PANES: Record<string, PaneTrials> = {
  contents: contentsTrials,
  'file-types': fileTypesTrials,
  'footnotes-comments': footnotesCommentsTrials,
  'general-options': generalOptionsTrials,
  'markdown-options': markdownOptionsTrials,
  metadata: metadataTrials,
  'placeholders-items': placeholdersItemsTrials,
  'placeholders-numbers': placeholdersNumbersTrials,
  'placeholders-pages': placeholdersPagesTrials,
  'placeholders-project': placeholdersProjectTrials,
  processing: processingTrials,
  replacements: replacementsTrials,
  'section-layouts': sectionLayoutsTrials,
  'section-types': sectionTypesTrials,
  separators: separatorsTrials,
  statistics: statisticsTrials,
  styles: stylesTrials,
  'table-of-contents': tableOfContentsTrials,
  tables: tablesTrials,
  'text-layout': textLayoutTrials,
  'text-to-markdown': textToMarkdownTrials,
  'title-links': titleLinksTrials,
  transformations: transformationsTrials,
};

/** Every trial written by hand, by the ID of its setting. */
export const WRITTEN_TRIALS: ReadonlyMap<string, Trial> = new Map(
  Object.entries(PANES).flatMap(([pane, trials]) =>
    Object.entries(trials).map(([key, trial]): [string, Trial] => [`${pane}/${key}`, trial]),
  ),
);

/** The names of a placeholder as its entry's name writes them, in their own capitals. */
const namesIn = ({ name, placeholders = [] }: SettingEntry): string[] => [
  ...new Set(
    [...name.matchAll(/<\$([\w-]+)/g)]
      .map(([, written = '']) => written)
      .filter((written) => placeholders.includes(written.toLowerCase())),
  ),
];

/**
 * The trial of a setting: the one written by hand, or else one from its entry. A placeholder goes in
 * the text of a document. A setting with no effect is Yes at each of its paths, in a project that
 * holds what it would change. Any other one that the schema does not read is Yes in the usual project.
 *
 * @returns The trial, or nothing for a setting that needs one written by hand.
 */
export function trialOf(id: string, entry: SettingEntry): Trial | undefined {
  const written = WRITTEN_TRIALS.get(id);
  if (written) {
    return written;
  }
  const names = namesIn(entry);
  if (names.length > 0) {
    const typed = names.map((name) => `<$${name}>`);
    const text = typed.join(' ');
    return entry.state.is === 'no effect' ? { text, asWritten: typed } : { text };
  }
  const { at = [], unread = [], state } = entry;
  const isIdle = state.is === 'no effect';
  const places = [...(isIdle ? at : []), ...unread].filter((path) => !path.endsWith(ALL_INSIDE));
  if (places.length === 0) {
    return undefined;
  }
  const set = Object.fromEntries(places.map((place) => [place, 'Yes']));
  return isIdle ? { base: RICH, set } : { set };
}

/** The sections of a compile joined into one text, with the separators between them. */
import type { CompileFormat } from './compile-format.ts';
import { chosenSeparator, filledFor, writes } from './section-separators.ts';
import { settingStop } from './register/setting-stop.ts';
import { BLANK_LINE, HARD_BREAK, pageBreakOf, SINGLE_RETURN } from './section-layout.ts';
import { PARTED_BREAK } from './section-breaks.ts';
import { BoundText } from '../rtf/bound-text.ts';
import type { PreparedSection } from './section.ts';
import { NO_FILE } from './file-paths.ts';
import type { LeftOut } from './left-out.ts';

/** What the end of a text says of the line breaks after it. */
type TextEnd = Pick<
  PreparedSection,
  'endsWithNote' | 'breaksAfterList' | 'layout' | 'droppedBreaks'
>;

/** Whether a section is a prefix alone, which dropped the breaks after the list or table at its end. */
const endsAtBlock = ({ layout, droppedBreaks = 0 }: TextEnd): boolean =>
  droppedBreaks > 0 && layout?.prefixEndsWithBlock !== undefined;

/**
 * How many line breaks start a late suffix after an item's text, or after the suffix before it. After
 * a footnote the suffix
 * loses one. After a list, an empty line sets it apart, as MultiMarkdown needs, and its own line
 * breaks count towards that line. But a list whose last item has no paragraph break runs into a
 * suffix that starts with text. The separator after that then loses a line break (`runsOn`). An empty
 * line sets apart a list or a table that ends a prefix alone in its section too.
 */
function lateSuffixBreaks(before: TextEnd, breaks: number) {
  if (endsAtBlock(before)) {
    return { breaks: Math.max(breaks, 2), runsOn: false };
  }
  if (before.endsWithNote && breaks > 0) {
    return { breaks: breaks - 1, runsOn: false };
  }
  const list = before.breaksAfterList;
  if (list === undefined) {
    return { breaks, runsOn: false };
  }
  if (list === 0 && breaks === 0) {
    return { breaks, runsOn: true };
  }
  return { breaks: Math.max(breaks, 2 - list), runsOn: false };
}

/**
 * A single return in MultiMarkdown, as Scrivener 3.5.2 writes it. Before a heading, it is the empty
 * line a heading needs. Before anything else, it is a hard line break: two spaces that end the line
 * before. After an empty line, it is the one paragraph break that the pane names, since an empty
 * line has no text to end with spaces. After a table that the compile sets apart, it is an empty line.
 * So it is where the compile keeps the sections apart.
 */
function singleReturn(
  next: PreparedSection,
  before: BoundText,
  { sectionsApart }: Pick<CompileFormat, 'sectionsApart'>,
): string {
  if (next.headed || before.endsWithTable()) {
    return BLANK_LINE;
  }
  if (before.text.endsWith('\n')) {
    return SINGLE_RETURN;
  }
  const isParted = sectionsApart === true && breakBeforeList(next, HARD_BREAK) === '';
  return isParted ? PARTED_BREAK : HARD_BREAK;
}

/**
 * The line break that a separator lacks before a section that starts with a list. An empty line sets
 * the list apart, as MultiMarkdown needs, so Scrivener 3.5.2 ends each separator with one there. It
 * leaves the separator as it is with Convert rich text to MultiMarkdown on.
 */
const breakBeforeList = ({ text, converted }: PreparedSection, separator: string): string =>
  !converted && text.startsWithList() && !separator.endsWith(BLANK_LINE) ? SINGLE_RETURN : '';

/** The separator after a suffix that ran on into a list, in place of an empty line. */
export const RUN_ON_SEPARATOR = '\n';

/**
 * What a separator takes after a suffix that ran on into a list, as Scrivener 3.5.2 writes it. An empty
 * line becomes a line break. A custom text has an empty line before it. A page break stays, and so does
 * a single return before a heading.
 *
 * @param chosen - The separator, as the format has it.
 * @param next - The section after it.
 * @param type - The file type.
 * @returns Its text where that is another one, and what goes before it.
 * @throws {@link UnsupportedError} On a single return before a text with no heading.
 */
function afterRunOn(
  chosen: string,
  next: PreparedSection,
  type: CompileFormat['fileType'],
): { text?: string; lead?: string } {
  if (chosen === BLANK_LINE) {
    return { text: RUN_ON_SEPARATOR };
  }
  if (chosen === pageBreakOf(type) || (chosen === SINGLE_RETURN && next.headed)) {
    return {};
  }
  if (chosen === SINGLE_RETURN) {
    throw settingStop(
      'section-layouts/suffix-after-subdocuments',
      'a suffix run on into a list before a single return and a text with no heading',
      "Choose Empty line as the separator after the list, in the format's Separators pane",
    );
  }
  return { lead: SINGLE_RETURN };
}

/** The custom separator that the sample of a suffix run on into a list has. */
const SHOWN_AFTER_RUN_ON = '\n* * *\n';

/**
 * Takes each custom separator that follows a suffix run on into a list, where no sample shows its text.
 *
 * @param sections - The sections of a compile, in compile order.
 * @param format - The format.
 * @param leftOut - Takes each separator, with the section after it.
 */
export function runOnLeftOut(
  sections: readonly PreparedSection[],
  format: CompileFormat,
  leftOut: LeftOut,
): void {
  if (!sections.some(({ lateSuffix }) => lateSuffix)) {
    return;
  }
  for (const [file, held] of Map.groupBy(sections, (section) => section.file)) {
    if (file !== NO_FILE) {
      joinSections(held, format, (next, chosen) => {
        if (chosen !== SHOWN_AFTER_RUN_ON) {
          leftOut.in(next.item.id).add('separators/custom-after-run-on', `“${chosen.trim()}”`);
        }
      });
    }
  }
}

/**
 * The sections, each followed by its separator: the layout's "after" separator, when it sets one,
 * after its items. Suffixes placed after subdocuments follow the item's last descendant,
 * innermost first.
 *
 * @param entries - The sections, in compile order.
 * @param format - The format.
 * @param onRunOn - Takes each custom separator that follows a suffix run on into a list.
 */
export function joinSections(
  entries: PreparedSection[],
  format: CompileFormat,
  onRunOn?: (next: PreparedSection, chosen: string) => void,
): BoundText {
  const waiting: { level: number; suffix: NonNullable<PreparedSection['lateSuffix']> }[] = [];
  const parts: (string | BoundText)[] = [];
  // A suffix ran on into a list, and the next separator loses a line break.
  let runsOn = false;
  // The last section that wrote something: Scrivener separates no section that writes nothing.
  let previous: PreparedSection | undefined;
  entries.forEach((entry, index) => {
    if (previous && writes(entry)) {
      const chosen = chosenSeparator(previous, entry, format);
      // Return separators count a prefix's closing empty lines towards themselves. Others do not.
      const custom = ![BLANK_LINE, pageBreakOf(format.fileType), SINGLE_RETURN].includes(chosen);
      if (custom && previous.droppedBreaks) {
        parts.push('\n'.repeat(previous.droppedBreaks));
      }
      const before = BoundText.join(parts.slice(-1));
      const separator = chosen === SINGLE_RETURN ? singleReturn(entry, before, format) : chosen;
      const runOn = runsOn ? afterRunOn(chosen, entry, format.fileType) : {};
      if (runOn.lead !== undefined) {
        onRunOn?.(entry, chosen);
      }
      const filled = filledFor(separator, entry, format)?.text;
      parts.push(
        BoundText.marked(
          BoundText.join([
            runOn.lead ?? '',
            filled ?? runOn.text ?? separator,
            breakBeforeList(entry, separator),
          ]),
          {
            kind: 'format',
            from: 'separator',
            ...(entry.separator?.typed === separator
              ? { filled: { before: entry.item.id, typed: separator } }
              : {}),
          },
        ),
      );
    }
    if (writes(entry)) {
      runsOn = false;
      parts.push(entry.text);
      previous = entry;
    }
    if (entry.lateSuffix) {
      waiting.push({ level: entry.level, suffix: entry.lateSuffix });
    }
    const nextLevel = entries[index + 1]?.level ?? 0;
    let end: TextEnd = entry;
    for (let last = waiting.at(-1); last && nextLevel <= last.level; last = waiting.at(-1)) {
      const { suffix } = waiting.pop()!;
      const start = lateSuffixBreaks(end, suffix.breaks);
      // The separator after the suffixes depends on each that runs on into a list.
      runsOn = start.runsOn || (end !== entry && runsOn);
      parts.push('\n'.repeat(start.breaks), suffix.rest);
      end = { breaksAfterList: suffix.rest.breaksAfterList() };
    }
  });
  return BoundText.join(parts);
}

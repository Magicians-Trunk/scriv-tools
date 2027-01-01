/** The options of a command line that say how the compile writes lists, tables and marks beside code. */
import type { ArgsDef } from 'citty';
import { z } from 'zod';
import {
  DASH_WIDTHS,
  LIST_INDENTS,
  LIST_MARKS,
  NUMBER_MARKS,
  SCRIVENER_STYLE,
} from '../document/markdown-style.ts';
import type { MarkdownStyle } from '../document/markdown-style.ts';
import { YES_NO, yesNo, yesNoOption } from './args.ts';

/** The words of a setting that is on or off. */
const [YES, NO] = YES_NO;

/** The options, for the help of a command. */
export const markdownStyleArgs = {
  'list-mark': {
    type: 'string',
    valueHint: LIST_MARKS.join('|'),
    description: 'The mark of a bulleted item in the Markdown. * is the default.',
  },
  'number-mark': {
    type: 'string',
    valueHint: NUMBER_MARKS.join('|'),
    description: 'What stands after the number of a numbered item. A full stop is the default.',
  },
  'list-indent': {
    type: 'string',
    valueHint: LIST_INDENTS.join('|'),
    description:
      'How many spaces each level of a list goes in. marker goes in as far as the mark of the item above is wide, with its space. Each value also keeps the indent of an inner item in a list style. Without the option, a level goes in by 4 spaces, and such an item goes in by none.',
  },
  'table-dashes': {
    type: 'string',
    valueHint: ['count', ...DASH_WIDTHS].join('|'),
    description:
      'How many dashes each cell has in the row under the heading of a table. heading makes each cell as wide as its heading. columns makes each as wide as its column, and pads every cell of the table to that width. 5 is the default.',
  },
  'left-colons': yesNoOption(
    'Whether the row of dashes has a colon for a column that lines up on the left. The default is yes.',
  ),
  'dash-spaces': yesNoOption(
    'Whether a space stands on each side of the dashes under a heading. The default is yes.',
  ),
  'looks-around-code': yesNoOption(
    'Whether the marks of bold, italics and struck text go around the code in that text too, as in **the `x` flag**. With no, the marks close before code and open again after it. The default is no.',
  ),
} satisfies ArgsDef;

/** The input of {@link markdownStyleArgs}, which {@link markdownStyleOf} reads. */
export const markdownStyleInput = {
  'list-mark': z.enum(LIST_MARKS).optional(),
  'number-mark': z.enum(NUMBER_MARKS).optional(),
  'list-indent': z.enum(LIST_INDENTS).optional(),
  'table-dashes': z.union([z.enum(DASH_WIDTHS), z.coerce.number().int().positive()]).optional(),
  'left-colons': z.enum(YES_NO).optional(),
  'dash-spaces': z.enum(YES_NO).optional(),
  'looks-around-code': z.enum(YES_NO).optional(),
};

/** What a command line gives of the options. */
export type StyleInput = z.infer<z.ZodObject<typeof markdownStyleInput>>;

/** The Markdown style that a command line gives, or none where it gives no setting. */
export function markdownStyleOf(args: StyleInput): MarkdownStyle | undefined {
  const leftColons = yesNo(args['left-colons']);
  const dashSpaces = yesNo(args['dash-spaces']);
  const looksAroundCode = yesNo(args['looks-around-code']);
  const style: MarkdownStyle = {
    ...(args['list-mark'] === undefined ? {} : { listMark: args['list-mark'] }),
    ...(args['number-mark'] === undefined ? {} : { numberMark: args['number-mark'] }),
    ...(args['list-indent'] === undefined ? {} : { listIndent: args['list-indent'] }),
    ...(args['table-dashes'] === undefined ? {} : { tableDashes: args['table-dashes'] }),
    ...(leftColons === undefined ? {} : { leftColons }),
    ...(dashSpaces === undefined ? {} : { dashSpaces }),
    ...(looksAroundCode === undefined ? {} : { looksAroundCode }),
  };
  return Object.keys(style).length === 0 ? undefined : style;
}

/** The word of a setting that is on or off. */
const word = (isOn: boolean) => (isOn ? YES : NO);

/** The options that give a style, as a person types them. Those of Scrivener's own output go unsaid. */
export function styleOptions(style: Required<MarkdownStyle>): string {
  const { listMark, numberMark, listIndent, tableDashes, leftColons, dashSpaces, looksAroundCode } =
    style;
  const said: Record<keyof typeof markdownStyleArgs, [value: string, isUsual: boolean]> = {
    'list-mark': [listMark, listMark === SCRIVENER_STYLE.listMark],
    // A shell reads a bracket itself.
    'number-mark': [`'${numberMark}'`, numberMark === SCRIVENER_STYLE.numberMark],
    'list-indent': [listIndent, listIndent === SCRIVENER_STYLE.listIndent],
    'table-dashes': [String(tableDashes), tableDashes === SCRIVENER_STYLE.tableDashes],
    'left-colons': [word(leftColons), leftColons],
    'dash-spaces': [word(dashSpaces), dashSpaces],
    'looks-around-code': [word(looksAroundCode), !looksAroundCode],
  };
  return Object.entries(said)
    .flatMap(([name, [value, isUsual]]) => (isUsual ? [] : [`--${name} ${value}`]))
    .join(' ');
}

/** The options that more than one compile format command takes. */
import { z } from 'zod';
import { count } from './args.ts';
import { SAVED } from './saving.ts';

/** An option that takes yes or no, and says what yes does. */
export const yesNoFlag = (does: string) =>
  ({ type: 'string', valueHint: 'yes|no', description: `${does}: yes or no.` }) as const;

/** A paragraph spacing option, in twips. */
const spaceFlag = (side: string, of: string) =>
  ({
    type: 'string',
    valueHint: 'twips',
    description: `The space ${side} each paragraph ${of}, in twips. A point is 20 twips. 0 is no space.`,
  }) as const;

/** The space before and after options, of the formatting `of` names. */
export const spaceFlags = (of: string) => ({
  'space-before': spaceFlag('before', of),
  'space-after': spaceFlag('after', of),
});

/** The space before and after the options give, when the command line has them. */
export const spaces = (args: { 'space-before'?: string; 'space-after'?: string }) => ({
  spaceBefore: count('space-before', args['space-before']),
  spaceAfter: count('space-after', args['space-after']),
});

/** The help of a command that saves the project, with what it prints. */
export const saves = (description: string) => `${description} ${SAVED}`;

/** The format that a command prints, changes or writes, which is the last one used where nobody names one. */
export const lastFormat = {
  type: 'positional',
  description:
    'The compile format, by its name, file name or path. If you do not give it, the command takes the last format used.',
  required: false,
} as const;

/** A metadata key's value, which removes the key when the command line leaves it out. */
export const keyValue = {
  type: 'string',
  description: 'The value of the key. If you do not give it, the command removes the key.',
} as const;

/** The input of the project and the format that a command reads, which the command line can leave out. */
export const formatInput = { project: z.string(), format: z.string().optional() };

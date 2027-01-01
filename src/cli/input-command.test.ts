import { runCommand } from 'citty';
import type { ArgsDef } from 'citty';
import { describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { selectorInput, wholeItemSelector } from './selected.ts';
import {
  defineInputCommand,
  repeatedInput,
  repeatedOption,
  TOOL_ARGUMENTS,
  toolArgumentsInput,
  wordsArgument,
} from './input-command.ts';
import type { InputCommandParts } from './input-command.ts';

/** The arguments of a command that takes a selector, then a file. */
const selectedArgs = {
  project: { type: 'positional', description: 'The project.', required: true },
  selector: wholeItemSelector,
  file: { type: 'positional', description: 'The file.', required: true },
} as const;

/** The input of {@link selectedArgs}. */
const selectedInput = z.object({
  project: z.string(),
  selector: selectorInput,
  file: z.string(),
});

/** The input that a command's run takes for the command line `rawArgs`. */
async function inputOf<T extends ArgsDef, S extends z.ZodObject>(
  command: Omit<InputCommandParts<T, S>, 'run'>,
  rawArgs: string[],
): Promise<z.infer<S>> {
  const taken: z.infer<S>[] = [];
  const defined = defineInputCommand({
    ...command,
    run: (_context, input) => void taken.push(input),
  });
  await runCommand(defined, { rawArgs });
  return taken[0]!;
}

describe('the input of a command', () => {
  it('holds each word of the selector, and the last word for the argument after it', async () => {
    const command = { name: 'test', meta: {}, args: selectedArgs, input: selectedInput };
    expect(await inputOf(command, ['Notes.scriv', 'id:7', 'file.md'])).toEqual({
      project: 'Notes.scriv',
      selector: ['id:7'],
      file: 'file.md',
    });
    expect(await inputOf(command, ['Notes.scriv', 'id:7', 'heading:Setup', 'file.md'])).toEqual({
      project: 'Notes.scriv',
      selector: ['id:7', 'heading:Setup'],
      file: 'file.md',
    });
  });

  it('holds no selector where the command can leave it out and the command line does', async () => {
    const command = {
      name: 'test',
      meta: {},
      args: { ...selectedArgs, selector: { ...wholeItemSelector, canLeaveOut: true } },
      input: selectedInput.extend({ selector: selectorInput.optional() }),
    } as const;
    expect(await inputOf(command, ['Notes.scriv', 'file.md'])).toEqual({
      project: 'Notes.scriv',
      file: 'file.md',
    });
    expect(await inputOf(command, ['Notes.scriv', 'id:7', 'file.md'])).toEqual({
      project: 'Notes.scriv',
      selector: ['id:7'],
      file: 'file.md',
    });
  });

  it('holds a selector in the place of one, and no file, where the command line gives no file', async () => {
    const command = {
      name: 'test',
      meta: {},
      args: { ...selectedArgs, selector: { ...wholeItemSelector, canLeaveOut: true } },
      input: selectedInput.extend({
        selector: selectorInput.optional(),
        file: z.string().optional(),
      }),
    } as const;
    expect(await inputOf(command, ['Notes.scriv', 'id:7'])).toEqual({
      project: 'Notes.scriv',
      selector: ['id:7'],
    });
    expect(await inputOf(command, ['Notes.scriv'])).toEqual({ project: 'Notes.scriv' });
  });

  it('gives the path to the selector where the command can not leave the selector out', async () => {
    const command = {
      name: 'test',
      meta: {},
      args: selectedArgs,
      input: selectedInput.extend({ file: z.string().optional() }),
    };
    expect(await inputOf(command, ['Notes.scriv', 'file.md'])).toEqual({
      project: 'Notes.scriv',
      selector: ['file.md'],
    });
  });

  it('holds each word of an argument that takes one or more', async () => {
    const command = {
      name: 'test',
      meta: {},
      args: { files: wordsArgument('The files.') },
      input: z.object({ files: z.array(z.string()) }),
    };
    expect(await inputOf(command, ['a.scrformat', 'b.scrformat'])).toEqual({
      files: ['a.scrformat', 'b.scrformat'],
    });
  });

  it('holds each value of an option that repeats, with its place, and the words after --', async () => {
    const command = {
      name: 'test',
      meta: {},
      args: {
        env: repeatedOption({ type: 'string', description: 'A variable.' }),
        name: repeatedOption({ type: 'string', description: 'A name.' }),
      },
      input: z.object({ env: repeatedInput, name: repeatedInput, ...toolArgumentsInput }),
    };
    const rawArgs = ['--env', 'A=1', '--env=B=2', '--', '--env', 'C=3'];
    expect(await inputOf(command, rawArgs)).toEqual({
      env: [
        { value: 'A=1', at: 0 },
        { value: 'B=2', at: 2 },
      ],
      name: [],
      [TOOL_ARGUMENTS]: ['--env', 'C=3'],
    });
  });
});

/**
 * A command whose schema alone decides what it requires. Its help takes `(required)` from the
 * schema, and the command checks its whole input against the schema before it does anything.
 */
import { argsBeforeEnd, defineCommand, written } from '@magicians/command-line/commands';
import type { CommandRun } from '@magicians/command-line/commands';
import type {
  ArgDef,
  ArgsDef,
  CommandContext,
  CommandMeta,
  PositionalArgDef,
  StringArgDef,
} from 'citty';
import { UsageError } from '@magicians/command-line/errors';
import { checkInput, listed } from '@magicians/command-line/input';
import type { InputCommand } from '@magicians/command-line/input';
import { z } from 'zod';

/** What a command with the schema of its input is made of. */
export interface InputCommandParts<T extends ArgsDef, S extends z.ZodObject> {
  /** The whole command line of the command, such as `scriv-tools item add`, as its errors name it. */
  name: string;
  /** What its help says the command does. */
  meta: CommandMeta;
  /** How the command line writes each argument and option, by the keys of `input`. */
  args: T;
  /** The schema of the whole input, which alone decides what the command requires. */
  input: S;
  /** What to do in place of a word too many, as a sentence, where people often give one. */
  extraWord?: (word: string) => string;
  /** What the command does with an input that fits its schema, given the input as the schema parses it. */
  run: (context: CommandContext<T>, input: z.infer<S>) => CommandRun;
}

/** An argument or option as the parser reads it: one the command line can leave out. */
const unrequired = ([key, arg]: [string, ArgDef]) => [key, { ...arg, required: false }];

/**
 * A positional argument that takes more words than one: at most as many as its `words`. Its `form`
 * matches each word that can be one of them. With `canLeaveOut`, the command line can leave it out:
 * it takes no word where the command line gives fewer words than the positional arguments, and the
 * word in its place is not in its form.
 */
export type WordsArgDef = PositionalArgDef & { words: number; form: RegExp; canLeaveOut?: true };

/** A positional argument that takes one word or more: each word that the command line gives. */
export const wordsArgument = (description: string) =>
  ({
    type: 'positional',
    description,
    required: true,
    words: Number.POSITIVE_INFINITY,
    form: /^/,
  }) as const satisfies WordsArgDef;

/** Whether a positional argument takes more words than one. */
const takesWords = (arg: ArgDef): arg is WordsArgDef => 'words' in arg;

/** Whether a positional argument, by its key, takes more words than one. */
const isWordsEntry = (entry: [string, ArgDef]): entry is [string, WordsArgDef] =>
  takesWords(entry[1]);

/**
 * Whether the command line leaves out an argument of several words: one that it can leave out, where
 * it gives fewer words than the `count` positional arguments, and the word in its place, `word`, is
 * not in its form.
 */
const leftOut = (
  { canLeaveOut, form }: WordsArgDef,
  word: string | undefined,
  short: boolean,
): boolean => canLeaveOut === true && short && !form.test(word ?? '');

/**
 * The words of `given` past what the positional arguments `args` take. At most one argument takes
 * several words. With no argument after it, it takes each word up to its number of words. Otherwise it
 * takes its first word, and the words in its form that come one after another from there. Then each
 * argument after it takes the next word. A word past its number of words is too
 * many, and so is each word after the last argument's.
 */
function extraWords(args: readonly ArgDef[], given: readonly string[]): string[] {
  const at = args.findIndex(takesWords);
  const many = args.find(takesWords);
  if (many === undefined) {
    return given.slice(args.length);
  }
  const after = args.length - at - 1;
  if (after === 0) {
    return given.slice(at + many.words);
  }
  const rest = given.slice(at);
  const own = rest.slice(0, Math.max(1, rest.length - after));
  const other = own.findIndex((word, place) => place > 0 && !many.form.test(word));
  const end = other === -1 ? own.length : other;
  return [...rest.slice(many.words, end), ...rest.slice(end + after)];
}

/** The words after `--` in `rawArgs`, or none when it has no `--`. */
function wordsAfterEnd(rawArgs: readonly string[]): readonly string[] {
  return rawArgs.slice(argsBeforeEnd(rawArgs).length + 1);
}

/**
 * The positional words of a command line, as the parser gives them in `words`. With
 * `toolArguments`, the words after `--` in `rawArgs` are a tool's, so they are left out.
 */
function positionalWords(
  words: readonly string[],
  rawArgs: readonly string[],
  toolArguments: boolean,
): readonly string[] {
  const afterEnd = wordsAfterEnd(rawArgs).length;
  return toolArguments && afterEnd > 0 ? words.slice(0, words.length - afterEnd) : words;
}

/** The positional arguments of `args`, by their keys, in their order. */
const positionalOf = (args: ArgsDef): [string, ArgDef][] =>
  Object.entries(args).filter(([, arg]) => arg.type === 'positional');

/**
 * Each positional argument of `args`, by its key, with what it takes of `words`. An argument of
 * one word takes its word, or none. An argument of several words takes the list of its words, or
 * none: its first word, then each word up to those that the arguments after it take from the end.
 * The command checks first that the command line gives no word too many.
 */
function positionalValues(
  args: ArgsDef,
  words: readonly string[],
): Record<string, string | readonly string[] | undefined> {
  const positional = positionalOf(args);
  const found = positional.find(isWordsEntry);
  if (found === undefined) {
    return Object.fromEntries(positional.map(([key], at) => [key, words[at]]));
  }
  const many = positional.indexOf(found);
  const [manyKey, manyArg] = found;
  if (leftOut(manyArg, words[many], words.length < positional.length)) {
    const others = positional.filter(([key]) => key !== manyKey);
    return {
      ...Object.fromEntries(others.map(([key], at) => [key, words[at]])),
      [manyKey]: undefined,
    };
  }
  const after = positional.length - many - 1;
  const end = Math.max(many + 1, words.length - after);
  const taken = words.slice(many, end);
  return Object.fromEntries([
    ...positional.slice(0, many).map(([key], at) => [key, words[at]]),
    [manyKey, taken.length > 0 ? taken : undefined],
    ...positional.slice(many + 1).map(([key], at) => [key, words[end + at]]),
  ]);
}

/** An option that the command line can give more than once: its input holds each of its values. */
type RepeatedArgDef = StringArgDef & { repeats: true };

/** The option `arg`, which the command line can give more than once. */
export const repeatedOption = <Arg extends StringArgDef>(arg: Arg): Arg & { repeats: true } => ({
  ...arg,
  repeats: true,
});

/** Whether an option can repeat. */
const repeats = (arg: ArgDef): arg is RepeatedArgDef => 'repeats' in arg;

/** The input of an option that can repeat: each of its values, in their order. */
export const repeatedInput = z
  .array(
    z.object({
      /** The value, as the command line gives it. */
      value: z.string(),
      /** The place of the option among the command line's words, from 0, for the order of options. */
      at: z.number(),
    }),
  )
  .default([]);

/** One value of an option that can repeat, with its place among the command line's words. */
export type RepeatedValue = z.infer<typeof repeatedInput>[number];

/** The values alone of an option that can repeat, in their order. */
export const valuesOf = (given: readonly RepeatedValue[]): string[] =>
  given.map(({ value }) => value);

/** Each value of the option `--key` before `--` in `rawArgs`, with its place, in order. */
function repeatedValues(key: string, rawArgs: readonly string[]): RepeatedValue[] {
  const option = `--${key}`;
  const words = argsBeforeEnd(rawArgs);
  return words.flatMap((word, at): RepeatedValue[] => {
    if (word === option) {
      // The command line stops at an option with no value, so its value is there.
      return [{ value: words[at + 1]!, at }];
    }
    return word.startsWith(`${option}=`) ? [{ value: word.slice(option.length + 1), at }] : [];
  });
}

/** Each option of `args` that can repeat, by its key, with each of its values in `rawArgs`. */
const repeatedOptions = (args: ArgsDef, rawArgs: readonly string[]) =>
  Object.fromEntries(
    Object.entries(args)
      .filter(([, arg]) => repeats(arg))
      .map(([key]) => [key, repeatedValues(key, rawArgs)]),
  );

/** The key of the input that holds a tool's arguments: the words after `--`. */
export const TOOL_ARGUMENTS = '--';

/** The input of a tool's arguments: the words after `--`, in their order. */
export const toolArgumentsInput = { [TOOL_ARGUMENTS]: z.array(z.string()) } as const;

/**
 * Stops the command `name` on more positional words than its arguments take. Each argument takes
 * one word, or as many as its `words` says. The error names each word too many.
 */
function refuseExtraWords(
  name: string,
  args: ArgsDef,
  given: readonly string[],
  extraWord?: (word: string) => string,
): void {
  const positional = positionalOf(args);
  const extra = extraWords(
    positional.map(([, arg]) => arg),
    given,
  );
  if (extra.length === 0) {
    return;
  }
  const takes =
    positional.length === 0
      ? 'no argument'
      : `only ${listed(
          positional.map(([key, arg]) => written(key, arg)),
          'conjunction',
        )}`;
  const noun = extra.length === 1 ? 'that word' : 'those words';
  const [only, ...more] = extra;
  const use = extraWord && more.length === 0 ? extraWord(only!) : `Leave out ${noun}.`;
  throw new UsageError(
    `${name} takes ${takes}, so it does not take ${listed(extra, 'conjunction')}. ${use}`,
    positional.map(([key]) => key),
  );
}

/**
 * A command that checks its input against its schema before it runs, and gives its run the input
 * as the schema parses it. The parser requires nothing, so an input that leaves out what the schema
 * requires reaches the check, which names each value. First it stops on more positional words than
 * its arguments take. The input holds each positional argument as {@link positionalValues} gives
 * it, and each option that can repeat with each of its values. When the schema takes
 * {@link TOOL_ARGUMENTS}, the words after `--` are a tool's, such as a linter's: none of them is
 * a word too many, none of them fills a positional argument, and the input holds them there.
 */
export function defineInputCommand<T extends ArgsDef, S extends z.ZodObject>({
  name,
  meta,
  args,
  input,
  extraWord,
  run,
}: InputCommandParts<T, S>): InputCommand<T> {
  const parsed: T = Object.fromEntries(Object.entries(args).map(unrequired));
  const toolArguments = TOOL_ARGUMENTS in input.shape;
  return {
    ...defineCommand({
      meta,
      args: parsed,
      // The run checks the words itself, since an argument can take several (see: refuseExtraWords).
      takesMoreWords: true,
      run: (context: CommandContext<T>) => {
        const words = positionalWords(context.args._, context.rawArgs, toolArguments);
        refuseExtraWords(name, args, words, extraWord);
        const given = {
          ...context.args,
          ...positionalValues(args, words),
          ...repeatedOptions(args, context.rawArgs),
          ...(toolArguments ? { [TOOL_ARGUMENTS]: wordsAfterEnd(context.rawArgs) } : {}),
        };
        return run(context, checkInput(name, input, given, args));
      },
    }),
    input,
  };
}

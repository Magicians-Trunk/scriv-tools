/** The images that image tags in custom separators name. */
import { UnsupportedError } from '../project/unsupported.ts';
import { BoundText } from '../rtf/bound-text.ts';
import type { CompileFormat } from './compile-format.ts';
import { IMAGE, imagePlaceholder } from './placeholder-images.ts';
import type { ImageInput } from './placeholder-images.ts';
import { partsText, placeholderText, readPlaceholders } from './placeholder-syntax.ts';
import type { Placeholder } from './placeholder-syntax.ts';
import type { PreparedSection } from './section.ts';
import type { LeftOut } from './left-out.ts';
import { chosenSeparators, filledFor } from './section-separators.ts';
import type { Separators } from './section-layout.ts';
import type { TextStepName } from './text-steps.ts';

/** A custom separator, with the placeholders filled in that the compile can fill in. */
export interface FilledSeparator {
  /** The text that the compile writes, with a mark on each image that it names. */
  text: BoundText;
  /** Each placeholder that stays as typed, or why it does. */
  left: string[];
}

/** Each separator with a placeholder, by its text as the format has it. */
export type FilledSeparators = ReadonlyMap<string, FilledSeparator>;

/** What a placeholder of a separator writes, or what a warning says of it where it stays as typed. */
export type TagText = { text: string | BoundText } | { left: string };

/** Whether a placeholder is an image tag. */
export const isImageTag = (tag: Placeholder): boolean =>
  tag.name.toLowerCase() === IMAGE && tag.slashes === 0;

/**
 * What a separator holds for a stop on what it names: it stays as typed, and the warning says why.
 *
 * @throws Any other error, as it is.
 */
export function leftFor(error: unknown): TagText {
  if (error instanceof UnsupportedError) {
    return { left: error.feature };
  }
  throw error;
}

/**
 * What an image tag of a separator writes.
 *
 * @param input - The project, and the source of its images.
 * @param tag - The placeholder. One that is no image tag stays as typed.
 * @throws Error When the look for the image's file fails, as the files give it.
 */
export async function imageTagText(input: ImageInput, tag: Placeholder): Promise<TagText> {
  const typed = placeholderText(tag);
  if (!isImageTag(tag)) {
    return { left: typed };
  }
  if (tag.argument.some(({ kind }) => kind === 'placeholder')) {
    return { left: `${typed}, which holds another placeholder` };
  }
  try {
    const value = await imagePlaceholder(input, partsText(tag.argument));
    if (typeof value === 'object' && !(value instanceof BoundText)) {
      return { left: value.unsupported };
    }
    return value === undefined
      ? { left: `${typed}, which names no image that the compile finds` }
      : { text: value };
  } catch (error) {
    return leftFor(error);
  }
}

/**
 * Fills in the placeholders of a separator.
 *
 * @param typed - The separator, as the format has it.
 * @param textOf - What each placeholder writes.
 * @returns The separator, or nothing where it has no placeholder.
 */
export async function filledSeparator(
  typed: string,
  textOf: (tag: Placeholder) => Promise<TagText>,
): Promise<FilledSeparator | undefined> {
  const left: string[] = [];
  const written: (string | BoundText)[] = [];
  const parts = readPlaceholders(typed);
  for (const part of parts) {
    if (part.kind === 'text') {
      written.push(part.text);
      continue;
    }
    const value = await textOf(part);
    if ('left' in value) {
      left.push(value.left);
    }
    written.push('text' in value ? value.text : placeholderText(part));
  }
  return parts.some(({ kind }) => kind === 'placeholder')
    ? { text: BoundText.join(written), left }
    : undefined;
}

/**
 * Fills in the image tags of some separators, in their order. A placeholder that the compile can't
 * fill in stays as typed.
 *
 * @param input - The project, and the source of its images.
 * @param texts - The separators, as the format has them.
 * @returns Each separator with a placeholder.
 * @throws Error When the look for an image's file fails, as the files give it.
 */
async function filledSeparators(
  input: ImageInput,
  texts: Iterable<string>,
): Promise<FilledSeparators> {
  const filled = new Map<string, FilledSeparator>();
  for (const typed of new Set(texts)) {
    const separator = await filledSeparator(typed, (tag) => imageTagText(input, tag));
    if (separator) {
      filled.set(typed, separator);
    }
  }
  return filled;
}

/** The texts of some separators. */
const textsOf = (choices: readonly Separators[]): string[] =>
  choices.flatMap(({ before, between, after }) => [before, between, after ?? '']);

/**
 * The separators among some choices as a compile can write them, where its steps fill in placeholders.
 *
 * @param model - The model.
 * @param chain - The text steps that the compile runs.
 * @param choices - The separators of the layouts and of the format.
 * @throws Error When the look for an image's file fails, as the files give it.
 */
export const separatorsWritten = async (
  model: ImageInput,
  chain: readonly TextStepName[],
  choices: readonly Separators[],
): Promise<FilledSeparators> =>
  chain.includes('late-placeholders')
    ? await filledSeparators(model, textsOf(choices))
    : new Map<string, FilledSeparator>();

/** A compile's format, with its separators filled in, and its sections. */
export interface SeparatedSections {
  /** The compile format. */
  format: CompileFormat;
  /** The sections, in compile order. */
  sections: PreparedSection[];
}

/**
 * Fills in the image tags of the separators that some sections can take: those between them, and those
 * that a compile to many files can write.
 *
 * @param input - The project, and the source of its images.
 * @param format - The compile format.
 * @param sections - The sections.
 * @throws Error When the look for an image's file fails, as the files give it.
 */
export async function withSeparatorImages(
  input: ImageInput,
  format: CompileFormat,
  sections: PreparedSection[],
): Promise<SeparatedSections> {
  const { textSeparators, folderSeparators } = format;
  const own = sections.flatMap(({ layout }) => layout?.separators ?? []);
  const choices = textsOf([textSeparators, folderSeparators, ...own]);
  return {
    format: { ...format, filledSeparators: await filledSeparators(input, choices) },
    sections,
  };
}

/**
 * Takes the placeholders in the separators between some sections that the compile goes on without.
 *
 * @param separated - The sections, in compile order, and the format, with the separators filled in.
 * @param leftOut - Takes each placeholder, with why the compile leaves it as typed.
 */
export function separatorsLeftOut({ format, sections }: SeparatedSections, leftOut: LeftOut): void {
  for (const { text, next } of chosenSeparators(sections, format)) {
    const filled = filledFor(text, next, format);
    const isRun = filled !== undefined || format.filledSeparators !== undefined;
    for (const left of isRun ? (filled?.left ?? []) : placeholdersIn(text)) {
      leftOut.in(next.item.id).add('separators/placeholders', left);
    }
  }
}

/** The placeholders of a text, as written. */
const placeholdersIn = (text: string): string[] =>
  readPlaceholders(text).flatMap((part) =>
    part.kind === 'placeholder' ? [placeholderText(part)] : [],
  );

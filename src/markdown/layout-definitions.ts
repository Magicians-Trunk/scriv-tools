/**
 * The definitions of the pictures that a layout's prefix or suffix holds. The compile writes them at the
 * end of the file for the layout, so an ingest leaves them out of the items' text.
 */
import { definitionOf, imageAddress } from '../document/compiled-images.ts';
import type { CompiledImage } from '../document/compiled-images.ts';
import { ofKind } from '../rtf/bound-marks.ts';
import type { Mark } from '../rtf/bound-marks.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import { literalPattern } from '../compile/literal-pattern.ts';
import type { CompileFormat } from '../compile/compile-format.ts';
import type { SectionLayout } from '../compile/section-layout.ts';
import type { FilledSeparators } from '../compile/separator-images.ts';
import type { ClassifiedConstruct } from './classify-constructs.ts';
import type { ClassifiedSection } from './classify-folder.ts';
import type { LayoutPattern } from './classify-layouts.ts';

/** The syntax that a format writes, which a definition's size follows. */
type Syntax = Pick<CompileFormat, 'usePandocSyntax'>;

const literal = (text: string) => literalPattern(text, false).source;

/** The number that the compile adds to the label of an image that comes again. */
const LABEL_NUMBER = '(?:-\\d+)?';

/** The definition of one image as a pattern over the file's text, under any of its labels. */
function definitionPattern(image: CompiledImage, format: Syntax): RegExp {
  const { flags } = literalPattern('', false);
  const { name, unnamed } = image;
  const address = imageAddress({ file: name });
  const definition = literal(definitionOf(image, format).slice(address.length));
  // The file of a picture with no name takes the name that the compile gives it.
  const source = unnamed
    ? `\\[(?<label>(?<given>[^\\]\\n]+?)${LABEL_NUMBER})\\]: \\k<given>${definition}`
    : `\\[(?<label>${literal(name)}${LABEL_NUMBER})\\]: ${literal(address)}${definition}`;
  return new RegExp(`^${source}$`, flags);
}

/** What a definition reads as. One with a size is no definition to CommonMark, which reads a paragraph. */
const DEFINES: ReadonlySet<ClassifiedConstruct['kind']> = new Set(['definition', 'paragraph']);

/** The images whose definitions a text asks for. */
const definedIn = (marks: readonly Mark[]): CompiledImage[] =>
  marks
    .filter(ofKind('image'))
    .filter(({ as }) => as === 'label')
    .map(({ image }) => image);

/** The definitions of the pictures that a layout holds, as patterns over the file's text. */
export const layoutDefinitions = (
  { prefixMarks, suffixMarks }: SectionLayout,
  format: Syntax,
): RegExp[] =>
  definedIn([...(prefixMarks ?? []), ...(suffixMarks ?? [])]).map((image) =>
    definitionPattern(image, format),
  );

/** The definition of an image that a separator names, and the separator. */
export interface SeparatorDefinition {
  /** The separator, as a pattern over the file's text. */
  separator: RegExp;
  /** The definition, as a pattern over the file's text. */
  definition: RegExp;
}

/** The definitions of the images that some separators name. */
export const separatorDefinitions = (
  filled: FilledSeparators,
  format: Syntax,
): SeparatorDefinition[] =>
  [...filled.values()].flatMap(({ text }) =>
    definedIn(text.marks).map((image) => ({
      separator: numberedPattern(text),
      definition: definitionPattern(image, format),
    })),
  );

/** A text of the compile as a pattern over a file's text, under any label of each image in it. */
function numberedPattern({ text, marks }: BoundText): RegExp {
  let source = '';
  let last = 0;
  for (const { end } of marks.filter(ofKind('image')).filter(({ as }) => as === 'label')) {
    source += `${literal(text.slice(last, end))}${LABEL_NUMBER}`;
    last = end;
  }
  const { flags } = literalPattern('', false);
  return new RegExp(`${source}${literal(text.slice(last))}`, `${flags}g`);
}

/** What a format writes that names pictures: its layouts, and the separators between sections. */
interface FormatPictures {
  patterns: readonly LayoutPattern[];
  separatorDefinitions: readonly SeparatorDefinition[];
}

/** The patterns of the definitions that a section's layout writes. None where it takes no type. */
const writtenBy = (
  { sectionType: choice }: ClassifiedSection,
  patterns: readonly LayoutPattern[],
): readonly RegExp[] =>
  'sectionType' in choice
    ? patterns.find(({ sectionType }) => sectionType === choice.sectionType)!.definitions
    : [];

/**
 * The constructs of a file, with a mark on each definition that the layouts of its sections write. A
 * definition stays where an item's own text names its label, since that is the item's own image.
 *
 * @param text - The file's text.
 * @param constructs - Its constructs.
 * @param sections - Its sections.
 * @param pictures - What the format writes that names pictures.
 */
function withLayoutDefinitions(
  text: string,
  constructs: readonly ClassifiedConstruct[],
  sections: readonly ClassifiedSection[],
  { patterns, separatorDefinitions: between }: FormatPictures,
): ClassifiedConstruct[] {
  const written = [
    ...sections.flatMap((section) => writtenBy(section, patterns)),
    ...between
      .filter(({ separator }) => text.search(separator) >= 0)
      .map(({ definition }) => definition),
  ];
  const names = (name: string) =>
    sections.some(({ text: own }) => own && text.slice(own.start, own.end).includes(`][${name}]`));
  return constructs.map((construct) => {
    if (!DEFINES.has(construct.kind) || written.length === 0) {
      return construct;
    }
    const { start, end } = construct.place;
    const byLayout = written.some((pattern) => {
      const found = pattern.exec(text.slice(start, end));
      return found !== null && !names(found.groups!.label!);
    });
    return byLayout ? { ...construct, byLayout } : construct;
  });
}

/** Whether a section, not a file's first, holds nothing but definitions that the layouts write. */
function holdsOnlyDefinitions(
  text: string,
  { place }: ClassifiedSection,
  constructs: readonly ClassifiedConstruct[],
): boolean {
  let at = place.start;
  for (const { byLayout, place: each } of constructs) {
    if (byLayout && each.start >= at && text.slice(at, each.start).trim() === '') {
      at = each.end;
    }
  }
  return at > place.start && text.slice(at, place.end).trim() === '';
}

/**
 * A file's constructs, with a mark on each definition that a layout writes, and its sections without
 * those that hold such definitions alone.
 *
 * @param text - The file's text.
 * @param found - Its constructs.
 * @param parted - Its sections.
 * @param pictures - What the format writes that names pictures.
 */
export function withoutLayoutDefinitions(
  text: string,
  found: readonly ClassifiedConstruct[],
  parted: readonly ClassifiedSection[],
  pictures: FormatPictures,
): { constructs: ClassifiedConstruct[]; sections: ClassifiedSection[] } {
  const constructs = withLayoutDefinitions(text, found, parted, pictures);
  const sections = parted.filter(
    (section, at) => at === 0 || !holdsOnlyDefinitions(text, section, constructs),
  );
  return { constructs, sections };
}

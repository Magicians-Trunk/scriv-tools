/**
 * The HTML tags in a sentence. A project has no form for one, so a tag alone comes in as raw markup, in
 * a character style, and the text around it keeps its formatting.
 */
import type { Nodes } from 'mdast';
import type { CompileFormat, FoundFormat } from '../compile/compile-format.ts';
import { CHARACTER } from '../compile/compile-format.ts';
import type { BlockPlace } from '../compile/compiled-changes.ts';
import type { ScrivenerModel } from '../project/model.ts';
import type { FileReading, FoundConstruct } from './classify-constructs.ts';
import type { FolderClassification } from './classify-folder.ts';
import { formatForRawStyle, freeStyleName, withStyleIn } from './raw-style.ts';
import type { AddedRawStyle } from './raw-style.ts';
import { tagPlaces } from './tag-places.ts';

/** The name of the style, which a number follows where another style has the name. */
const TAG_STYLE = 'Inline Markup';

/** The format's character style that writes its text as it stands, with no text around it, if any. */
export const tagStyleOf = ({ styles, codeSpanStyle }: CompileFormat): string | undefined =>
  [...styles].find(
    ([name, style]) =>
      style.characterOnly &&
      style.rawMarkup &&
      !style.deleteText &&
      style.prefix === '' &&
      style.suffix === '' &&
      name !== codeSpanStyle,
  )?.[0];

/** A model that can hold a tag, with the style that its format would get, where it has none. */
export interface TagModel {
  model: ScrivenerModel;
  added?: AddedRawStyle;
  /** The format that gets the style, as its file holds it. */
  format?: FoundFormat;
}

/** A model whose format has a style for tags. One that is not the project's own can't take one. */
export async function tagModel(model: ScrivenerModel): Promise<TagModel> {
  if (tagStyleOf(model.format) !== undefined) {
    return { model };
  }
  const found = await formatForRawStyle(model, undefined);
  if (typeof found === 'string') {
    return { model };
  }
  const style = freeStyleName(model, TAG_STYLE);
  return {
    model: withStyleIn(model, found, style, CHARACTER),
    added: { style, format: model.format.name },
    format: found,
  };
}

/** The style for tags among a classification's constructs, where the format did not have it. */
export const addedTagStyle = (
  files: FolderClassification['files'],
  added: AddedRawStyle | undefined,
): AddedRawStyle | undefined =>
  files.some(({ constructs }) =>
    constructs.some(({ style }) => 'style' in style && style.style === added?.style),
  )
    ? added
    : undefined;

/** The tags in the text of a block, each as a run in the style for tags, as `tagPlaces` places them. */
export function tagConstructs(
  { body, from, reading }: FileReading,
  nodes: readonly Nodes[],
  styled: readonly BlockPlace[] = [],
): FoundConstruct[] {
  const style = tagStyleOf(reading.model.format);
  if (style === undefined) {
    return [];
  }
  return tagPlaces(body, nodes, styled).map(({ start, end }) => {
    const place = { start: start + from, end: end + from };
    return {
      construct: {
        kind: 'text',
        place,
        style: { by: 'format', style },
        textFrom: place.start,
        textTo: place.end,
      },
      matched: [],
    };
  });
}

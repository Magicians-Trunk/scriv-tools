/** The link that leads from a compiled section back to its item in Scrivener. */
import { pathToFileURL } from 'node:url';
import type { BinderItem } from '../binder/binder-item.ts';
import type { CompileInput } from '../project/model.ts';
import { BoundText } from '../rtf/bound-text.ts';
import { settingStop } from './register/setting-stop.ts';
import type { TextLayout } from '../document/document-text.ts';
import type { SectionLayout } from './section-layout.ts';

/** The link back of a section, and the line breaks between it and the parts of the section. */
export interface BackLink<T> {
  /** The link, or the ID of the item. */
  text: T;
  /** The line breaks after it, before a part. */
  end: string;
}

/** How the link back to an item starts, before the place of its project and its ID. */
const LINK_START = '[Open in Scrivener](x-scrivener-item://';

/** The ID of an item, where the compile writes that alone, between these. */
const ID_ENDS = ['<ID:', '>'] as const;

/** The line breaks after a link back, which has a paragraph of its own, and after an ID. */
const BREAKS = { link: '\n\n', id: '\n' } as const;

/** What the link back of an item is made from. */
type Leading = {
  settings: Pick<CompileInput['settings'], 'backLinks'> & {
    text: Pick<CompileInput['settings']['text'], 'convertLinks'>;
  };
  project: Pick<CompileInput['project'], 'dir'>;
};

/**
 * The paragraphs that lead back to a document, before the text that an include brings in from it, as
 * Scrivener 3.5.2 writes them.
 *
 * @param input - The settings, and the project.
 * @param id - The binder ID of the included document.
 * @returns The text of each paragraph. None where the option is off.
 * @throws {@link UnsupportedError} Where the compile converts no links, as `backLinkOf` does.
 */
export function backLinkLines(input: Leading, id: string): string[] {
  const back = linkBack(input, id);
  return back ? `${back.text}${back.end}`.split('\n').slice(0, -1) : [];
}

/**
 * What Insert links back to Scrivener in each section writes for an item, as Scrivener 3.5.2 does:
 * a link that opens the item in the project at its place on the disk, or the item's ID alone.
 *
 * @param input - The model as the compile reads it.
 * @param item - The item of the section.
 * @param layout - The section's layout, if it has one.
 * @returns The link, or nothing where the option is off.
 * @throws {@link UnsupportedError} Where no sample shows the link: with no conversion of links, and with
 *   a prefix after the title.
 */
export function backLinkOf(
  input: CompileInput,
  item: BinderItem,
  layout: SectionLayout | undefined,
): BackLink<BoundText> | undefined {
  const back = linkBack(input, item.id);
  if (back && layout?.prefixAfterTitle) {
    throw settingStop(
      'general-options/back-links',
      `a link back to Scrivener in section layout "${layout.name}", which places its prefix after the title`,
      'Turn off Insert links back to Scrivener in each section, or Place prefix after title in the layout',
    );
  }
  return back && { text: BoundText.of(back.text), end: back.end };
}

/** The link back to an item, or its ID. Nothing where the option is off. */
function linkBack({ settings, project }: Leading, id: string): BackLink<string> | undefined {
  const { backLinks, text } = settings;
  if (!backLinks) {
    return undefined;
  }
  if (backLinks === 'id') {
    return { text: ID_ENDS.join(id), end: BREAKS.id };
  }
  if (!text.convertLinks) {
    throw settingStop(
      'general-options/back-links',
      'links back to Scrivener with no conversion of links',
      'Turn on Convert links to MultiMarkdown, or turn off Insert links back to Scrivener in each section',
    );
  }
  const { pathname } = pathToFileURL(project.dir);
  return { text: `${LINK_START}${pathname}?id=${id})`, end: BREAKS.link };
}

/**
 * The fixed text on each side of what a link back says of its item, by what the compile writes, for a
 * reader of a compiled file.
 *
 * @param backLinks - What the compile writes.
 */
export function backLinkEnds(backLinks: 'link' | 'id'): {
  open: string;
  close: string;
  end: string;
} {
  const [open, close] = backLinks === 'id' ? ID_ENDS : [LINK_START, ')'];
  return { open, close, end: BREAKS[backLinks] };
}

/** The line of a section that the text of a part goes under, where spacing before the text shows. */
export function lineAbove(
  { settings }: CompileInput,
  isSubtitled = false,
  isFirst = true,
): TextLayout['under'] {
  if (isSubtitled) {
    return 'subtitle';
  }
  return isFirst && settings.backLinks === 'id' ? 'identifier' : undefined;
}

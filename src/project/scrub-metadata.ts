/** The words of a scrubbed copy's compile metadata swapped through a word map, in the typed model. */
import { compileSettingsXml } from '../compile/compile-xml.ts';
import type { MetadataValue, ProjectMetadata } from '../compile/compile-xml.ts';
import type { Project } from './project.ts';
import { swapWords } from './scrub-words.ts';
import type { WordMap } from './scrub-words.ts';
import { refuseUnknown } from './unsupported.ts';

/** Metadata with the words of its titles, its names and its values swapped by `swap`. */
function swappedMetadata(
  metadata: ProjectMetadata,
  swap: (text: string) => string,
): ProjectMetadata {
  const { authors, surname, forename } = metadata;
  const valued = (it: MetadataValue): MetadataValue => ({ ...it, value: swap(it.value) });
  return {
    ...metadata,
    projectTitle: swap(metadata.projectTitle),
    abbreviatedTitle: swap(metadata.abbreviatedTitle),
    ...(authors && { authors: authors.map((it) => ({ ...it, name: swap(it.name) })) }),
    ...(surname !== undefined && { surname: swap(surname) }),
    ...(forename !== undefined && { forename: swap(forename) }),
    fountainTitlePage: metadata.fountainTitlePage.map(valued),
    mmd: metadata.mmd.map(valued),
  };
}

/**
 * A project's compile settings with the words of their metadata swapped: the titles, the names of
 * the authors, and the values of the title page and of the MultiMarkdown metadata. Placeholders,
 * and the key of each value, stay as written.
 *
 * @param project - The project, as the library reads it.
 * @param words - The word map (see `checkWordMap`).
 * @param missing - Where the function puts each word that the map does not hold. The word stays
 *   as it is.
 * @returns The text of the settings file, or none where the swap changes nothing in it.
 * @throws UnsupportedError when the swap changes settings that hold something the library cannot
 *   write back.
 */
export function swapMetadataWords(
  { compileSettings, unsupported }: Pick<Project, 'compileSettings' | 'unsupported'>,
  words: WordMap,
  missing: Set<string>,
): string | undefined {
  const metadata = compileSettings?.projectSettings.metadata;
  if (compileSettings === undefined || metadata === undefined) {
    return undefined;
  }
  const swapped = compileSettingsXml({
    ...compileSettings,
    projectSettings: {
      ...compileSettings.projectSettings,
      metadata: swappedMetadata(metadata, (text) => swapWords(text, words, missing)),
    },
  });
  if (swapped === compileSettingsXml(compileSettings)) {
    return undefined;
  }
  refuseUnknown('the compile settings', unsupported.compileSettings);
  return swapped;
}

/** The front matter that a file has of its own, apart from its sections. */
import { textStepsBack } from '../compile/text-steps-back.ts';
import type { ClassifiedFile, ClassifiedSection, FolderReading } from './classify-folder.ts';
import { layoutParts } from './layout-fit.ts';
import { showsText } from './layout-pieces.ts';

/** The first section type whose layout writes an untitled item of `text` as it stands, if any. */
function writesAsItStands(reading: FolderReading, text: string): string | undefined {
  const back = textStepsBack(text, reading.chain, reading.model);
  return reading.patterns.find((pattern) => {
    const parts = layoutParts(pattern, back);
    return parts !== undefined && !parts.title && parts.before === '' && !showsText(parts.after);
  })?.sectionType;
}

/**
 * The file's own front matter, which stands before its first section, with the section type whose
 * layout writes it as it stands. None where a section holds it, or there is none.
 */
export function ownFrontMatter(
  reading: FolderReading,
  text: string,
  end: number,
  [first]: readonly ClassifiedSection[],
): Pick<ClassifiedFile, 'frontMatter'> {
  if (end === 0 || first!.place.start < end) {
    return {};
  }
  const sectionType = writesAsItStands(reading, text.slice(0, end));
  return {
    frontMatter: {
      place: { start: 0, end },
      ...(sectionType === undefined ? {} : { sectionType }),
    },
  };
}

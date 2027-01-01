/** What a record keeps of a page that came in only in part. */
import { comparedSides } from './compared-sides.ts';
import { frontHash, frontIn, recordFrom, sharedParts, UNKNOWN_PART } from './text-parts.ts';

/**
 * What the record keeps of a file after an ingest or an uncompile. Each block that the project and the file
 * now share is as both have it. A place that differs stays as the record had it. Where the record had
 * nothing, it says that nothing knows the text of before.
 *
 * @param file - The path of the file, which says whether it is MDX.
 * @param texts - The page as the project compiles it now, and the file.
 * @param record - What the record had of the file.
 * @param isPlain - Whether the compile writes plain punctuation alone.
 */
export function sharedRecord(
  file: string,
  texts: Record<'project' | 'file', string>,
  record: string | undefined,
  isPlain: boolean,
): string {
  const { versions, was } = sharedParts(file, texts, record, isPlain);
  const inProject = new Map(versions.project.parts.map(({ hash, recorded }) => [hash, recorded]));
  const parts = comparedSides(versions.project, versions.file, was).flatMap((step) => {
    if (step.isAlike) {
      return versions.file.parts.slice(step.file.start, step.file.end).map((each) => each.recorded);
    }
    return was === undefined
      ? [UNKNOWN_PART]
      : step.was.map((hash) => (was.recorded.get(hash) ?? inProject.get(hash))!);
  });
  const [ours, theirs] = [frontHash(frontIn(texts.project)), frontHash(frontIn(texts.file))];
  return recordFrom(ours === theirs ? theirs : (was?.front ?? UNKNOWN_PART), parts);
}

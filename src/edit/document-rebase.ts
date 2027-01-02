/**
 * The rebase of one document's change over another's, both made from one version of a project:
 * the edits theirs made, moved to where ours left the document.
 */
import type { ProjectVersion } from '../binder/binder-compare.ts';
import { sharedStyles } from '../compare/project-compare.ts';
import type { DocumentPart, DocumentText } from '../document/document.ts';
import { flatten } from '../project/project.ts';
import { documentFaces } from '../compare/paragraph-faces.ts';
import type { Run } from '../compare/break-regions.ts';
import { withSharedBreaks } from '../compare/shared-breaks.ts';
import { withWordsKept } from '../compare/words-kept.ts';
import { documentEdits, editsFrom, editsOn, makeEdits } from './document-edits.ts';
import { NotFoundError } from './edit-pieces.ts';
import type { Rebased, Ties } from './edit-rebase.ts';
import { leftAlone, rebaseOverText } from './text-rebase.ts';

/** Whether the binder of a version has an item. */
const holds = ({ project }: ProjectVersion, item: string) =>
  flatten(project.binder).some(({ id }) => id === item);

/**
 * Moves theirs' change to one part of one document over ours', both made from the base, as a merge
 * does: the edits to make on ours, and the conflicts, which it leaves out. A list of the base that
 * theirs adds to goes in as the same list in ours. It reads that document of each version, and no
 * other file.
 *
 * @throws {@link NotFoundError} When ours has no item with the ID `item`.
 */
export async function rebaseDocument(
  { base, ours, theirs }: Record<'base' | 'ours' | 'theirs', ProjectVersion>,
  item: string,
  part: DocumentPart,
  ties?: Ties,
): Promise<Rebased> {
  if (!holds(ours, item)) {
    throw new NotFoundError('item', `Ours has no item ${item}.`);
  }
  const text = ({ documents }: ProjectVersion) => documents.promises.text(item, part);
  const was = await text(base);
  const mine = await text(ours);
  const other = holds(theirs, item) ? await text(theirs) : was;
  const shared = sharedStyles(base.project, ours.project);
  const styled = sharedStyles(base.project, theirs.project);
  const read = (versions: Record<'base' | 'ours' | 'theirs', DocumentText>) => ({
    base: documentFaces(shared, versions.base),
    ours: documentFaces(shared, versions.ours),
    theirs: documentFaces(styled, versions.theirs),
  });
  const given = { base: was, ours: mine, theirs: other };
  const faces = read(given);
  const breaks = withSharedBreaks({
    base: { text: was, faces: faces.base },
    ours: { text: mine, faces: faces.ours },
    theirs: { text: other, faces: faces.theirs },
  });
  const versions = breaks?.versions ?? given;
  const sides = breaks ? read(versions) : faces;
  const over = await editsFrom(shared, versions.base, versions.ours, sides.base, {
    beside: sides.theirs,
  });
  const before = documentFaces(styled, versions.base);
  const edits = await editsFrom(styled, versions.base, versions.theirs, before, {
    isAlone: leftAlone(sides, over),
  });
  const every = sharedStyles(ours.project, theirs.project);
  const rebase = async (apart: readonly Run[]) => {
    const rebased = rebaseOverText(sides, edits, over, { ties, apart });
    const { conflicts, kept, partly } = rebased;
    const placed = editsOn(shared, versions.base, versions.ours, rebased.edits);
    const document = structuredClone(versions.ours);
    await makeEdits(every, document, placed);
    const theirsHeld = structuredClone(versions.base);
    await makeEdits(every, theirsHeld, kept);
    const held = { ours: sides.ours, theirs: documentFaces(styled, theirsHeld) };
    return { document, edits: placed, conflicts, met: conflicts, held, partly };
  };
  const { merged } = await withWordsKept(sides, breaks?.apart ?? [], rebase);
  if (!breaks) {
    return { edits: merged.edits, conflicts: merged.conflicts };
  }
  // The edits are to ours with the splits and the joins, so those of theirs go in with them.
  return {
    edits: await documentEdits(every, mine, merged.document),
    conflicts: merged.conflicts.map(breaks.inBase),
  };
}

/** A file taken into its item outside the Draft, and the compile of that item in the Draft, in memory. */
import { withEdits } from '../src/compile/apply-change-set.ts';
import { compileFiles } from '../src/compile/compile-files.ts';
import type { CompileXml } from '../src/compile/compile-xml.ts';
import type { Scrformat } from '../src/compile/scrformat.ts';
import { readForEditing } from '../src/edit/editable.ts';
import { readParagraphs } from '../src/edit/edit-pieces.ts';
import { classifyFolder } from '../src/markdown/classify-folder.ts';
import { ingestByRules } from '../src/markdown/ingest-by-rules.ts';
import type { PicksReading } from '../src/markdown/unsure-files.ts';
import { styleRoles } from '../src/markdown/style-mapping.ts';
import { textBytes } from '../src/project/files.ts';
import { readModel } from '../src/project/model.ts';
import { openInMemory } from '../src/project/project.ts';
import { saveProject } from '../src/project/save.ts';
import { plainText } from '../src/compare/text-compare.ts';
import type { ItemSpec } from './binder-items.ts';
import { noQuestion } from './layout-ingest.ts';
import { withTargetFile } from './compile-project.ts';
import { fixtureFiles } from './fixture.ts';
import type { FixtureStyle } from './fixture.ts';

const FIELD = 'targetfile';
const FILE = 'a.md';
const ROOT = '/docs';

/** What the trip of a file into an item outside the Draft comes to. */
export interface AsideTrip {
  /** The file that the project compiles to, once the item is in the Draft. */
  again: string;
  /** The title of the item. */
  title: string | undefined;
  /** The text of each paragraph of the item, with its style and its space before and after, in points. */
  spaces: [text: string, style: string | undefined, before: number, after: number][];
  /** What the compile writes otherwise, as the classification says it. */
  otherwise: string[];
  /** What the ingest says does not come in. */
  left: string[];
}

const POINT = 20;

/**
 * Takes a file into the item outside the Draft that keeps its path.
 *
 * @param format - The compile format.
 * @param text - The RTF body of the item.
 * @param file - The file.
 * @param item - What else the item has.
 * @param compile - The compile settings.
 * @param styles - The project's styles, beside the fixture's own.
 * @param picksReading - What a person says of a place whose two readings conflict.
 */
export async function asideTrip(
  format: (format: Scrformat) => void,
  text: string,
  file: string,
  item: Partial<ItemSpec> = {},
  compile?: (settings: CompileXml) => void,
  styles?: FixtureStyle[],
  picksReading: PicksReading = noQuestion,
): Promise<AsideTrip> {
  const { dir, files } = fixtureFiles({
    items: [{ id: 'KEPT', title: 'Kept', include: false }],
    topLevel: [{ id: 'ASIDE', title: 'T', text, custom: { [FIELD]: FILE }, ...item }],
    format,
    scrivx: withTargetFile,
    ...(compile === undefined ? {} : { compile }),
    ...(styles === undefined ? {} : { styles }),
  });
  await files.writeAll([[`${ROOT}/${FILE}`, textBytes(file)]]);
  const model = await readModel(await openInMemory(dir, files));
  const roles = styleRoles(model.project);
  const classification = await classifyFolder(model, ROOT, roles);
  const editing = await readForEditing(await openInMemory(dir, files));
  const { project } = editing;
  const [draft] = project.binder;
  const classified = { classification, model, picksReading };
  const result = await ingestByRules(editing, draft!, ROOT, classified, roles, FIELD);
  if (result.problems.length > 0) {
    throw new Error(result.problems.join('\n'));
  }
  // The item goes in the Draft, where the compile writes it.
  draft!.children.push(...project.binder.splice(1, 1));
  await saveProject(project, {
    documents: await withEdits(editing, result.documents, result.edits),
    ...(result.formats ? { formats: result.formats } : {}),
  });
  const now = await readModel(await openInMemory(dir, files));
  const document = await now.documents.promises.text('ASIDE');
  const spaces = readParagraphs(now.project, document).map(
    ({ text: pieces, style, paragraph }): AsideTrip['spaces'][number] => {
      const { spaceBefore = 0, spaceAfter = 0 } = document.paragraphs[paragraph]!.format;
      return [plainText(pieces), style, spaceBefore / POINT, spaceAfter / POINT];
    },
  );
  return {
    again: (await compileFiles(now, FIELD)).files[0]!.text,
    title: now.project.binder[0]!.children.find(({ id }) => id === 'ASIDE')!.title,
    spaces,
    otherwise: classification.files[0]!.otherwise ?? [],
    left: result.leftOut,
  };
}

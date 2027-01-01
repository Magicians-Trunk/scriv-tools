/** Items compiled to a file each, and the files taken into a project with the same format, in memory. */
import { plainText } from '../src/compare/text-compare.ts';
import { withEdits } from '../src/compile/apply-change-set.ts';
import { compileFiles } from '../src/compile/compile-files.ts';
import type { CompileXml } from '../src/compile/compile-xml.ts';
import type { Scrformat } from '../src/compile/scrformat.ts';
import { readParagraphs } from '../src/edit/edit-pieces.ts';
import { readForEditing } from '../src/edit/editable.ts';
import { classifyFolder } from '../src/markdown/classify-folder.ts';
import type { ClassifiedSection } from '../src/markdown/classify-folder.ts';
import { heldNames } from '../src/markdown/ignored-files.ts';
import { landingLevels } from '../src/markdown/landing-levels.ts';
import { ingestByRules } from '../src/markdown/ingest-by-rules.ts';
import type { UnsureCause, UnsurePlace } from '../src/markdown/unsure-places.ts';
import { placeWords } from '../src/markdown/unsure-files.ts';
import type { PicksReading, PlaceQuestion } from '../src/markdown/unsure-files.ts';
import { styleRoles } from '../src/markdown/style-mapping.ts';
import { textBytes } from '../src/project/files.ts';
import { readModel } from '../src/project/model.ts';
import { flatten, openInMemory } from '../src/project/project.ts';
import { saveProject } from '../src/project/save.ts';
import { markupText } from '../src/rtf/markup.ts';
import type { ItemSpec } from './binder-items.ts';
import { withTargetFile } from './compile-project.ts';
import { fixtureFiles } from './fixture.ts';
import type { FixtureStyle } from './fixture.ts';
import { withMarks } from './round-trip.ts';

const FIELD = 'targetfile';
const FILE = 'a.md';
const ROOT = '/docs';

/** Answers each question of an ingest with the reading that the classification goes by. */
export const asTaken: PicksReading = async ({ taken }) => taken;

/** Answers so too, and takes the cause of each question. */
export const taking =
  (asked: UnsureCause[]): PicksReading =>
  async ({ cause, taken }) => {
    asked.push(cause);
    return taken;
  };

/** Fails the test, which expects no question. */
export const noQuestion: PicksReading = (question) => {
  throw new Error(`The test expects no question. ${placeWords(question)}`);
};

/** What the trip of a file comes to. */
export interface IngestTrip {
  /** The file, as the first project compiles to it. */
  file: string;
  /** The file, as the project that took it in compiles to it. */
  again: string;
  /** The title and the paragraphs of each item that the ingest made, in binder order. */
  items: [title: string, ...text: string[]][];
  /** The paragraphs of those items, with bold text between `**` and italic text between `_`. */
  marks: string[];
  /** The style of each of those paragraphs, with whether it is in a list, and its text. */
  paragraphs: [style: string | undefined, text: string][];
  /** What the compile writes otherwise, as the classification says it. */
  otherwise: string[];
  /** The sections of the file, as the classification gives them. */
  sections: ClassifiedSection[];
  /** The style that the format's text gives each block, by the block's own text. */
  styled: [style: string, text: string][];
  /** What the ingest says does not come in. */
  left: string[];
  /** The places that read in two ways, as the classification gives them. */
  unsure: UnsurePlace[];
  /** The places that keep the file out. */
  questions: PlaceQuestion[];
}

/** The files of a project with these items, whose sections each compile to a file. */
const projectOf = (
  items: ItemSpec[],
  format: (format: Scrformat) => void,
  compile: ((settings: CompileXml) => void) | undefined,
  styles: FixtureStyle[] | undefined,
) =>
  fixtureFiles({
    items,
    format,
    scrivx: withTargetFile,
    ...(compile === undefined ? {} : { compile }),
    ...(styles === undefined ? {} : { styles }),
  });

/**
 * Takes a file into a project that holds none of its items.
 *
 * @param format - The format of both projects.
 * @param from - The items that write the file, or its text.
 * @param compile - The compile settings of both projects.
 * @param styles - The styles of both projects, in place of the fixture's own.
 * @param beside - Items of both projects that go in no file, such as an image.
 * @param picksReading - What a person says of a place whose two readings conflict. By default, such a
 *   place fails the test.
 */
export async function ingestTrip(
  format: (format: Scrformat) => void,
  from: ItemSpec[] | string,
  compile?: (settings: CompileXml) => void,
  styles?: FixtureStyle[],
  beside: ItemSpec[] = [],
  picksReading: PicksReading = noQuestion,
): Promise<IngestTrip> {
  let file = from;
  if (typeof file !== 'string') {
    const written = file.map((item) => ({ ...item, custom: { [FIELD]: FILE } }));
    const source = projectOf([...written, ...beside], format, compile, styles);
    const model = await readModel(await openInMemory(source.dir, source.files));
    file = (await compileFiles(model, FIELD)).files[0]!.text;
  }
  const { dir, files } = projectOf(
    [{ id: 'KEPT', title: 'Kept', include: false }, ...beside],
    format,
    compile,
    styles,
  );
  await files.writeAll([[`${ROOT}/${FILE}`, textBytes(file)]]);
  const model = await readModel(await openInMemory(dir, files));
  const roles = styleRoles(model.project);
  const [own] = model.project.binder;
  const landsAt = landingLevels(model, own!, FIELD, await heldNames({ model }, FIELD));
  const classification = await classifyFolder(model, ROOT, roles, { landsAt });
  const editing = await readForEditing(await openInMemory(dir, files));
  const draft = editing.project.binder.find(({ type }) => type === 'DraftFolder')!;
  const classified = { classification, model, picksReading };
  const result = await ingestByRules(editing, draft, ROOT, classified, roles, FIELD);
  if (result.problems.length > 0) {
    throw new Error(result.problems.join('\n'));
  }
  await saveProject(editing.project, {
    documents: await withEdits(editing, result.documents, result.edits),
    ...(result.formats ? { formats: result.formats } : {}),
  });
  const now = await readModel(await openInMemory(dir, files));
  const items: IngestTrip['items'] = [];
  const marks: string[] = [];
  const read: IngestTrip['paragraphs'] = [];
  for (const { id, title = '', metadata } of flatten(now.project.binder)) {
    if (metadata?.custom[FIELD] !== undefined) {
      const document = await now.documents.promises.text(id);
      items.push([title, ...document.paragraphs.map(({ content }) => markupText(content))]);
      const paragraphs = readParagraphs(now.project, document);
      marks.push(...paragraphs.map(({ text }) => text.map(withMarks).join('')));
      read.push(
        ...paragraphs.map(({ style, list, text }): IngestTrip['paragraphs'][number] => [
          list === undefined ? style : `${style ?? 'no style'} in a list`,
          plainText(text),
        ]),
      );
    }
  }
  // A file that stays out compiles to none.
  const again = (await compileFiles(now, FIELD)).files[0]?.text ?? '';
  const { sections, constructs, otherwise = [], unsure = [] } = classification.files[0]!;
  const styled = constructs.flatMap(({ style, textFrom, textTo, place }): IngestTrip['styled'] =>
    style.by === 'format' ? [[style.style, file.slice(textFrom, textTo ?? place.end)]] : [],
  );
  return {
    file,
    again,
    items,
    marks,
    paragraphs: read,
    otherwise,
    sections,
    styled,
    left: result.leftOut,
    unsure,
    questions: result.questions,
  };
}

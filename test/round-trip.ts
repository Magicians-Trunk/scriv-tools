/** A project's round trip: compiled, its file changed, the change brought back, and compiled again. */
import { expect } from 'vite-plus/test';
import { layouts, mmd, titled } from './compile-project.ts';
import type { ItemSpec } from './binder-items.ts';
import { fixtureFiles } from './fixture.ts';
import type { FixtureOptions } from './fixture.ts';
import { commentText } from '../src/document/document.ts';
import type { DocumentText } from '../src/document/document.ts';
import { readParagraphs } from '../src/edit/edit-pieces.ts';
import type { Inline } from '../src/edit/edit-pieces.ts';
import { readModel } from '../src/project/model.ts';
import { openInMemory } from '../src/project/project.ts';
import { saveProject } from '../src/project/save.ts';
import { applyChangeSet } from '../src/compile/apply-change-set.ts';
import type { TieFix } from '../src/compile/apply-change-set.ts';
import { projectMetadata } from '../src/compile/compile-settings.ts';
import type { UnsureMove } from '../src/compile/change-set.ts';
import type { CompileXml, MetadataValue } from '../src/compile/compile-xml.ts';
import { compileModel } from '../src/compile/compile.ts';
import { driftReport } from '../src/compile/drift-report.ts';
import type { Scrformat } from '../src/compile/scrformat.ts';
import { uncompile } from '../src/compile/uncompile.ts';

/** Titled sections with nothing of the layout's around them, and no metadata. */
export function bare(format: Scrformat) {
  titled(false)(format);
  const { textSection } = layouts(format);
  delete textSection.prefix;
  delete textSection.suffix;
  mmd(format).metadata = [];
}

/**
 * Titled sections with the layout's text around them. So no heading opens a file, and the path of a
 * file of two items fits both.
 */
export function wrapped(format: Scrformat) {
  titled(false)(format);
  mmd(format).metadata = [];
}

/** Bare sections, whose paragraph spacing the format turns into empty lines. */
export function spaced(format: Scrformat) {
  bare(format);
  format.transformations!.plainTextConversion = { state: 'On', conversion: 'Para' };
}

/** Bare sections after the project's metadata. */
export function withMetadata(format: Scrformat) {
  bare(format);
  mmd(format).metadata = [{ isProjectMetadataPlaceholder: true, value: '' }];
}

/** Compile settings that keep footnotes. */
export const noted = (settings: CompileXml) =>
  void (settings.projectSettings.options.removeFootnotes = false);

/** Compile settings with these rows of metadata. */
export const metadataOf =
  (...rows: MetadataValue[]) =>
  (settings: CompileXml) =>
    void (settings.projectSettings.metadata!.mmd = rows);

/** The project's metadata in MultiMarkdown's syntax, which has no fences. */
export function unfenced(format: Scrformat) {
  withMetadata(format);
  mmd(format).usePandocSyntax = false;
}

/** A piece of text, with its bold between `**` and its italics between `_`. */
export function withMarks({ text, bold, italic }: Inline): string {
  const strong = bold ? `**${text}**` : text;
  return italic ? `_${strong}_` : strong;
}

/** What a round trip starts from. */
export interface Trip {
  /** Item A as committed, beside item B. */
  a?: Partial<ItemSpec>;
  /** Item B, beside item A. */
  b?: Partial<ItemSpec>;
  /** Item A in the project now. As committed by default. */
  now?: Partial<ItemSpec>;
  /** The items after B. */
  more?: ItemSpec[];
  /** Whether item A is the only one. */
  alone?: boolean;
  /** The fixture's other options. */
  fixture?: Partial<FixtureOptions>;
  /** The project's compile settings now. As committed by default. */
  settings?: FixtureOptions['compile'];
  /** The fix that the person picks for each tie, by its place in the change set's ties. */
  fixes?: ReadonlyMap<number, TieFix>;
  /** The pairs of paragraphs that the person says are two changes. None by default. */
  twoChanges?: readonly UnsureMove[];
  /**
   * A step after Write, such as a formatter, which the whole compile runs on Write's text. The
   * uncompile takes the file as it writes it for its base. None by default.
   */
  pipe?: (written: string) => string;
  /** The language and region of the compile and the uncompile. US English by default. */
  language?: string;
  /** The piece of the compiled file that changes, and what takes its place. */
  change:
    | readonly [piece: string, put: string]
    | readonly [piece: RegExp, put: (found: string) => string];
}

/** A project in memory, read with its compile format, and its folder and files. */
async function opened(a: Partial<ItemSpec>, fixture: Partial<FixtureOptions>, others: ItemSpec[]) {
  const items: ItemSpec[] = [{ id: 'A', title: 'Alpha', text: 'One', ...a }, ...others];
  const { dir, files } = fixtureFiles({ format: bare, ...fixture, items });
  return { dir, files, model: await readModel(await openInMemory(dir, files)) };
}

/**
 * Compiles a project, changes the compiled file, brings the change back, saves the project and
 * compiles it again.
 */
export async function roundTrip({
  a = {},
  b = {},
  now = a,
  more = [],
  alone = false,
  fixture = {},
  settings,
  fixes,
  twoChanges = [],
  pipe = (written) => written,
  language,
  change,
}: Trip) {
  const others = alone ? [] : [{ id: 'B', title: 'Beta', text: 'Bee text', ...b }, ...more];
  const { model: committed } = await opened(a, fixture, others);
  const held = settings ? { ...fixture, compile: settings } : fixture;
  const { dir, files, model } = await opened(now, held, others);
  const compiled = pipe(await compileModel(committed, { language }));
  const [was, put] = change;
  expect(compiled).toMatch(was);
  const file = compiled.replace(was, (found) => (typeof put === 'string' ? put : put(found)));
  const input = {
    twoChanges,
    committed,
    project: model,
    output: 'out.md',
    read: async () => file,
    base: () => compiled,
  };
  const found = await uncompile(input, { language });
  const tieAnswers = [...(fixes ?? [])].map(([at, fix]) => ({
    item: found.ties[at]!.rename.item,
    fix,
  }));
  // A picked tie shows where the comments go, as a run of the command does.
  const set = fixes === undefined ? found : await uncompile({ ...input, tieAnswers }, { language });
  const documents = applyChangeSet(model, set, committed.project, fixes);
  await saveProject(model.project, { documents, now: new Date('2026-12-16T10:00:00Z') });
  const saved = await readModel(await openInMemory(dir, files));
  const text = await saved.documents.promises.text('A');
  /** A document's paragraphs, each footnote in braces. */
  const paragraphsOf = (document: DocumentText) =>
    readParagraphs(saved.project, document).map((paragraph) =>
      paragraph.text.map((piece) => (piece.note ? `{${piece.text}}` : piece.text)).join(''),
    );
  /** A document's paragraphs, with its bold text between `**`. */
  const looksIn = (document: DocumentText) =>
    readParagraphs(saved.project, document).map((paragraph) =>
      paragraph.text
        .filter(({ note }) => note === undefined)
        .map((piece) => (piece.bold ? `**${piece.text}**` : piece.text))
        .join(''),
    );
  /** A document's paragraphs, with its bold text between `**` and its italic text between `_`. */
  const marksIn = (document: DocumentText) =>
    readParagraphs(saved.project, document).map((paragraph) =>
      paragraph.text
        .filter(({ note }) => note === undefined)
        .map(withMarks)
        .join(''),
    );
  const linksIn = (document: DocumentText) => {
    const pieces = readParagraphs(saved.project, document).flatMap((paragraph) => paragraph.text);
    return document.comments.map((comment) => {
      const own = pieces.filter(({ link }) => link?.kind === 'comment' && link.id === comment.id);
      return `${own.map((piece) => piece.text).join('')}: ${commentText(comment)}`;
    });
  };
  const remarks = new Map<string | undefined, string[]>();
  for (const { id, title } of saved.project.binder[0]!.children) {
    remarks.set(title, linksIn(await saved.documents.promises.text(id)));
  }
  return {
    /** The whole compile of the project as committed, before the change. */
    compiled,
    file,
    /** The whole compile of the project with the change set applied. */
    again: pipe(await compileModel(saved, { language })),
    /** Item A's paragraphs, each footnote in braces. */
    text: paragraphsOf(text),
    /** Item B's paragraphs, likewise. */
    beta: alone ? [] : paragraphsOf(await saved.documents.promises.text('B')),
    styles: readParagraphs(saved.project, text).map(({ style }) => style),
    /** Item A's paragraphs, with its bold text between `**`. */
    looks: looksIn(text),
    /** Item A's paragraphs, with its bold text between `**` and its italic text between `_`. */
    marks: marksIn(text),
    /** Item A's notes, likewise. */
    notes: looksIn(await saved.documents.promises.text('A', 'notes')),
    comments: text.comments.map((comment) => commentText(comment)),
    /** The comments of items A and B, each with the words that link to it. */
    linked: [linksIn(text), linksIn(await saved.documents.promises.text('B'))],
    /** The comments of each item right in the Draft folder, by its title, as `linked` has them. */
    remarks: Object.fromEntries(remarks),
    /** The words of each link in item A, in order. */
    links: readParagraphs(saved.project, text).flatMap((paragraph) =>
      paragraph.text.filter(({ link }) => link !== undefined).map((piece) => piece.text),
    ),
    title: saved.project.binder[0]!.children[0]!.title,
    titles: saved.project.binder[0]!.children.map(({ title }) => title),
    /** The titles of the Draft folder's items, each with the titles of its subdocuments. */
    tree: saved.project.binder[0]!.children.map(({ title, children }) => [
      title,
      children.map((child) => child.title),
    ]),
    /** The titles of the items in the Trash. */
    trashed: (saved.project.binder.find(({ type }) => type === 'TrashFolder')?.children ?? []).map(
      ({ title }) => title,
    ),
    metadata: projectMetadata(saved.project),
    report: driftReport(set),
    unsure: set.unsureMoves,
    reasons: set.files.flatMap(({ changes }) =>
      changes.map(({ noMapBack }) => noMapBack?.map(({ reason }) => reason)),
    ),
    first: set.files.flatMap(({ changes }) => changes)[0]?.noMapBack,
  };
}

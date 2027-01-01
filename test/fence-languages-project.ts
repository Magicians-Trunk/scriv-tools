/** Projects for code fences with a language: a fixture whose format's Code Block is as asked. */
import * as path from 'node:path';
import { expect } from 'vite-plus/test';
import { fixtureFiles } from './fixture.ts';
import type { FixtureFiles } from './fixture.ts';
import { readParagraphs } from '../src/edit/edit-pieces.ts';
import { listFormats } from '../src/compile/compile-format.ts';
import { writeScrformat } from '../src/compile/scrformat.ts';
import { applyEdits, readForEditing } from '../src/edit/editable.ts';
import type { EditingModel } from '../src/edit/editable.ts';
import { compileModel } from '../src/compile/compile.ts';
import type { Scrformat } from '../src/compile/scrformat.ts';
import type { FormatStyleModel } from '../src/compile/scrformat-layouts.ts';
import { textBytes } from '../src/project/files.ts';
import type { MemoryFiles } from '../src/project/memory-files.ts';
import { readModel } from '../src/project/model.ts';
import { findItem, indexBinder, openInMemory } from '../src/project/project.ts';
import type { Project } from '../src/project/project.ts';
import { saveProject } from '../src/project/save.ts';
import { ingestMarkdown } from '../src/markdown/ingest.ts';
import { shownParagraphs } from '../src/markdown/item-forms.ts';
import { paragraphsMarkdown } from '../src/markdown/paragraph-blocks.ts';
import { styleRoles } from '../src/markdown/style-mapping.ts';

/** The made-up folder beside each project that holds the Markdown file a test takes in. */
const SOURCE = path.join(path.sep, 'memory', 'source');

/** Puts a Markdown file for item A, `A [A].md`, that says this, beside the project. Gives its path. */
export async function markdownFile(model: EditingModel, markdown: string) {
  const file = path.join(SOURCE, 'A [A].md');
  await model.project.files.writeAll([[file, textBytes(markdown)]]);
  return file;
}

/** Writes text to a file in `files`, as UTF-8. */
export const writeText = (files: MemoryFiles, file: string, text: string) =>
  files.writeAll([[file, textBytes(text)]]);

/** The project a fixture in memory holds, opened anew from its files. */
export const opened = ({ dir, files }: FixtureFiles) => openInMemory(dir, files);

/** The fixture format's Code Block style. */
const codeBlockOf = (format: Scrformat) =>
  format.styles!.find(({ name }) => name === 'Code Block')!;

/** A project in memory whose format's Code Block is changed as given, with item A in it. */
export function project(code: (style: FormatStyleModel, format: Scrformat) => void) {
  return fixtureFiles({
    items: [{ id: 'A', title: 'A', text: 'old' }],
    format: (format) => code(codeBlockOf(format), format),
  });
}

/** A Code Block fenced as given, and not MultiMarkdown's code blocks style. */
export const fencedBy =
  (prefix: string, suffix: string) => (style: FormatStyleModel, format: Scrformat) => {
    style.prefix = prefix;
    style.suffix = suffix;
    delete format.mmd!.codeBlockStyleId;
  };

/** Text beside the elements of a format, which a write of the format would lose. */
const UNREAD = 'Mystery';

/** The file of the format that `secondFormat` gives, in the project's folder. */
export const OTHER_FORMAT = path.join('Settings', 'Compile Formats', 'Other.scrformat');

/**
 * The text of a second compile format, `Other`, which the project does not compile with. Its styles are
 * those of the fixture's format, as `change` leaves them, and it holds what scriv-tools does not know
 * where `unread` says so.
 */
export async function secondFormat(
  held: Project,
  change: (code: FormatStyleModel, format: Scrformat) => void,
  unread = false,
) {
  const [own] = await listFormats(held);
  const model = { ...structuredClone(own!.model), name: 'Other', id: 'OTHER' };
  change(codeBlockOf(model), model);
  const text = writeScrformat(model);
  return unread ? text.replace('</CompileFormat>', `${UNREAD}</CompileFormat>`) : text;
}

export const FENCED_TS = '```ts\nlet x;\n```\n';

/** Takes a file in over item A, and what it comes to. */
async function ingested(model: EditingModel, markdown: string) {
  const draft = findItem(indexBinder(model.project.binder), 'DRAFT');
  return await ingestMarkdown(
    model,
    draft,
    await markdownFile(model, markdown),
    styleRoles(model.project),
  );
}

/** Takes a file in over item A and saves it. Fails on any problem. */
export async function saved(fixture: FixtureFiles, markdown: string, given?: EditingModel) {
  const model = given ?? (await readForEditing(await opened(fixture)));
  const result = await ingested(model, markdown);
  expect(result.problems).toEqual([]);
  const documents = await applyEdits(model.project, model.documents.promises, result.edits);
  await saveProject(model.project, {
    documents,
    ...(result.formats ? { formats: result.formats } : {}),
  });
  return result;
}

export const compiled = async (fixture: FixtureFiles) =>
  await compileModel(await readModel(await opened(fixture)), { onLeftAsWritten: () => {} });

/** Item A's paragraphs as Markdown, read again from the project. */
export async function markdownOf(fixture: FixtureFiles) {
  const { project: held, documents } = await readForEditing(await opened(fixture));
  const roles = styleRoles(held);
  return paragraphsMarkdown(
    shownParagraphs(readParagraphs(held, await documents.promises.text('A')), roles),
    roles,
  );
}

/** The refusal of item A, as ingest gives it. */
export const refusalOf = async (fixture: FixtureFiles, markdown = FENCED_TS) =>
  ingested(await readForEditing(await opened(fixture)), markdown);

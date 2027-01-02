import * as path from 'pathe';
import { describe, expect, it } from 'vite-plus/test';
import {
  blank,
  compiled,
  FIELD,
  modelOf,
  put,
  ROOT,
  titledTexts,
} from '../../test/ingested-folder.ts';
import type { Blank } from '../../test/ingested-folder.ts';
import type { BinderItem } from '../binder/binder-item.ts';
import { withEdits } from '../compile/apply-change-set.ts';
import { findFormatFile } from '../compile/compile-format.ts';
import { readFormatDesign } from '../compile/format-design.ts';
import type { FormatDesign } from '../compile/format-design.ts';
import { setDesign } from '../compile/format-edit.ts';
import { ingestNewFiles } from '../compile/new-files-in.ts';
import { uncompile } from '../compile/uncompile.ts';
import { plainDocument } from '../document/document.ts';
import { textBytes, utf8Text } from '../project/files.ts';
import type { Project } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import type { ItemDocumentsChange } from '../project/save-types.ts';
import { newProjectLike } from '../project/section-copy.ts';
import { classifyFolder } from './classify-folder.ts';
import { ingestByRules } from './ingest-by-rules.ts';
import { ingestMarkdown } from './ingest.ts';
import { styleRoles } from './style-mapping.ts';

const PAGE = '# One\n\nText one.\n\n# Two\n\nText two.\n';
const LISTS = '# One\n\n* a\n* b\n\n# Two\n\n> said\n\n# Three\n\n```ts\nlet a;\n```\n\n# Four\n';

/** The Draft folder of a new project, and the empty document in it. */
function draftOf({ binder }: Project) {
  const draft = binder.find(({ type }) => type === 'DraftFolder')!;
  return { draft, first: draft.children[0]! };
}

/** Takes a folder or a file in as a program of the library does, with nothing set before. */
async function takenIn(held: Blank, source = ROOT, format = 'GitHub') {
  const model = await modelOf(held, format);
  const roles = styleRoles(model.project);
  const classification = await classifyFolder(model, source, roles);
  const { draft } = draftOf(model.project);
  const classified = { classification, model };
  const result = await ingestByRules(model, draft, source, classified, roles, FIELD);
  await saveProject(model.project, {
    documents: await withEdits(model, result.documents, result.edits),
    formats: result.formats ?? [],
  });
  return { result, otherwise: classification.files.flatMap((each) => each.otherwise ?? []) };
}

/** Changes the design of the format that the project compiles with, and saves it. */
const designed =
  (change: (was: FormatDesign) => Partial<FormatDesign>) => async (project: Project) => {
    const format = await findFormatFile(project);
    setDesign(project, format, change(readFormatDesign(format)));
    await saveProject(project, { formats: [format] });
  };

describe('the first files of a blank project', () => {
  it.each(['GitHub', 'MultiMarkdown'])('keep their empty lines in %s', async (format) => {
    const held = await blank({ 'a.md': PAGE, 'b/c.md': PAGE });
    const { otherwise } = await takenIn(held, ROOT, format);
    expect(otherwise).toEqual([]);
    expect(await compiled(held, format)).toEqual({ 'a.md': PAGE, 'b/c.md': PAGE });
  });

  it('keep them where one file comes in alone', async () => {
    const held = await blank({ 'a.md': PAGE });
    await takenIn(held, path.join(ROOT, 'a.md'));
    expect(await compiled(held)).toEqual({ 'a.md': PAGE });
  });

  it('keep them after lists, quotes and code in a language', async () => {
    const held = await blank({ 'a.md': LISTS });
    await takenIn(held);
    expect(await compiled(held)).toEqual({ 'a.md': LISTS });
  });

  it('keep them where `ingestMarkdown` takes their classification', async () => {
    const held = await blank({ 'a.md': PAGE });
    const model = await modelOf(held, 'GitHub');
    const { project } = model;
    const roles = styleRoles(project);
    const source = { classification: await classifyFolder(model, ROOT, roles), model };
    const { draft } = draftOf(project);
    const taken = await ingestMarkdown(model, draft, ROOT, roles, FIELD, source);
    const documents = await withEdits(model, new Map(), taken.edits);
    await saveProject(project, { documents, formats: taken.formats ?? [] });
    expect(await compiled(held)).toEqual({ 'a.md': PAGE });
  });

  it('keep them where each file is one item', async () => {
    const held = await blank({ 'a.md': LISTS });
    const model = await modelOf(held, 'GitHub');
    const { project } = model;
    const { draft } = draftOf(project);
    const taken = await ingestMarkdown(model, draft, ROOT, styleRoles(project), FIELD);
    const documents = await withEdits(model, new Map(), taken.edits);
    await saveProject(project, { documents, formats: taken.formats ?? [] });
    expect(await compiled(held)).toEqual({ 'a.md': LISTS });
  });

  it('come in where the project has no format to compile with', async () => {
    const held = await blank({ 'a.md': PAGE });
    const { project, ...model } = await modelOf(held, 'GitHub');
    delete project.compileSettings;
    const { draft } = draftOf(project);
    const from = { ...model, project };
    const taken = await ingestMarkdown(from, draft, ROOT, styleRoles(project), FIELD);
    expect(taken.edits).not.toEqual([]);
    expect(taken.formats).toBeUndefined();
  });

  it('keep them where an uncompile takes them in', async () => {
    const held = await blank({ 'a.md': PAGE });
    const [committed, project] = [await modelOf(held, 'GitHub'), await modelOf(held, 'GitHub')];
    const read = async (file: string) => utf8Text(await held.files.promises.readFile(file)).text;
    const { newFiles } = await uncompile({ committed, project, output: ROOT, read });
    const roles = styleRoles(project.project);
    const { edits, formats = [] } = await ingestNewFiles(project, newFiles, ROOT, roles);
    const documents = await withEdits(project, new Map(), edits);
    await saveProject(project.project, { documents, formats });
    expect(await compiled(held)).toEqual({ 'a.md': PAGE });
  });

  it('say what they change in the format', async () => {
    const { result } = await takenIn(await blank({ 'a.md': PAGE }));
    expect(result.passedOver).toEqual([
      expect.stringContaining('The compile format "GitHub" now keeps the empty lines of the files'),
    ]);
  });

  it('change it for an empty file too, so that the next files keep their lines', async () => {
    const held = await blank({ 'a.md': '' });
    await takenIn(held);
    await put(held, { 'b.md': PAGE });
    const { result } = await takenIn(held);
    expect(result.formats).toBeUndefined();
    expect(await compiled(held)).toEqual({ 'a.md': '', 'b.md': PAGE });
  });

  it('leave the format as it is where none comes in', async () => {
    const { result } = await takenIn(await blank({ 'a.txt': PAGE }));
    expect(result.formats).toBeUndefined();
  });
});

/** The page, with the empty line more that a format with an empty line between sections writes. */
const ONE_MORE = '# One\n\nText one.\n\n\n# Two\n\nText two.\n';

/** Gives a document of a new project other parts than its text, as a person does in the Inspector. */
const noted =
  (of: (project: Project) => BinderItem, document: ItemDocumentsChange) =>
  async (project: Project): Promise<void> => {
    await saveProject(project, { documents: new Map([[of(project).id, document]]) });
  };

const draftItem = (project: Project) => draftOf(project).draft;
const firstItem = (project: Project) => draftOf(project).first;
const NOTES = { notes: plainDocument('My plan.') };
const SYNOPSIS = { synopsis: 'My plan.' };

/** Gives the empty document of a new project text. */
async function written(project: Project) {
  const text = plainDocument('Mine.');
  await saveProject(project, {
    documents: new Map([[draftOf(project).first.id, { content: text }]]),
  });
}

describe('files that come into a project in use', () => {
  it.each<[string, (project: Project) => void | Promise<void>, string]>([
    ['text', written, PAGE],
    ['a title', (project) => void (draftOf(project).first.title = 'Mine'), ONE_MORE],
    ['notes of the Draft folder', noted(draftItem, NOTES), ONE_MORE],
    ['a synopsis of the Draft folder', noted(draftItem, SYNOPSIS), ONE_MORE],
    ['notes of the empty document', noted(firstItem, NOTES), ONE_MORE],
    ['a synopsis of the empty document', noted(firstItem, SYNOPSIS), ONE_MORE],
    ['no document at all', (project) => void (draftItem(project).children = []), ONE_MORE],
    [
      'a style with another name',
      (project) => void (project.styles.find(({ name }) => name === 'Caption')!.name = 'Mine'),
      ONE_MORE,
    ],
    [
      'an option of the compile',
      (project) =>
        void (project.compileSettings!.projectSettings.options.removeTrailingWhitespace = true),
      ONE_MORE,
    ],
    ['another layout for its sections', titledTexts, ONE_MORE],
    [
      'a page break between sections',
      designed(({ textSeparators }) => ({
        textSeparators: { ...textSeparators, before: 'PageBreak', between: 'PageBreak' },
      })),
      '# One\n\nText one.\n\n\n----\n\n# Two\n\nText two.\n',
    ],
    [
      'another setting of the format',
      designed(() => ({ removeSmartPunctuation: false })),
      ONE_MORE,
    ],
  ])('leave its format as it is, for %s', async (_, change, now) => {
    const held = await blank({ 'a.md': PAGE }, change);
    const { result } = await takenIn(held);
    expect(result.formats).toBeUndefined();
    expect((await compiled(held))['a.md']).toBe(now);
  });

  it('leave its format as it is where a format of the project cannot be read', async () => {
    const held = await blank({ 'a.md': PAGE });
    const broken = path.join(held.dir, 'Settings', 'Compile Formats', 'MultiMarkdown.scrformat');
    await held.files.writeAll([[broken, textBytes('no format')]]);
    expect((await takenIn(held)).result.formats).toBeUndefined();
  });

  it('leave its format as it is where it was made to compile as another one', async () => {
    const source = await modelOf(await blank({}), 'GitHub');
    const like = await newProjectLike(source.project, '/made', 'Like', 'Adas-Mac');
    const held = { dir: like.dir, files: like.files };
    await put(held, { 'a.md': PAGE });
    expect((await takenIn(held)).result.formats).toBeUndefined();
    expect((await compiled(held))['a.md']).toBe(ONE_MORE);
  });
});

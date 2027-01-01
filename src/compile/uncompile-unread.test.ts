import * as path from 'pathe';
import { describe, expect, it } from 'vite-plus/test';
import { MEMORY_FOLDER } from '../../test/fixture-folder.ts';
import { layouts, titled, withTargetFile } from '../../test/compile-project.ts';
import { fixtureFiles } from '../../test/fixture.ts';
import type { FixtureOptions } from '../../test/fixture.ts';
import { refusalOf, unreadFiles } from '../../test/unread-project.ts';
import { plainText } from '../compare/text-compare.ts';
import { readParagraphs } from '../edit/edit-pieces.ts';
import { readTextAsync, textBytes } from '../project/files.ts';
import { isFailedRead } from '../project/held-files.ts';
import { readModel } from '../project/model.ts';
import { openInMemory } from '../project/project.ts';
import { compileFiles } from './compile-files.ts';
import { compileModel } from './compile.ts';
import { changedModel } from './changed-model.ts';
import { driftLines } from './drift-lines.ts';
import { driftReport } from './drift-report.ts';
import { movedItems } from './moved-files.ts';
import type { Scrformat } from './scrformat.ts';
import { uncompile } from './uncompile.ts';

/** The compiled file of a compile to one file, beside the project. */
const OUT = path.join(MEMORY_FOLDER, 'out.md');

/** Titled sections with nothing of the layout's around them. */
function bare(format: Scrformat) {
  titled(false)(format);
  const { textSection } = layouts(format);
  delete textSection.prefix;
  delete textSection.suffix;
}

/** Alpha, with a title, and U, with none, each with notes that the compile does not write. */
const OPTIONS: FixtureOptions = {
  format: bare,
  items: [
    { id: 'A', title: 'Alpha', text: 'First words', notes: 'A note' },
    { id: 'U', text: 'Paper Boats', notes: 'U note' },
  ],
};

/** The fixture's model, with each of its documents held by its path alone. */
async function unreadDocuments() {
  const fixture = fixtureFiles(OPTIONS);
  const unread = unreadFiles(fixture);
  const model = await readModel(await openInMemory(fixture.dir, unread.files));
  unread.asked.length = 0;
  return { model, ...unread };
}

/** What a call that stopped says, which must be a read that failed. */
async function stoppedBy(call: Promise<unknown>): Promise<string> {
  const failed: unknown = await call.then(
    () => undefined,
    (error: unknown) => error,
  );
  expect(isFailedRead(failed)).toBe(true);
  return String(failed);
}

describe('the files of a moved file, held by their path alone', () => {
  it('reads the text of an item with no title alone, to name its file in a folder', async () => {
    const { model, asked } = await unreadDocuments();
    const [alpha, untitled] = model.project.binder[0]!.children;
    alpha!.metadata!.custom.targetfile = 'old';
    untitled!.metadata!.custom.targetfile = 'old';
    expect(await movedItems(model, 'targetfile', ['A', 'U'], 'new/paper-boats.md')).toEqual([
      { item: 'A', noMapBack: [{ reason: 'folder-target', value: 'old' }] },
      { item: 'U', targetFile: 'new' },
    ]);
    expect(asked).toEqual(['Files/Data/U/content.rtf']);
  });

  it('stops on a read that fails, which names its file', async () => {
    const { model, locked } = await unreadDocuments();
    locked.add('Files/Data/U/content.rtf');
    model.project.binder[0]!.children[1]!.metadata!.custom.targetfile = 'old';
    const failed = await stoppedBy(movedItems(model, 'targetfile', ['U'], 'new/paper-boats.md'));
    expect(failed).toContain(refusalOf('Files/Data/U/content.rtf'));
  });
});

describe("the drift report's lines over files held by their path alone", () => {
  /** A report of a change to the text of each item. */
  const report = driftReport({
    was: [],
    files: [
      {
        file: 'out.md',
        changes: [{ part: { kind: 'text', item: 'A' } }, { part: { kind: 'text', item: 'U' } }],
      },
    ],
    items: [],
    documents: [],
    ties: [],
    unsureMoves: [],
    unsureWords: [],
    sections: [],
    unsureLinks: [],
    unsureHeadings: [],
    unsureComments: [],
    moved: [],
    newFiles: [],
    gone: [],
    now: { items: new Map(), texts: new Map(), compiled: new Map() },
  });

  it('reads the text of an item with no title alone', async () => {
    const { model, asked } = await unreadDocuments();
    expect(await driftLines(report, model.project.binder, model.documents.promises)).toEqual([
      'out.md: a change to the text of "Alpha" [A] maps back to its item.',
      'out.md: a change to the text of "Paper Boats" [U] maps back to its item.',
    ]);
    expect(asked).toEqual(['Files/Data/U/content.rtf']);
  });

  it('stops on a read that fails, and calls no item untitled', async () => {
    const { model, locked } = await unreadDocuments();
    locked.add('Files/Data/U/content.rtf');
    const failed = await stoppedBy(
      driftLines(report, model.project.binder, model.documents.promises),
    );
    expect(failed).toContain(refusalOf('Files/Data/U/content.rtf'));
  });
});

/**
 * The project with its compiled file changed, and each file that no compile reads held by its path
 * alone: the compiled file and the notes.
 */
async function changedFile() {
  const { dir, files: held } = fixtureFiles(OPTIONS);
  const markdown = await compileModel(await readModel(await openInMemory(dir, held)));
  expect(markdown).toContain('First words');
  await held.writeAll([[OUT, textBytes(markdown.replace('First words', 'Other words'))]]);
  const { files, asked, locked } = unreadFiles({ dir, files: held });
  for (const file of held.all().keys()) {
    if (file !== OUT && !file.includes('/notes.')) {
      await files.promises.readFile(file);
    }
  }
  asked.length = 0;
  const model = await readModel(await openInMemory(dir, files));
  const run = () =>
    uncompile({
      committed: model,
      project: model,
      output: OUT,
      read: (file) => readTextAsync(files.promises, file),
    });
  return { run, asked, locked, model, out: path.relative(dir, OUT) };
}

describe('uncompile over files held by their path alone', () => {
  it('reads the compiled file, and no document that the compile does not write', async () => {
    const { run, asked, model, out } = await changedFile();
    const { items } = await run();
    expect(items.map(({ item }) => item)).toEqual(['A']);
    const paragraphs = readParagraphs(model.project, items[0]!.text!.document);
    expect(paragraphs.map(({ text }) => plainText(text))).toEqual(['Other words']);
    expect(asked).toEqual([out]);
  });

  it('stops on a compiled file whose read fails, and takes it for no file that went', async () => {
    const { run, locked, out } = await changedFile();
    locked.add(out);
    expect(await stoppedBy(run())).toContain(refusalOf(out));
  });

  it('stops on a document whose read fails, and takes it for no change that cannot map back', async () => {
    const { model, locked } = await unreadDocuments();
    locked.add('Files/Data/A/content.rtf');
    const failed = await stoppedBy(
      uncompile({ committed: model, project: model, output: OUT, read: async () => 'Other' }),
    );
    expect(failed).toContain('Files/Data/A/content.rtf');
  });
});

/** The output folder with a new file in it, which the project's files hold by its path alone. */
async function newFile() {
  const docs = path.join(MEMORY_FOLDER, 'docs');
  const { dir, files: held } = fixtureFiles({
    ...OPTIONS,
    scrivx: withTargetFile,
    items: [{ id: 'A', title: 'Alpha', text: 'First words', custom: { targetfile: 'a.md' } }],
  });
  const [only] = (await compileFiles(await readModel(await openInMemory(dir, held)), 'targetfile'))
    .files;
  const added = path.join(docs, 'new.md');
  await held.writeAll([[added, textBytes('New words')]]);
  const { files, asked, locked } = unreadFiles({ dir, files: held });
  for (const file of held.all().keys()) {
    if (file !== added) {
      await files.promises.readFile(file);
    }
  }
  asked.length = 0;
  const model = await readModel(await openInMemory(dir, files));
  const run = () =>
    uncompile({
      committed: model,
      project: model,
      output: docs,
      read: async () => only!.text,
    });
  return { run, asked, locked, added: path.relative(dir, added) };
}

describe('the output folder of a compile to many files', () => {
  it('classifies a new file, which it reads then', async () => {
    const { run, asked, added } = await newFile();
    expect((await run()).newFiles.map(({ classified }) => classified.file)).toEqual(['new.md']);
    expect(asked).toEqual([added]);
  });

  it('stops on a new file whose read fails', async () => {
    const { run, locked, added } = await newFile();
    locked.add(added);
    expect(await stoppedBy(run())).toContain(refusalOf(added));
  });

  it('lists no new file where a file is at its path, and not a folder', async () => {
    const docs = path.join(MEMORY_FOLDER, 'docs');
    const { dir, files } = fixtureFiles({
      ...OPTIONS,
      scrivx: withTargetFile,
      items: [{ id: 'A', title: 'Alpha', text: 'First words', custom: { targetfile: 'a.md' } }],
    });
    const model = await readModel(await openInMemory(dir, files));
    const [only] = (await compileFiles(model, 'targetfile')).files;
    await files.writeAll([[docs, textBytes('No folder')]]);
    const set = await uncompile({
      committed: model,
      project: model,
      output: docs,
      read: async () => only!.text,
    });
    expect(set.newFiles).toEqual([]);
  });
});

describe('changedModel', () => {
  it('gives each part of the item, and the rest as the model has it', async () => {
    const { dir, files } = fixtureFiles(OPTIONS);
    const model = await readModel(await openInMemory(dir, files));
    const text = await model.documents.promises.text('U');
    const { promises } = changedModel(model, 'A', { text, synopsis: 'In brief' }).documents;
    expect(await promises.text('A')).toEqual(text);
    expect(await promises.text('A')).not.toBe(text);
    expect(await promises.text('A', 'notes')).toEqual(
      await model.documents.promises.text('A', 'notes'),
    );
    expect(await promises.text('U')).toEqual(text);
    expect([await promises.synopsis('A'), await promises.synopsis('U')]).toEqual(['In brief', '']);
  });
});

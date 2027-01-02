import * as path from 'pathe';
import { describe, expect, it } from 'vite-plus/test';
import { layouts, mmd, titled, withTargetFile } from '../../test/compile-project.ts';
import { fencedBy } from '../../test/fence-languages-project.ts';
import { MEMORY_FOLDER } from '../../test/fixture-folder.ts';
import { fixtureFiles } from '../../test/fixture.ts';
import type { FixtureFiles } from '../../test/fixture.ts';
import { noted } from '../../test/round-trip.ts';
import type { ItemSpec } from '../../test/binder-items.ts';
import type { BinderItem } from '../binder/binder-item.ts';
import { applyEdits } from '../edit/editable.ts';
import { styleRoles } from '../markdown/style-mapping.ts';
import { textBytes } from '../project/files.ts';
import { readModel } from '../project/model.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { openInMemory } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import type { Scrformat } from './scrformat.ts';
import type { CompileXml } from './compile-xml.ts';
import { compileFiles } from './compile-files.ts';
import { ingestNewFiles } from './new-files-in.ts';
import { uncompile } from './uncompile.ts';
import { refusalOf, unreadVersion } from '../../test/unread-project.ts';
import { classifyFolder } from '../markdown/classify-folder.ts';

/** The output folder of the compile to many files, in the project's files in memory. */
const DOCS = path.join(MEMORY_FOLDER, 'docs');

/** Two items, each compiled to a file of its own. */
const ITEMS: ItemSpec[] = [
  { id: 'A', title: 'Alpha', text: 'First words', custom: { targetfile: 'a.md' } },
  { id: 'B', title: 'Beta', text: 'Bee words', custom: { targetfile: 'b.md' } },
];

/** Titles as headings, with nothing of the layout's around a section, and no metadata. */
function bare(format: Scrformat) {
  titled(false)(format);
  const { textSection } = layouts(format);
  delete textSection.prefix;
  delete textSection.suffix;
  mmd(format).metadata = [];
}

/** Bare sections, a Code Block in a fence of backticks, and a raw markup style. */
function fencedRaw(format: Scrformat) {
  bare(format);
  fencedBy('```\n', '\n```\n')(
    format.styles!.find(({ name }) => name === 'Code Block')!,
    format,
  );
  format.styles!.push({ name: 'Raw', id: 'F-RAW', type: 'Para', rawMarkup: true });
}

/** The project as its files hold it now. */
const modelOf = async ({ dir, files }: FixtureFiles) => readModel(await openInMemory(dir, files));

/** The text that the compile writes to each file, by its path from the output folder. */
const compiled = async (project: FixtureFiles) =>
  new Map(
    (await compileFiles(await modelOf(project), 'targetfile')).files.map(({ name, text }) => [
      name,
      text,
    ]),
  );

/**
 * The project of ITEMS, its compile in DOCS, and the new files beside it, by their paths from
 * DOCS. `change` changes the model that reads them, and `replacements` are those of the project. Takes the change set's new files in, and saves what that comes to.
 */
async function takenIn(
  added: Record<string, string>,
  format: (format: Scrformat) => void = bare,
  change: (model: ScrivenerModel) => ScrivenerModel = (model) => model,
  replacements: CompileXml['projectSettings']['replacements'] = [],
) {
  const compile = (settings: CompileXml) => {
    noted(settings);
    settings.projectSettings.replacements = replacements;
  };
  const project = fixtureFiles({ items: ITEMS, scrivx: withTargetFile, format, compile });
  const held = new Map(
    [...(await compiled(project)), ...Object.entries(added)].map(([name, text]) => [
      path.join(DOCS, name),
      text,
    ]),
  );
  for (const [file, text] of held) {
    await project.files.writeAll([[file, textBytes(text)]]);
  }
  const model = change(await modelOf(project));
  const committed = change(await modelOf(project));
  const set = await uncompile({
    committed,
    project: model,
    output: DOCS,
    read: async (file) => held.get(file),
  });
  const taken = await ingestNewFiles(model, set.newFiles, DOCS, styleRoles(model.project));
  await saveProject(model.project, {
    documents: await applyEdits(model.project, model.documents.promises, taken.edits),
    ...(taken.formats ? { formats: taken.formats } : {}),
  });
  return { project, set, taken };
}

/** The Draft's items, each by its title and TargetFile. */
async function draftOf(project: FixtureFiles) {
  const draft = (await modelOf(project)).project.binder.find(({ type }) => type === 'DraftFolder')!;
  return draft.children.map(({ title, metadata }: BinderItem) => [
    title,
    metadata?.custom.targetfile,
  ]);
}

/** The items of the project whose documents an ingest of `count` new files asks for, in order. */
async function askedFor(count: number): Promise<string[]> {
  const fixture = fixtureFiles({ items: ITEMS, scrivx: withTargetFile, format: bare });
  for (let at = 0; at < count; at += 1) {
    await fixture.files.writeAll([
      [path.join(DOCS, `new-${at}.md`), textBytes(`# New ${at}\n\nWords.\n`)],
    ]);
  }
  const whole = await modelOf(fixture);
  const { files } = await classifyFolder(whole, DOCS, styleRoles(whole.project));
  const asked: string[] = [];
  const { documents } = whole;
  const text: typeof documents.promises.text = async (id, part) => {
    asked.push(id);
    return await documents.promises.text(id, part);
  };
  const model = {
    ...whole,
    documents: { ...documents, promises: { ...documents.promises, text } },
  };
  const newFiles = files.map((classified) => ({
    file: path.join(DOCS, classified.file),
    targetFile: classified.file,
    classified,
    items: [],
  }));
  const { problems } = await ingestNewFiles(model, newFiles, DOCS, styleRoles(model.project));
  expect(problems).toEqual([]);
  return asked.filter((id) => ITEMS.some((item) => item.id === id));
}

describe('ingestNewFiles', () => {
  it('takes each new file in last in the Draft folder, with its path as its TargetFile', async () => {
    const page = '# New page\n\nIts text';
    const { project, set, taken } = await takenIn({ 'guide/new.md': page });
    expect(set.newFiles.map(({ file }) => file)).toEqual([path.join(DOCS, 'guide/new.md')]);
    expect(taken.problems).toEqual([]);
    expect(taken).not.toHaveProperty('formats');
    expect(await draftOf(project)).toEqual([
      ['Alpha', 'a.md'],
      ['Beta', 'b.md'],
      ['New page', 'guide/new.md'],
    ]);
    expect((await compiled(project)).get('guide/new.md')).toBe(page);
  });

  it('takes in the footnotes of a new file, with their text', async () => {
    const { project, taken } = await takenIn({
      'new.md': '# New page\n\nOne word[^1] here\n\n[^1]: A small note.\n',
    });
    expect(taken.problems).toEqual([]);
    const page = (await compiled(project)).get('new.md')!;
    expect(page).toMatch(/One word\[\^[^\]]+\] here/);
    expect(page).toMatch(/\[\^[^\]]+\]: A small note\./);
  });

  it('takes a footnote of each section of a new file in to its own item', async () => {
    const { project, taken } = await takenIn({
      'new.md': '# One\n\nAn ant[^a].\n\n# Two\n\nA bee[^b].\n\n[^a]: Small.\n\n[^b]: Loud.\n',
    });
    expect(taken.problems).toEqual([]);
    expect((await draftOf(project)).map(([title]) => title)).toEqual([
      'Alpha',
      'Beta',
      'One',
      'Two',
    ]);
    const page = (await compiled(project)).get('new.md')!;
    expect(page).toMatch(/An ant\[\^[^\]]+\]\.\n\n# Two\n\nA bee\[\^[^\]]+\]\./);
    expect(page).toMatch(/: Small\.\n+\[\^[^\]]+\]: Loud\./);
  });

  it('leaves out a file that a replacement stops, and gives the format no style for it', async () => {
    const { project, taken } = await takenIn(
      { 'bad.md': '# Bad\n\nQarked\n\nNot in  \nat all.', 'good.md': '# Good\n\nIn.' },
      bare,
      undefined,
      [{ replace: '| m', with: 'Q' }],
    );
    expect(taken.problems).toEqual([
      {
        file: path.join(DOCS, 'bad.md'),
        problems: [
          'bad.md: A replacement runs across the end of "| ", which the style Marked writes, in "Qarked". So the ingest can\'t tell that text from the paragraph\'s own.',
        ],
      },
    ]);
    expect(taken).not.toHaveProperty('formats');
    expect(taken).not.toHaveProperty('rawStyle');
    expect(await draftOf(project)).toEqual([
      ['Alpha', 'a.md'],
      ['Beta', 'b.md'],
      ['Good', 'good.md'],
    ]);
  });

  it.each([
    ['front matter', '---\ntitle: One\n---\n\n# Hard\n\nWords.'],
    ['a hard line break', '# Hard\n\nOne  \ntwo.'],
    ['a footnote that nothing refers to', '# Hard\n\nOne\n\n[^1]: A small note.'],
    ['a footnote of more than plain text', '# Hard\n\nOne[^1]\n\n[^1]: A **bold** note.'],
  ])(
    "leaves out a file with %s, and says what to do, where the format is not the project's own",
    async (_, page) => {
      const pages = { 'good.md': '# Good\n\nIn.', 'hard.md': page };
      const { project, taken } = await takenIn(pages, bare, (model) => ({
        ...model,
        format: { ...model.format, file: '/formats/Other.scrformat' },
      }));
      expect(taken.problems).toEqual([
        {
          file: path.join(DOCS, 'hard.md'),
          problems: [
            'hard.md: The compile format "Fixture Format" has no raw markup style, which keeps text that has no place in a project as it stands. It is not one of the project\'s own formats, so no style can come into it. Import it into the project with `scriv-tools format import`, and give it a name that no other format has with `--name`. Where the project sets the layouts of its section types, set them for that name too, with `scriv-tools format assign`. Commit the project. Then run this command again, and give `--format` that name.',
          ],
        },
      ]);
      expect(taken).not.toHaveProperty('formats');
      expect((await draftOf(project)).map(([title]) => title)).toEqual(['Alpha', 'Beta', 'Good']);
    },
  );

  it("gives the format a new file's language style, and its front matter the raw markup style", async () => {
    const page = '---\ntitle: Code\n---\n\n# Code\n\n```ts\nlet x;\n```\n';
    const { project, taken } = await takenIn({ 'code.md': page }, fencedRaw);
    expect(taken.problems).toEqual([]);
    expect(taken.formats?.map(({ name }) => name)).toEqual(['Fixture Format']);
    expect(await draftOf(project)).toEqual([
      ['Alpha', 'a.md'],
      ['Beta', 'b.md'],
      [undefined, 'code.md'],
      ['Code', 'code.md'],
    ]);
    expect((await compiled(project)).get('code.md')).toBe(page);
  });

  it('gives a format the language styles of every file', async () => {
    const pages = {
      'js.md': '# Two\n\n```js\nlet y;\n```\n',
      'ts.md': '# One\n\n```ts\nlet x;\n```\n',
    };
    const { project, taken } = await takenIn(pages, fencedRaw);
    expect(taken.problems).toEqual([]);
    const output = await compiled(project);
    expect(output.get('js.md')).toBe(pages['js.md']);
    expect(output.get('ts.md')).toBe(pages['ts.md']);
  });

  it('asks for no document of the project again for each more file', async () => {
    const one = await askedFor(1);
    expect(one).not.toEqual([]);
    expect(await askedFor(8)).toEqual(one);
  });

  it.each(['one.md', 'two.md'])('takes no file in where the read of %s fails', async (name) => {
    const fixture = fixtureFiles({ items: ITEMS, scrivx: withTargetFile, format: fencedRaw });
    const pages = { 'one.md': '# B\n\n```ts\nlet x;\n```\n', 'two.md': '# C\n' };
    for (const [file, text] of Object.entries(pages)) {
      await fixture.files.writeAll([[path.join(DOCS, file), textBytes(text)]]);
    }
    // The classification reads the files of a project of its own, so the ingest reads them first.
    const whole = await readModel(await openInMemory(fixture.dir, fixture.files));
    const { files } = await classifyFolder(whole, DOCS, styleRoles(whole.project));
    const newFiles = files.map((classified) => ({
      file: path.join(DOCS, classified.file),
      targetFile: classified.file,
      classified,
      items: [],
    }));
    const { project, documents, locked } = await unreadVersion(fixture);
    const model = { ...(await readModel(project)), documents };
    const roles = styleRoles(project);
    const held = structuredClone({ binder: project.binder, styles: project.styles, roles });
    locked.add(`../docs/${name}`);
    await expect(ingestNewFiles(model, newFiles, DOCS, roles)).rejects.toThrow(
      refusalOf(`../docs/${name}`),
    );
    expect({ binder: project.binder, styles: project.styles, roles }).toEqual(held);
  });
});

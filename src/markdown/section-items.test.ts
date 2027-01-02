import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { spaced } from '../../test/round-trip.ts';
import { SPACED_RAW } from '../../test/spaced-raw.ts';
import { fixtureFiles } from '../../test/fixture.ts';
import { link } from '../../test/rtf-builder.ts';
import type { ItemSpec } from '../../test/binder-items.ts';
import type { FixtureFiles, FixtureOptions } from '../../test/fixture.ts';
import { MEMORY_FOLDER } from '../../test/fixture-folder.ts';
import { layouts, titled, withTargetFile } from '../../test/compile-project.ts';
import type { DocumentText } from '../document/document.ts';
import { plainDocument } from '../document/document.ts';
import { linkAddress } from '../rtf/link-target.ts';
import { textLinks } from '../rtf/text-links.ts';
import { withEdits } from '../compile/apply-change-set.ts';
import { compileFiles } from '../compile/compile-files.ts';
import { readForEditing } from '../edit/editable.ts';
import { textBytes } from '../project/files.ts';
import { readModel } from '../project/model.ts';
import { findItem, indexBinder, openInMemory } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import type { Project } from '../project/project.ts';
import type { ChangeSet } from '../compile/change-set.ts';
import { classifyFolder } from './classify-folder.ts';
import { ingestMarkdown } from './ingest.ts';
import { styleRoles } from './style-mapping.ts';
import { NO_HTML } from './markdown-refusals.ts';

/** The folder of Markdown files beside the project, in its files in memory. */
const ROOT = path.join(MEMORY_FOLDER, 'markdown');

/** Titles as headings by the item's level, and no prefix or suffix of the Text Section layout. */
const HEADINGS: FixtureOptions['format'] = (format) => {
  titled(false)(format);
  const { textSection } = layouts(format);
  textSection.prefix = undefined;
  textSection.suffix = undefined;
};

/** The project as its files hold it now. */
const modelOf = async ({ dir, files }: FixtureFiles) => readModel(await openInMemory(dir, files));

/** A project with a TargetFile field, whose Draft holds `items`, with the files in its folder. */
async function projectWith(
  items: ItemSpec[],
  held: Record<string, string>,
  options: Partial<FixtureOptions> = {},
): Promise<FixtureFiles> {
  const project = fixtureFiles({ items, scrivx: withTargetFile, format: HEADINGS, ...options });
  for (const [name, text] of Object.entries(held)) {
    await project.files.writeAll([[path.join(ROOT, name), textBytes(text)]]);
  }
  return project;
}

/**
 * What one intake under the Draft with the classification gives: by the TargetFile field, unless
 * `tied` is false. With `notesApart`, the footnotes at the end of a file are in no section.
 */
async function ingested(project: FixtureFiles, tied = true, source = ROOT, notesApart = false) {
  const field = tied ? 'targetfile' : undefined;
  const model = await modelOf(project);
  const classification = await classifyFolder(model, source, styleRoles(model.project), {
    notesApart,
  });
  const editing = await readForEditing(await openInMemory(project.dir, project.files));
  const draft = findItem(indexBinder(editing.project.binder), 'DRAFT');
  const roles = styleRoles(editing.project);
  const before = stateOf(editing.project);
  const result = await ingestMarkdown(editing, draft, source, roles, field, {
    classification,
    model,
  });
  const after = stateOf(editing.project);
  if (result.problems.length === 0) {
    const documents = await withEdits(editing, result.documents ?? new Map(), result.edits);
    await saveProject(editing.project, { documents });
  }
  return { result, before, after };
}

/** What an intake can change in the project in memory: its binder, styles and custom fields. */
const stateOf = ({ binder, styles, customFields }: Project) =>
  structuredClone({ binder, styles, customFields });

/** The text that the compile writes to each file. */
const compiled = async (project: FixtureFiles) =>
  new Map(
    (await compileFiles(await modelOf(project), 'targetfile')).files.map(({ name, text }) => [
      name,
      text,
    ]),
  );

/** The Draft's items as titles, each with those under it. */
async function outline(project: FixtureFiles): Promise<unknown[]> {
  const draft = findItem(indexBinder((await modelOf(project)).project.binder), 'DRAFT');
  const of = (items: typeof draft.children): unknown[] =>
    items.map(({ title, children }) => (children.length > 0 ? [title, of(children)] : title));
  return of(draft.children);
}

const ONE = 'one.md';

/** Three items that compile to one file: one under the first, and one beside it. */
const NESTED: ItemSpec[] = [
  {
    id: 'A',
    title: 'Alpha',
    section: 'T-SECTION',
    custom: { targetfile: ONE },
    text: 'First.',
    children: [
      {
        id: 'B',
        title: 'Beta',
        section: 'T-SECTION',
        custom: { targetfile: ONE },
        text: 'Second.',
      },
    ],
  },
  { id: 'C', title: 'Gamma', section: 'T-SECTION', custom: { targetfile: ONE }, text: 'Third.' },
];

describe('ingestMarkdown: a file of sections', () => {
  it('takes each section in to an item of its own, nested by its level, so the compile writes the file again', async () => {
    const text = (await compiled(await projectWith(NESTED, {}))).get(ONE)!;
    expect(text).toBe('# Alpha\n\nFirst.\n\n## Beta\n\nSecond.\n\n# Gamma\n\nThird.');
    const project = await projectWith([], { [ONE]: text });
    expect((await ingested(project)).result.problems).toEqual([]);
    expect(await outline(project)).toEqual([['Alpha', ['Beta']], 'Gamma']);
    expect((await compiled(project)).get(ONE)).toBe(text);
  });
});

/** The fixture's format with a style that the compile writes as it stands: the raw markup style. */
const RAW_ONLY: FixtureOptions['format'] = (format) => {
  format.styles!.push({ name: 'Raw', id: 'F-RAW', type: 'Para', rawMarkup: true });
};

/** Empty lines around each paragraph, those of the raw markup style too. */
const SPACED_ONLY: FixtureOptions['format'] = (format) => {
  spaced(format);
  format.styles!.push({ ...SPACED_RAW });
};

/** Titles as headings, and the raw markup style. */
const RAW: FixtureOptions['format'] = (format) => {
  HEADINGS(format);
  RAW_ONLY(format);
};

/** As RAW, where each layout writes text of its own after the section's. */
const ENDED: FixtureOptions['format'] = (format) => {
  RAW(format);
  for (const layout of format.sectionLayouts) {
    layout.suffix = { document: plainDocument(' End.') };
  }
};

/**
 * The ingest of `text` into the project of NESTED: the uncompile's change set, and the Draft's
 * outline after the ingest applies it, which is NESTED's own where the set changes no item.
 */
async function againWith(text: string, after: unknown[] = [['Alpha', ['Beta']], 'Gamma']) {
  const project = await projectWith(NESTED, { [ONE]: text });
  const { result } = await ingested(project);
  expect(result).toMatchObject({ problems: [], edits: [], added: [] });
  expect(await outline(project)).toEqual(after);
  return { set: result.uncompiled!, project };
}

/** Where each link of a document goes. */
const linksOf = ({ paragraphs }: DocumentText) =>
  paragraphs.flatMap(({ content }) => textLinks(content).map(({ link: to }) => linkAddress(to)));

/** Why each change of the one file cannot map back, by its item and part. */
const reasonsOf = ({ files }: ChangeSet) =>
  files[0]!.changes.flatMap(({ part, noMapBack }) =>
    noMapBack === undefined
      ? []
      : [['item' in part ? `${part.item} ${part.kind}` : part.kind, noMapBack[0]!.reason]],
  );

describe('ingestMarkdown: the items of a file of sections', () => {
  it('gives each item its section type', async () => {
    const text = (await compiled(await projectWith(NESTED, {}))).get(ONE)!;
    const project = await projectWith([], { [ONE]: text });
    await ingested(project);
    const draft = findItem(indexBinder((await modelOf(project)).project.binder), 'DRAFT');
    const [alpha, gamma] = draft.children;
    expect(
      [alpha, alpha!.children[0], gamma].map((item) => item!.metadata?.sectionType?.id),
    ).toEqual(['T-SECTION', 'T-SECTION', 'T-SECTION']);
  });

  it('reads every other file that the compile writes as unchanged, where one file comes in', async () => {
    const two: ItemSpec = { id: 'T', title: 'Two', custom: { targetfile: 'two.md' }, text: 'Own.' };
    const project = await projectWith([...NESTED, two], {
      [ONE]: '# Alpha\n\nFirst, now.\n\n## Beta\n\nSecond.\n\n# Gamma\n\nThird.',
      'two.md': 'Changed.',
    });
    const { files, items, documents } = (await ingested(project, true, path.join(ROOT, ONE))).result
      .uncompiled!;
    // Only one.md's change comes back, and two.md's own text stays as the project holds it.
    expect(files.map(({ file }) => path.basename(file))).toEqual([ONE]);
    expect(items.map(({ item }) => item)).toEqual(['A']);
    expect(documents).toEqual([]);
  });

  it('gives an inserted section to a new document, through the uncompile, and renames no item', async () => {
    const text = '# Alpha\n\nFirst.\n\n## New\n\nFresh.\n\n## Beta\n\nSecond.\n\n# Gamma\n\nThird.';
    const { set, project } = await againWith(text, [['Alpha', ['New', 'Beta']], 'Gamma']);
    expect(set.items).toEqual([]);
    expect(set.documents.map(({ item, place }) => [item.title, place])).toEqual([
      ['New', { under: 'A' }],
    ]);
    // The ingest applies the change set, so the project compiles to the file again.
    expect((await compiled(project)).get(ONE)).toBe(text);
  });

  it('gives a link to the new document that its words go to', async () => {
    const [one, here] = [link('https://one.test', 'one'), link('https://here.test', 'here')];
    const alpha: ItemSpec = { ...NESTED[0]!, text: `First ${one}.\\par See ${here} x.` };
    const now =
      '# Alpha\n\nFirst [one](https://one.test).\n\n## New\n\nSee here x.\n\n## Beta\n\nSecond.\n\n# Gamma\n\nThird.';
    const project = await projectWith([alpha, NESTED[1]!], { [ONE]: now });
    const { result } = await ingested(project);
    const { documents, items } = result.uncompiled!;
    expect(documents.map(({ text }) => linksOf(text))).toEqual([['https://here.test']]);
    expect(items.map(({ text }) => linksOf(text!.document))).toEqual([['https://one.test']]);
    expect(result.left).toEqual([expect.stringContaining('the link "here"')]);
  });

  it("names a removed section's item as gone, through the uncompile, with its fixes", async () => {
    const { set } = await againWith('# Alpha\n\nFirst.\n\n# Gamma\n\nThird.');
    expect(set.items).toEqual([]);
    expect(reasonsOf(set)).toEqual([
      ['B title', 'section-gone'],
      ['B text', 'section-gone'],
    ]);
  });

  it("reads a moved section as the uncompile does, and gives no other item the section's text", async () => {
    const { set } = await againWith('# Gamma\n\nThird.\n\n# Alpha\n\nFirst.\n\n## Beta\n\nSecond.');
    expect(set.items).toEqual([]);
    expect(reasonsOf(set)).toEqual([
      ['layout', 'before-sections'],
      ['layout', 'before-sections'],
      ['C title', 'section-gone'],
      ['C text', 'section-gone'],
    ]);
  });

  it("refuses a file of more than one item's text without the field that ties its items", async () => {
    const project = await projectWith([], { [ONE]: '# Alpha\n\nFirst.\n\n# Gamma\n\nThird.' });
    const { result, before, after } = await ingested(project, false);
    expect(result.problems).toEqual([
      "one.md holds more than one item's text. Give the custom field that holds each file's path, which ties each of its items to it.",
    ]);
    expect(after).toEqual(before);
  });

  it('takes a file of one section in without the field, with the title its layout writes, and keeps it', async () => {
    const project = await projectWith([], { [ONE]: '# Alpha\n\nFirst.' });
    const { result } = await ingested(project, false);
    expect(result.problems).toEqual([]);
    expect(await outline(project)).toEqual(['Alpha']);
    // The ID in the file's new name finds the item next time, and its name does not set the title.
    expect(result.renames).toHaveLength(1);
    const { from, to } = result.renames[0]!;
    await project.files.writeAll([[to, await project.files.promises.readFile(from)]]);
    await project.files.writeAll([[from, undefined]]);
    expect((await ingested(project, false)).result.added).toEqual([]);
    expect(await outline(project)).toEqual(['Alpha']);
  });
});

describe('ingestMarkdown: front matter', () => {
  it('takes the front matter in to an item before the sections, so the compile writes it again', async () => {
    const text = '---\ntitle: One\n---\n\n# Alpha\n\nFirst.';
    const project = await projectWith([], { [ONE]: text }, { format: RAW });
    expect((await ingested(project)).result.problems).toEqual([]);
    expect(await outline(project)).toEqual([undefined, 'Alpha']);
    expect((await compiled(project)).get(ONE)).toBe(text);
    // In again, the file is the compile's own, so the uncompile finds no change.
    const again = (await ingested(project)).result;
    expect(again.uncompiled).toBeUndefined();
    expect(again).toMatchObject({ added: [], edits: [], left: [] });
  });

  it('gives the front matter no section type where no layout writes it as it stands', async () => {
    const text = '---\ntitle: One\n---\n\nBody.';
    const project = await projectWith([], { [ONE]: text }, { format: RAW_ONLY });
    expect((await ingested(project)).result.problems).toEqual([]);
    const draft = findItem(indexBinder((await modelOf(project)).project.binder), 'DRAFT');
    expect(draft.children.map((each) => each.metadata?.sectionType?.id)).toEqual([undefined]);
  });

  it('gives an item of front matter no section type where each layout writes more', async () => {
    const text = '---\ntitle: One\n---\n\n# Alpha\n\nFirst. End.';
    const project = await projectWith([], { [ONE]: text }, { format: ENDED });
    expect((await ingested(project)).result.problems).toEqual([]);
    const draft = findItem(indexBinder((await modelOf(project)).project.binder), 'DRAFT');
    expect(draft.children).toHaveLength(2);
    expect(draft.children[0]!.metadata?.sectionType).toBeUndefined();
  });

  it.each([
    ['nothing refers to', 'First.\n\n[^1]: A note.', '[^1]: A note.'],
    ['holds bold text', 'First[^1].\n\n[^1]: A **bold** note.', '[^1]: A **bold** note.'],
  ])('refuses a footnote that %s, apart from its section, with its text', async (_, text, note) => {
    const project = await projectWith([], { [ONE]: `# Alpha\n\n${text}` });
    const { result, before, after } = await ingested(project, true, ROOT, true);
    expect(result.problems).toEqual([
      expect.stringContaining(`one.md: The footnote "${note}" can't come in.`),
    ]);
    expect(after).toEqual(before);
  });

  it('refuses front matter where the format has no raw markup style', async () => {
    const project = await projectWith([], { [ONE]: '---\ntitle: One\n---\n\n# Alpha\n\nFirst.' });
    const { result, before, after } = await ingested(project);
    expect(result.problems).toEqual([
      "one.md: its front matter can't come in, since the format has no raw markup style to write it as it stands.",
    ]);
    expect(after).toEqual(before);
  });

  it("refuses front matter that the format's raw markup style would put empty lines in", async () => {
    const held = { [ONE]: '---\ntitle: One\n---\n\n# Alpha\n\nFirst.' };
    const project = await projectWith([], held, { format: SPACED_ONLY });
    const { result, before, after } = await ingested(project);
    expect(result.problems).toEqual([expect.stringContaining('space around each paragraph')]);
    expect(after).toEqual(before);
  });
});

describe('ingestMarkdown: all or nothing', () => {
  it('changes nothing where one file of the folder stops the intake', async () => {
    const project = await projectWith([], { 'a.md': '# Alpha\n\nFirst.', 'b.md': '<div>x</div>' });
    const { result, before, after } = await ingested(project);
    expect(result.problems).toEqual([`b.md: "<div>x</div>" has no place. ${NO_HTML}`]);
    expect(after).toEqual(before);
  });

  it('changes nothing where a replacement runs across the text that a style writes', async () => {
    const project = await projectWith(
      [],
      { [ONE]: 'Qarked' },
      {
        format: undefined,
        compile: (settings) => {
          settings.projectSettings.replacements = [{ replace: '| m', with: 'Q' }];
        },
      },
    );
    const { result, before, after } = await ingested(project);
    expect(result.problems).toEqual([
      'one.md: A replacement runs across the end of "| ", which the style Marked writes, in "Qarked". So the ingest can\'t tell that text from the paragraph\'s own.',
    ]);
    expect(after).toEqual(before);
  });
});

describe('ingestMarkdown: MDX and layouts', () => {
  it('reads the title that a <$title> placeholder in the layout writes, so the compile keeps it', async () => {
    const item: ItemSpec = {
      id: 'A',
      title: 'Setup',
      section: 'T-HEADING',
      custom: { targetfile: ONE },
      text: 'Intro.',
    };
    const text = (await compiled(await projectWith([item], {}, { format: undefined }))).get(ONE)!;
    expect(text).toBe('[Setup]\nIntro.');
    const project = await projectWith([], { [ONE]: text }, { format: undefined });
    expect((await ingested(project)).result.problems).toEqual([]);
    expect(await outline(project)).toEqual(['Setup']);
    expect((await compiled(project)).get(ONE)).toBe(text);
  });

  it.each(['two.mdx', 'two.MDX', 'two.MD'])(
    'takes %s in, as the classification reads it, and the compile writes it again',
    async (file) => {
      const project = await projectWith([], { [file]: 'Body.' }, { format: undefined });
      expect((await ingested(project)).result.problems).toEqual([]);
      expect(await outline(project)).toEqual(['two']);
      // A TargetFile that ends in .mdx names the file, as one that ends in .md does, in any case.
      expect([...(await compiled(project)).keys()]).toEqual([file]);
    },
  );

  it("takes an item with no text in from a section of only its layout's text", async () => {
    const item: ItemSpec = {
      id: 'A',
      title: 'One',
      section: 'T-SECTION',
      custom: { targetfile: ONE },
    };
    const text = (await compiled(await projectWith([item], {}, { format: undefined }))).get(ONE)!;
    const project = await projectWith([], { [ONE]: text }, { format: undefined });
    expect((await ingested(project)).result.problems).toEqual([]);
    expect((await compiled(project)).get(ONE)).toBe(text);
  });

  it("takes off the text that the section's layout writes before and after the item's own", async () => {
    const item: ItemSpec = {
      id: 'A',
      title: 'One',
      section: 'T-SECTION',
      custom: { targetfile: ONE },
      text: 'Body.',
    };
    const text = (await compiled(await projectWith([item], {}, { format: undefined }))).get(ONE)!;
    expect(text).toBe('::: {file="one.md"}\n\nBody.\n\n:::');
    const project = await projectWith([], { [ONE]: text }, { format: undefined });
    expect((await ingested(project)).result.problems).toEqual([]);
    expect((await compiled(project)).get(ONE)).toBe(text);
  });
});

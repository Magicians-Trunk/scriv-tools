import { describe, expect, it, vi } from 'vite-plus/test';
import { newBinderItem } from '../binder/binder-item.ts';
import { projectDocuments, readDocumentText } from '../document/document.ts';
import type { ProjectDocuments } from '../document/document.ts';
import { insertParagraphs } from '../edit/edit.ts';
import { EditError, readParagraphs } from '../edit/edit-pieces.ts';
import type { Inline, NewParagraph } from '../edit/edit-pieces.ts';
import { memoryFiles } from './memory-files.ts';
import { createProject } from './new-project.ts';
import { draftFolder, flatten } from './project.ts';
import type { Project } from './project.ts';
import { makeReplace, planReplace } from './project-replace.ts';
import type { ProjectReplace } from './project-replace.ts';
import { saveProject } from './save.ts';
import type { ItemDocumentsChange } from './save-types.ts';
import { DRAFT_SCOPE, plainSearch } from './search-settings.ts';
import type { SearchSettings } from './scrivx.ts';
import { MACHINE } from '../../test/written-on.ts';

interface Made {
  title: string;
  text?: (string | Inline[])[];
  notes?: string[];
  synopsis?: string;
  type?: 'Text' | 'PDF';
}

/** A project in memory: the items given in its Draft folder, and one in its Trash. */
async function made(items: Made[], trashed?: Made) {
  const files = memoryFiles();
  const project = await createProject('/work', 'Replace', MACHINE, files);
  const documents = new Map<string, ItemDocumentsChange>();
  const written = async (lines: (string | Inline[])[]) => {
    const document = readDocumentText('');
    const paragraphs: NewParagraph[] = lines.map((line) => ({ text: line }));
    await insertParagraphs(project, document, 0, paragraphs);
    return document;
  };
  const add = async ({ title, text, notes, synopsis, type = 'Text' }: Made) => {
    const item = newBinderItem(type, title);
    const change: ItemDocumentsChange = {};
    if (text) {
      change.content = await written(text);
    }
    if (notes) {
      change.notes = await written(notes);
    }
    if (synopsis !== undefined) {
      change.synopsis = synopsis;
    }
    documents.set(item.id, change);
    return item;
  };
  for (const item of items) {
    draftFolder(project).children.push(await add(item));
  }
  if (trashed) {
    project.binder.find(({ type }) => type === 'TrashFolder')!.children.push(await add(trashed));
  }
  await saveProject(project, { documents });
  return { project, files };
}

const titled = (project: Project, title: string) =>
  flatten(project.binder).find((item) => item.title === title)!;

/** A replace: Scrivener's plain search for the words, as one phrase, in everything. */
const replace = (
  search: string,
  by: string,
  also: Partial<SearchSettings> = {},
  more: Partial<ProjectReplace> = {},
): ProjectReplace => ({
  settings: { ...plainSearch(search), operator: 'Exact', ...also },
  with: by,
  affect: ['Title', 'Text', 'Notes', 'Synopsis'],
  ...more,
});

/** Runs a replace as a session does: planned from the documents as read, made on fresh ones, saved. */
async function replaced(project: Project, asked: ProjectReplace) {
  const reading = projectDocuments(project.dir, project.files).promises;
  const plan = await planReplace(project, reading, asked);
  const done = await makeReplace(
    project,
    projectDocuments(project.dir, project.files).promises,
    plan,
  );
  await saveProject(project, { documents: done.changes });
  return { plan, done, documents: projectDocuments(project.dir, project.files) };
}

async function plainOf(
  documents: ProjectDocuments,
  project: Project,
  title: string,
  part?: 'notes',
): Promise<string[]> {
  const document = await documents.promises.text(titled(project, title).id, part);
  return readParagraphs(project, document).map(({ text }) =>
    text.map((piece) => piece.text).join(''),
  );
}

describe('Project Replace', () => {
  it('replaces in the titles, text, notes and synopses of every item, and counts each match', async () => {
    const { project } = await made([
      { title: 'Sam at home', text: ['Sam went out.', 'Then Sam came back.'], notes: ['Sam?'] },
      { title: 'Other', text: ['Nobody here'], synopsis: 'About Sam\nand Sam again' },
    ]);
    const { plan, done, documents } = await replaced(project, replace('Sam', 'Joseph'));
    expect(plan.map(({ item, count }) => [item.title, count])).toEqual([
      ['Joseph at home', 4],
      ['Other', 2],
    ]);
    expect(done).toMatchObject({ replaced: 6, left: 0 });
    expect(titled(project, 'Joseph at home')).toBeDefined();
    expect(await plainOf(documents, project, 'Joseph at home')).toEqual([
      'Joseph went out.',
      'Then Joseph came back.',
    ]);
    expect(await plainOf(documents, project, 'Joseph at home', 'notes')).toEqual(['Joseph?']);
    expect(await documents.promises.synopsis(titled(project, 'Other').id)).toBe(
      'About Joseph\nand Joseph again',
    );
  });

  it('changes only what it is asked to: titles, text, notes or synopses', async () => {
    for (const field of ['Title', 'Text', 'Notes', 'Synopsis'] as const) {
      const { project } = await made([
        { title: 'Sam', text: ['Sam'], notes: ['Sam'], synopsis: 'Sam' },
      ]);
      const { done } = await replaced(project, replace('Sam', 'Jo', {}, { affect: [field] }));
      expect(done.replaced).toBe(1);
      const item = flatten(project.binder).find(({ title }) => title === 'Sam' || title === 'Jo')!;
      const documents = projectDocuments(project.dir, project.files);
      const read = async (part?: 'notes') =>
        readParagraphs(project, await documents.promises.text(item.id, part))[0]!.text[0]!.text;
      expect({
        Title: item.title,
        Text: await read(),
        Notes: await read('notes'),
        Synopsis: await documents.promises.synopsis(item.id),
      }).toEqual({ Title: 'Sam', Text: 'Sam', Notes: 'Sam', Synopsis: 'Sam', [field]: 'Jo' });
    }
  });

  it('keeps the formatting the replaced words were in, and what is around them', async () => {
    const { project } = await made([
      {
        title: 'Styled',
        text: [
          [
            { text: 'Call ' },
            { text: 'Sam', bold: true },
            { text: ' now' },
            { text: 'a note on Sam', note: 'footnote' },
            { text: ' and ' },
            { text: 'Sam here', link: { kind: 'address', address: 'https://example.com/' } },
          ],
        ],
      },
    ]);
    const { done, documents } = await replaced(project, replace('Sam', 'Joseph'));
    expect(done).toMatchObject({ replaced: 2, left: 0 });
    const [paragraph] = readParagraphs(
      project,
      await documents.promises.text(titled(project, 'Styled').id),
    );
    expect(paragraph!.text).toEqual([
      { text: 'Call ' },
      { text: 'Joseph', bold: true },
      { text: ' now' },
      { text: 'a note on Sam', note: 'footnote' },
      { text: ' and ' },
      { text: 'Joseph here', link: { kind: 'address', address: 'https://example.com/' } },
    ]);
  });

  it('leaves a match a typed edit would stop at, and says how many it left', async () => {
    const { project } = await made([
      {
        title: 'Edges',
        text: [
          [
            { text: 'go Sa' },
            { text: 'm there', link: { kind: 'address', address: 'https://x.test/' } },
          ],
        ],
      },
    ]);
    const { plan, done } = await replaced(project, replace('Sam', 'Jo', {}, { affect: ['Text'] }));
    expect(plan[0]!.count).toBe(1);
    expect(done).toMatchObject({ replaced: 0, left: 1, changes: new Map(), texts: [] });
  });

  it('leaves each match that would stop, and makes every other one around it', async () => {
    const link = { kind: 'address', address: 'https://x.test/' } as const;
    const across: Inline[] = [{ text: 'go Sa' }, { text: 'm there', link }];
    const lines = Array.from({ length: 9 }, (_, at) =>
      at % 4 === 1 ? across : `Sam ${at} and Sam`,
    );
    const { project } = await made([{ title: 'Edges', text: lines }]);
    const { plan, done, documents } = await replaced(
      project,
      replace('Sam', 'Jo', {}, { affect: ['Text'] }),
    );
    expect(plan[0]!.count).toBe(16);
    expect(done).toMatchObject({ replaced: 14, left: 2 });
    expect(await plainOf(documents, project, 'Edges')).toEqual(
      lines.map((_, at) => (at % 4 === 1 ? 'go Sam there' : `Jo ${at} and Jo`)),
    );
  });

  it('copies a document once, and cuts its words once, however many its matches', async () => {
    const LINES = 40;
    const work = async (items: number) => {
      const text = Array.from({ length: LINES }, (_, at) => `Sam ${at} and Sam`);
      const { project } = await made(
        Array.from({ length: items }, (_, at) => ({ title: `Item ${at}`, text })),
      );
      const reading = () => projectDocuments(project.dir, project.files).promises;
      const plan = await planReplace(project, reading(), replace('Sam', 'Jo'));
      const copies = vi.spyOn(globalThis, 'structuredClone');
      const reads = reading();
      const texts = vi.spyOn(reads, 'text');
      const done = await makeReplace(project, reads, plan);
      const copied = copies.mock.calls.length;
      copies.mockRestore();
      const cuts = vi.spyOn(Intl.Segmenter.prototype, 'segment');
      await saveProject(project, { documents: done.changes });
      const cut = cuts.mock.calls.length;
      cuts.mockRestore();
      expect(done.replaced).toBe(2 * LINES * items);
      return { copied, read: texts.mock.calls.length, cut };
    };
    // A save cuts the words of a document's paragraphs to pair them, and those of its runs.
    expect(await work(1)).toEqual({ copied: 1, read: 1, cut: 2 });
    expect(await work(3)).toEqual({ copied: 3, read: 3, cut: 6 });
  });

  it('tells how many of the items that it planned it has made', async () => {
    const { project } = await made([
      { title: 'One', text: ['Sam'] },
      { title: 'None', text: ['nobody'] },
      { title: 'Two', notes: ['Sam'] },
    ]);
    const reading = projectDocuments(project.dir, project.files).promises;
    const plan = await planReplace(project, reading, replace('Sam', 'Jo'));
    const onLooked = vi.fn<(looked: number, items: number) => void>();
    await makeReplace(project, projectDocuments(project.dir, project.files).promises, plan, {
      onLooked,
    });
    expect(onLooked.mock.calls).toEqual([
      [1, 2],
      [2, 2],
    ]);
  });

  it('leaves a title the replace would make blank, and counts it as left', async () => {
    const { project } = await made([{ title: 'Sam', text: ['Sam'] }]);
    const { done } = await replaced(project, replace('Sam', ''));
    expect(done).toMatchObject({ replaced: 1, left: 1 });
    expect(titled(project, 'Sam')).toBeDefined();
  });

  it('writes nothing of the items it does not change', async () => {
    const { project, files } = await made([
      { title: 'Changed', text: ['Sam'] },
      { title: 'Untouched', text: ['nothing'], notes: ['none'], synopsis: 'quiet' },
    ]);
    const id = titled(project, 'Untouched').id;
    const before = new Map([...files.all()].filter(([file]) => file.includes(id)));
    expect(before.size).toBeGreaterThan(0);
    await replaced(project, replace('Sam', 'Jo'));
    const after = new Map([...files.all()].filter(([file]) => file.includes(id)));
    expect(after).toEqual(before);
  });

  it('matches whole words only, and letter case only, when asked', async () => {
    const { project } = await made([{ title: 'T', text: ['Sam same sam'] }]);
    await replaced(project, replace('sam', 'Jo', { operator: 'WholeWord' }, { affect: ['Text'] }));
    const documents = projectDocuments(project.dir, project.files);
    expect(await plainOf(documents, project, 'T')).toEqual(['Jo same Jo']);
    const cased = (await made([{ title: 'T', text: ['Sam same sam'] }])).project;
    await replaced(cased, replace('sam', 'Jo', { caseSensitive: true }, { affect: ['Text'] }));
    const read = projectDocuments(cased.dir, cased.files);
    expect(await plainOf(read, cased, 'T')).toEqual(['Sam Joe Jo']);
  });

  it('ignores accents when asked, keeping the text around each match as it was', async () => {
    const { project } = await made([{ title: 'T', text: ['un café, une cafe'] }]);
    await replaced(
      project,
      replace('cafe', 'bar', { ignoreDiacritics: true }, { affect: ['Text'] }),
    );
    expect(await plainOf(projectDocuments(project.dir, project.files), project, 'T')).toEqual([
      'un bar, une bar',
    ]);
  });

  it('puts in what a regular expression’s groups matched, as $1 and $<name>', async () => {
    const { project } = await made([{ title: 'T', text: ['Smith, Ann; Jones, Bob costs $5'] }]);
    const regex = { operator: 'RegEx' } as const;
    await replaced(
      project,
      replace(String.raw`(\w+), (?<first>\w+)`, '$<first> $1 ($&) $3 $<none> $$ $12', regex, {
        affect: ['Text'],
      }),
    );
    expect(await plainOf(projectDocuments(project.dir, project.files), project, 'T')).toEqual([
      'Ann Smith (Smith, Ann) $3 $<none> $ Smith2; Bob Jones (Jones, Bob) $3 $<none> $ Jones2 costs $5',
    ]);
  });

  it('matches by full case folding where it ignores case, at the place in the text', async () => {
    const { project } = await made([{ title: 'T', text: ['Straße, STRASSE'] }]);
    const regex = { operator: 'RegEx' } as const;
    await replaced(project, replace('(ss)', '[$1]', regex, { affect: ['Text'] }));
    await replaced(project, replace('strasse', 'road', {}, { affect: ['Text'] }));
    expect(await plainOf(projectDocuments(project.dir, project.files), project, 'T')).toEqual([
      'Stra[ß]e, STRA[SS]E',
    ]);
    const plain = (await made([{ title: 'T', text: ['Straße'] }])).project;
    await replaced(plain, replace('STRASSE', 'road', {}, { affect: ['Text'] }));
    expect(await plainOf(projectDocuments(plain.dir, plain.files), plain, 'T')).toEqual(['road']);
  });

  it('reads the pattern in ICU syntax, and numbers its groups as ICU does', async () => {
    const { project } = await made([{ title: 'T', text: ['café 1+1, aab'] }]);
    const regex = { operator: 'RegEx' } as const;
    await replaced(
      project,
      replace(String.raw`\w+(?=\s)|\Q1+1\E`, '<$&>', regex, { affect: ['Text'] }),
    );
    await replaced(project, replace('a*+(b)', '[$1]', regex, { affect: ['Text'] }));
    expect(await plainOf(projectDocuments(project.dir, project.files), project, 'T')).toEqual([
      '<café> <1+1>, [b]',
    ]);
  });

  it('puts nothing for a group that matched nothing, and leaves $<name> where no group is named', async () => {
    const { project } = await made([{ title: 'T', text: ['ab'] }]);
    const regex = { operator: 'RegEx' } as const;
    await replaced(project, replace('a(x)?b', '[$1|$<name>]', regex, { affect: ['Text'] }));
    expect(await plainOf(projectDocuments(project.dir, project.files), project, 'T')).toEqual([
      '[|$<name>]',
    ]);
  });

  it('stops on a failure that is not an edit stopping, rather than leave the match', async () => {
    const { project } = await made([{ title: 'T', text: ['Sam'] }]);
    const reading = projectDocuments(project.dir, project.files).promises;
    const plan = await planReplace(
      project,
      reading,
      replace('Sam', 'Jo', {}, { affect: ['Text'] }),
    );
    const broken = {
      text: async (id: string) => {
        const document = await reading.text(id);
        return {
          ...document,
          paragraphs: document.paragraphs.map((each) => ({ ...each, content: null! })),
        };
      },
    };
    await expect(makeReplace(project, broken, plan)).rejects.toThrow(TypeError);
  });

  it('takes no empty match of a pattern, and says why a pattern does not read', async () => {
    const { project } = await made([{ title: 'T', text: ['abc'] }]);
    const regex = { operator: 'RegEx' } as const;
    expect(
      await planReplace(
        project,
        projectDocuments(project.dir, project.files).promises,
        replace('x*', 'y', regex),
      ),
    ).toEqual([]);
    await expect(
      planReplace(
        project,
        projectDocuments(project.dir, project.files).promises,
        replace('(', 'y', regex),
      ),
    ).rejects.toThrow(EditError);
  });

  it('looks only in the Draft folder, leaves out the Trash, and keeps to the items chosen', async () => {
    const items = [
      { title: 'In draft', text: ['Sam'] },
      { title: 'Other', text: ['Sam'] },
    ];
    const trashed = { title: 'Thrown', text: ['Sam'] };
    const titles = async (asked: Partial<SearchSettings>, more: Partial<ProjectReplace> = {}) => {
      const { project } = await made(items, trashed);
      const only = more.only?.map((title) => titled(project, title).id);
      const reading = projectDocuments(project.dir, project.files).promises;
      const settings = replace('Sam', 'Jo', asked, {
        affect: ['Text'],
        ...more,
        ...(only ? { only } : {}),
      });
      return (await planReplace(project, reading, settings)).map(({ item }) => item.title);
    };
    expect(await titles({})).toEqual(['In draft', 'Other', 'Thrown']);
    expect(await titles({ scope: DRAFT_SCOPE })).toEqual(['In draft', 'Other']);
    expect(await titles({ excludeTrash: true })).toEqual(['In draft', 'Other']);
    expect(await titles({}, { only: ['Other', 'Thrown'] })).toEqual(['Other', 'Thrown']);
  });

  it('reads no text of a PDF or other media file, only its title, notes and synopsis', async () => {
    const { project } = await made([{ title: 'Sam scan', type: 'PDF', notes: ['Sam'] }]);
    const plan = await planReplace(
      project,
      projectDocuments(project.dir, project.files).promises,
      replace('Sam', 'Jo'),
    );
    expect(plan[0]!.count).toBe(2);
    expect(plan[0]!.content).toBeUndefined();
  });

  it('tells how far its plan got, of the items that it goes through', async () => {
    const { project } = await made([{ title: 'Sam' }, { title: 'Other' }, { title: 'Last' }]);
    const reading = projectDocuments(project.dir, project.files).promises;
    const told: [looked: number, items: number][] = [];
    const only = ['Sam', 'Last'].map((title) => titled(project, title).id);
    const plan = await planReplace(project, reading, replace('Sam', 'Jo', {}, { only }), {
      onLooked: (...progress) => told.push(progress),
    });
    expect(plan).toHaveLength(1);
    expect(told).toEqual([
      [1, 2],
      [2, 2],
    ]);
  });

  it('refuses a replace with nothing to find, Invert Results, a paragraph break, or nowhere to look', async () => {
    const { project } = await made([{ title: 'T', text: ['Sam'] }]);
    const reading = projectDocuments(project.dir, project.files).promises;
    const refused = (asked: ProjectReplace, why: string) =>
      expect(planReplace(project, reading, asked)).rejects.toThrow(why);
    await refused(replace('', 'x'), 'Type what to replace first.');
    await refused(replace('Sam', 'x', { invert: true }), 'Invert Results');
    await refused(replace('Sam', 'a\nb'), 'paragraph break');
    await refused(replace('Sam', 'x', {}, { affect: [] }), 'Choose what to replace in');
  });
});

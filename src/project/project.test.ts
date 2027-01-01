import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles, fixtureProject } from '../../test/fixture.ts';
import { projectDocuments } from '../document/document.ts';
import { unreadList } from '../xml/xml-codec.ts';
import {
  adaptiveTitleAsync,
  findItem,
  flatten,
  indexBinder,
  levelKind,
  openInMemory,
} from './project.ts';
import { projectStructureAsync } from '../binder/structure.ts';
import { emptyMetadata } from '../binder/binder-item.ts';
import { readTextAsync, textBytes } from './files.ts';
import { memoryFiles } from './memory-files.ts';

/** Opens a one-item project whose .scrivx file the edit changes. */
async function odd(edit: (xml: string) => string) {
  const { dir: project, files } = fixtureFiles({ items: [{ id: 'A', title: 'A' }] });
  const file = path.join(project, 'Fixture.scrivx');
  await files.writeAll([[file, textBytes(edit(await readTextAsync(files.promises, file)))]]);
  return await openInMemory(project, files);
}

describe('openInMemory', () => {
  it('opens a project from its .scriv folder or its .scrivx file', async () => {
    const { dir: project, files } = fixtureFiles({ items: [{ id: 'A', title: 'A' }] });
    expect((await openInMemory(project, files)).dir).toBe(project);
    expect((await openInMemory(path.join(project, 'Fixture.scrivx'), files)).dir).toBe(project);
  });

  it('stops when the project is missing or its .scrivx is ambiguous', async () => {
    const { dir: project, files } = fixtureFiles({ items: [] });
    await expect(openInMemory(path.join(project, 'missing'), files)).rejects.toThrow(
      'Project not found',
    );
    await files.writeAll([[path.join(project, 'Other.scrivx'), textBytes('')]]);
    await expect(openInMemory(project, files)).rejects.toThrow('Expected one .scrivx file');
  });

  it('names each .scriv folder in a folder that is no project', async () => {
    const folder = path.join(path.sep, 'work', 'Books');
    const { files } = fixtureFiles({ items: [] }, path.join(folder, 'B.scriv'));
    // A file with the name of a .scriv is no project.
    await files.writeAll([
      [path.join(folder, 'A.scriv', 'A.scrivx'), textBytes('')],
      [path.join(folder, 'Loose.scriv'), textBytes('')],
    ]);
    await expect(openInMemory(folder, files)).rejects.toThrow(
      `${folder} is not a Scrivener project, since it holds no .scrivx file. Give a .scriv folder in it: ${path.join(folder, 'A.scriv')}, ${path.join(folder, 'B.scriv')}.`,
    );
  });

  it('reads its three files from where they came from, and no other', async () => {
    const { dir, files } = fixtureFiles({ items: [{ id: 'A', title: 'A', text: 'one' }] });
    const asked: string[] = [];
    const byPath = memoryFiles([], files.all().keys(), {
      async read(file) {
        asked.push(path.relative(dir, file));
        return await files.promises.readFile(file);
      },
    });
    const { files: _held, ...opened } = await openInMemory(dir, byPath);
    const { files: _read, ...whole } = await openInMemory(dir, files);
    expect(opened).toEqual(whole);
    expect(asked).toEqual(['Fixture.scrivx', 'Files/styles.xml', 'Settings/compile.xml']);
  });

  it.each(['Fixture.scrivx', 'Files/styles.xml', 'Settings/compile.xml'])(
    'stops on a read of %s that fails, with the error that names it',
    async (inside) => {
      const { dir, files } = fixtureFiles({ items: [] });
      const file = path.join(dir, inside);
      const refused = new Error(`EACCES: permission denied, open '${file}'`);
      const read = [...files.all()].filter(([held]) => held !== file);
      const locked = memoryFiles(read, [file], { read: () => Promise.reject(refused) });
      await expect(openInMemory(dir, locked)).rejects.toBe(refused);
    },
  );

  it('refuses a project file that is cut off, wherever the cut falls', async () => {
    const { dir, files } = fixtureFiles({ items: [{ id: 'A', title: 'A', text: 'one' }] });
    const file = (await openInMemory(dir, files)).file;
    const whole = await readTextAsync(files.promises, file);
    const inBinder = whole.indexOf('</BinderItem>') + 3;
    for (const cut of [inBinder, whole.indexOf('</Binder>') + 12, whole.length - 5]) {
      await files.writeAll([[file, textBytes(whole.slice(0, cut))]]);
      await expect(openInMemory(dir, files)).rejects.toThrow(
        new RegExp(
          `^${file} is not well-formed XML, so the file may be incomplete or damaged\\. At line \\d+: .+\\.$`,
          'u',
        ),
      );
    }
    await files.writeAll([[file, textBytes(whole)]]);
    expect((await openInMemory(dir, files)).binder).not.toEqual([]);
  });

  it('refuses a project file that has no binder', async () => {
    const { dir, files } = fixtureFiles({ items: [] });
    const file = (await openInMemory(dir, files)).file;
    for (const held of [
      '<ScrivenerProject/>',
      '<ScrivenerProject Version="2.0"></ScrivenerProject>',
    ]) {
      await files.writeAll([[file, textBytes(held)]]);
      await expect(openInMemory(dir, files)).rejects.toThrow(new Error(`${file} has no binder.`));
    }
    await files.writeAll([[file, textBytes('<ScrivenerProject><Binder/></ScrivenerProject>')]]);
    expect((await openInMemory(dir, files)).binder).toEqual([]);
  });

  it('opens a project written with an empty binder, which keeps its binder element', async () => {
    const { dir, files } = fixtureFiles({ items: [], scrivx: (scrivx) => (scrivx.binder = []) });
    const opened = await openInMemory(dir, files);
    expect(opened.binder).toEqual([]);
    expect(unreadList(opened.unsupported.scrivx)).toEqual([]);
    expect(await readTextAsync(files.promises, opened.file)).toMatch(/<Binder(?:\/>|><\/Binder>)/u);
  });

  it('reads what it does not know, and lists it', async () => {
    const project = await odd((xml) =>
      xml
        .replace('Type="Text" ', 'Type="Hologram" ')
        .replace('Type="Checkbox"', 'Type="Number" Extra="No"')
        .replace('<Binder>', '<Binder><Unknown/>'),
    );
    expect(unreadList(project.unsupported.scrivx)).toEqual([
      'a Unknown element in Binder',
      'the binder item type Hologram',
      'the Extra attribute of MetaDataField',
      'the custom field type Number',
    ]);
    expect(findItem(indexBinder(project.binder), 'A').type).toBe('Other');
  });

  it('reads a project with no styles file as having no styles', async () => {
    const { dir: project, files } = fixtureFiles({ items: [] });
    await files.writeAll([[path.join(project, 'Files', 'styles.xml'), undefined]]);
    expect((await openInMemory(project, files)).styles).toEqual([]);
  });

  it('stops on an id that is not in the binder', async () => {
    const { binder } = await fixtureProject({ items: [] });
    expect(() => findItem(indexBinder(binder), 'NOPE')).toThrow('No binder item with id NOPE');
  });
});

describe('adaptiveTitleAsync', () => {
  it('uses the title, the synopsis, the text, then a placeholder name', async () => {
    const project = await fixtureProject({
      items: [
        { id: 'T', title: 'Titled', synopsis: 'Ignored' },
        { id: 'S', synopsis: '\n  Summary line \nmore', text: 'Text' },
        { id: 'X', text: '\\\n<$Scr_Ps::0>  First text <!$Scr_Ps::0>\\\nSecond' },
        { id: 'F', type: 'Folder' },
        { id: 'D' },
      ],
    });
    const index = indexBinder(project.binder);
    const { promises } = projectDocuments(project.dir, project.files);
    const titles = await Promise.all(
      ['T', 'S', 'X', 'F', 'D'].map((id) => adaptiveTitleAsync(findItem(index, id), promises)),
    );
    expect(titles).toEqual([
      'Titled',
      'Summary line',
      'First text',
      'Untitled Folder',
      'Untitled Document',
    ]);
  });

  it('reads only for an item with no title', async () => {
    const { dir, files } = fixtureFiles({
      items: [
        { id: 'T', title: 'Titled', text: 'Ignored' },
        { id: 'S', synopsis: 'Summary line', text: 'Text' },
        { id: 'X', text: 'First text' },
        { id: 'F', type: 'Folder' },
      ],
    });
    const asked: string[] = [];
    const byPath = memoryFiles([], files.all().keys(), {
      async read(file) {
        asked.push(path.relative(path.join(dir, 'Files', 'Data'), file));
        return await files.promises.readFile(file);
      },
    });
    const { promises } = projectDocuments(dir, byPath);
    const titles: string[] = [];
    for (const item of flatten((await openInMemory(dir, files)).binder)) {
      titles.push(await adaptiveTitleAsync(item, promises));
    }
    expect(titles).toEqual(['Draft', 'Titled', 'Summary line', 'First text', 'Untitled Folder']);
    expect(asked).toEqual(['S/synopsis.txt', 'S/content.rtf', 'X/content.rtf']);
  });
});

describe('levelKind', () => {
  it('says which level row a folder, a file group and a text take their section type from', async () => {
    const project = await fixtureProject({
      items: [{ id: 'G', title: 'G', children: [{ id: 'T', title: 'T' }] }],
    });
    const index = indexBinder(project.binder);
    expect(levelKind(findItem(index, 'DRAFT'))).toBe('folders');
    expect(levelKind(findItem(index, 'G'))).toBe('containers');
    expect(levelKind(findItem(index, 'T'))).toBe('files');
  });
});

describe('projectStructureAsync', () => {
  it('reports the binder with titles, section types, labels, statuses and custom metadata by name', async () => {
    const project = await fixtureProject({
      items: [
        {
          id: 'F',
          type: 'Folder',
          title: 'Part',
          label: '1',
          status: '2',
          children: [
            { id: 'U', text: 'Opening', label: '-1', custom: { targetfile: 'a.md', gone: 'x' } },
          ],
        },
      ],
      topLevel: [{ id: 'R', type: 'ResearchFolder', title: 'Research', include: false }],
      scrivx: (scrivx) => void (scrivx.sectionTypes.levels.folders = []),
    });
    const documents = projectDocuments(project.dir, project.files).promises;
    expect(await projectStructureAsync(project, documents)).toMatchObject([
      {
        id: 'DRAFT',
        type: 'DraftFolder',
        title: 'Draft',
        untitled: false,
        folder: true,
        movable: false,
        includeInCompile: true,
        custom: {},
        children: [
          {
            id: 'F',
            type: 'Folder',
            title: 'Part',
            untitled: false,
            includeInCompile: true,
            label: 'Blue',
            status: 'Done',
            custom: {},
            children: [
              {
                id: 'U',
                type: 'Text',
                title: 'Opening',
                untitled: true,
                includeInCompile: true,
                sectionType: 'Section',
                custom: { TargetFile: 'a.md', gone: 'x' },
                children: [],
              },
            ],
          },
        ],
      },
      {
        id: 'R',
        type: 'ResearchFolder',
        title: 'Research',
        untitled: false,
        includeInCompile: false,
        custom: {},
        children: [],
      },
    ]);
  });

  it('reports the section type a group gives its subdocuments, below it and further down', async () => {
    const project = await fixtureProject({
      items: [{ id: 'A', title: 'A', children: [{ id: 'B', children: [{ id: 'C' }] }] }],
    });
    const [group] = project.binder[0]!.children;
    group!.metadata = { ...emptyMetadata(), sectionType: { id: '', childDefault: 'T-HEADING' } };
    const documents = projectDocuments(project.dir, project.files).promises;
    const [a] = (await projectStructureAsync(project, documents))[0]!.children;
    expect(a!.sectionType).toBe('Section');
    expect(a!.children[0]!.sectionType).toBe('Heading');
    expect(a!.children[0]!.children[0]!.sectionType).toBe('Heading');
  });

  it('reports an item with no metadata as left out, and "No Status" as no status', async () => {
    const project = await fixtureProject({
      items: [
        { id: 'A', title: 'A' },
        { id: 'B', title: 'B', status: '-1' },
      ],
      scrivx: (scrivx) => {
        delete scrivx.binder[0]!.children[0]!.metadata;
      },
    });
    const documents = projectDocuments(project.dir, project.files).promises;
    const [a, b] = (await projectStructureAsync(project, documents))[0]!.children;
    expect(a).toMatchObject({ includeInCompile: false, custom: {} });
    expect(a).not.toHaveProperty('label');
    expect(b).not.toHaveProperty('status');
  });
});

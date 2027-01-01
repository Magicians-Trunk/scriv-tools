import { describe, expect, it } from 'vite-plus/test';
import type { ItemSpec } from '../../test/binder-items.ts';
import { fixtureProject } from '../../test/fixture.ts';
import type { FixtureOptions } from '../../test/fixture.ts';
import { footnote } from '../../test/rtf-builder.ts';
import { compileModel, compileWithImages } from './compile.ts';
import { compileOrder } from './compile-contents.ts';
import type { CompileGroup } from './compile-group.ts';
import type { Content, CompileXml } from './compile-xml.ts';
import { readModel } from '../project/model.ts';
import { draftFolder } from '../project/project.ts';
import type { Project } from '../project/project.ts';
import type { Collection } from '../project/scrivx.ts';
import { settingLabel } from './register/setting-stop.ts';

/** The group boxes of the Contents tab, as the compile settings keep them. */
type Boxes = Pick<Content, 'treatAsComplete' | 'includeGroupText' | 'includeSelectionDescendants'>;

/** The compile settings with these group boxes ticked, the others not, and no filter. */
const boxed = (boxes: Boxes) => (settings: CompileXml) => {
  const content = settings.projectSettings.content!;
  delete (content as Partial<Content>).filter;
  content.treatAsComplete = boxes.treatAsComplete === true;
  content.includeGroupText = boxes.includeGroupText === true;
  content.includeSelectionDescendants = boxes.includeSelectionDescendants === true;
};

/** A part and a document after it, with a front matter folder that holds a work's own. */
const ITEMS: ItemSpec[] = [
  { id: 'M', title: 'Meta-data', text: 'Subject: kept out\\\n' },
  {
    id: 'P',
    type: 'Folder',
    title: 'Part',
    text: 'Part text',
    children: [{ id: 'A', title: 'A', text: 'kept' }],
  },
  { id: 'O', title: 'O', text: `out${footnote('a note')} <$img:Pic> <$img:Missing>` },
];
const FRONT: ItemSpec[] = [
  {
    id: 'FM',
    type: 'Folder',
    title: 'Front Matter',
    children: [
      { id: 'G', title: 'General', text: 'general front' },
      {
        id: 'FP',
        type: 'Folder',
        title: 'Part',
        children: [{ id: 'W', title: 'W', text: 'own front' }],
      },
    ],
  },
  { id: 'PIC', title: 'Pic', type: 'Other', file: { extension: 'png', content: 'png' } },
];

/** A project of the items, with these group boxes, the front matter folder added. */
async function project(boxes: Boxes, options: Partial<FixtureOptions> = {}): Promise<Project> {
  return await fixtureProject({
    items: ITEMS,
    topLevel: FRONT,
    ...options,
    compile: (settings) => {
      boxed(boxes)(settings);
      settings.formats[0]!.frontAndBackMatter = { defaultFront: { add: true, folderId: 'FM' } };
    },
  });
}

const PART: CompileGroup = { kind: 'container', id: 'P' };

describe('a container compile group', () => {
  it('evaluates the items outside it and writes none of them, nor their notes and images', async () => {
    const left: string[] = [];
    const { text, images } = await compileWithImages(await readModel(await project({})), {
      group: PART,
      onLeftAsWritten: (placeholder) => left.push(placeholder),
    });
    expect(text).toContain('kept');
    for (const out of ['Subject', 'out', 'a note', '[^cf1]', 'general front', 'Part text']) {
      expect(text).not.toContain(out);
    }
    expect(images).toEqual([]);
    expect(left).toEqual([]);
  });

  it('starts with its own text with Include text of containing group', async () => {
    expect(
      await compileModel(await readModel(await project({ includeGroupText: true })), {
        group: PART,
      }),
    ).toContain('Part text');
  });

  it('takes the front matter subfolder of its name as a complete manuscript', async () => {
    const output = await compileModel(await readModel(await project({ treatAsComplete: true })), {
      group: PART,
    });
    expect(output).toContain('own front');
    expect(output).not.toContain('general front');
  });

  it('lists only its items for the order of a compile', async () => {
    const order = (await compileOrder(await readModel(await project({})), PART)).map(
      ({ id }) => id,
    );
    expect(order).toEqual(['A']);
  });

  it('must be a container in the Draft folder', async () => {
    await expect(async () =>
      compileModel(await readModel(await project({})), { group: { kind: 'container', id: 'A' } }),
    ).rejects.toThrow('The compile group A is not a container in the Draft folder.');
  });
});

describe('a collection or selection compile group', async () => {
  /** A project with a collection of `binderIds`, of the collection type `type`. */
  const collected = (boxes: Boxes, binderIds: string[] | undefined, type = 'Arbitrary') =>
    project(boxes, {
      scrivx: (scrivx) => {
        scrivx.collections.push({
          type,
          id: 'C',
          color: [0, 0, 0],
          title: 'Chosen',
          ...(binderIds ? { binderIds } : {}),
        });
      },
    });
  const COLLECTION: CompileGroup = { kind: 'collection', id: 'C' };

  it('takes the front matter with a collection, and its items at the top level', async () => {
    const output = await compileModel(
      await readModel(await collected({ treatAsComplete: true }, ['A'])),
      {
        group: COLLECTION,
      },
    );
    expect(output).toContain('general front');
    expect(output).toContain('kept');
  });

  // No sample shows what Scrivener writes for these.
  it.each<[string, Project, CompileGroup, string]>([
    [
      'a saved search with no search',
      await collected({ treatAsComplete: true }, undefined, 'SavedSearch'),
      COLLECTION,
      `Unsupported: ${settingLabel('contents/group-search')}: the search "Chosen" has nothing to search for`,
    ],
    [
      'a collection the project does not have',
      await project({}),
      COLLECTION,
      'The project has no collection C.',
    ],
  ])('stops on %s', async (_case, held, group, message) => {
    await expect(async () => compileModel(await readModel(held), { group })).rejects.toThrow(
      message,
    );
  });
});

/** The model of a project with a collection of these items, or a search. */
const listed = async (
  items: ItemSpec[],
  held: Pick<Collection, 'binderIds' | 'searchSettings'>,
  boxes: Boxes = {},
) =>
  await readModel(
    await project(boxes, {
      items,
      scrivx: (scrivx) => {
        const type = held.searchSettings ? 'SavedSearch' : 'Arbitrary';
        scrivx.collections.push({ type, id: 'C', color: [0, 0, 0], title: 'Chosen', ...held });
      },
      format: (format) => {
        for (const layout of format.sectionLayouts) {
          layout.include = { text: true };
          delete layout.prefix;
          delete layout.suffix;
        }
      },
    }),
  );

describe('a flat list of documents', () => {
  /** A search for the word `kept`, which the search collection holds. */
  const SEARCH = {
    operator: 'Any',
    type: 'Text',
    caseSensitive: false,
    ignoreDiacritics: false,
    search: 'kept',
  };
  const group: CompileGroup = { kind: 'collection', id: 'C' };
  /** Two documents at the top, and one in a folder. */
  const FLAT: ItemSpec[] = [
    { id: 'ONE', title: 'One', text: 'kept one' },
    { id: 'TWO', title: 'Two', text: 'kept two' },
    { id: 'BOX', type: 'Folder', title: 'Box', children: [{ id: 'IN', title: 'In', text: 'in' }] },
  ];
  const IDS = ['TWO', 'ONE', 'TWO', 'GONE'];

  it('compiles with no front matter where it is no complete manuscript', async () => {
    const text = await compileModel(await listed(FLAT, { binderIds: IDS }), { group });
    expect(text).not.toContain('general front');
    expect(text.indexOf('kept two')).toBeLessThan(text.indexOf('kept one'));
    expect(text.split('kept two')).toHaveLength(2);
  });

  it.each([
    '<$n>',
    '<$hn>',
    '<$n:key>',
    '<$doccount>',
    '<$level1_title>',
    '<$linkID>',
    '<$position>',
    '<$subDocCount>',
    '<$descendantCount>',
  ])('writes %s there, as in a complete manuscript', async (placeholder) => {
    const items = [{ id: 'ONE', title: 'One', text: `kept ${placeholder}` }];
    const loose = await listed(items, { binderIds: ['ONE'] });
    expect(await compileModel(loose, { group })).not.toContain('<$');
    const complete = await listed(items, { binderIds: ['ONE'] }, { treatAsComplete: true });
    expect(await compileModel(complete, { group })).not.toContain('<$');
  });

  it('writes each document at the first level, also one in a folder', async () => {
    const model = await listed(FLAT, { binderIds: ['IN', 'ONE'] });
    const layouts = [...model.format.layouts].map(
      ([id, layout]) => [id, { ...layout, includeTitles: true }] as const,
    );
    const titled = { ...model, format: { ...model.format, layouts: new Map(layouts) } };
    expect((await compileModel(titled, { group })).match(/^#+ .*$/gm)).toEqual(['# In', '# One']);
  });

  it('takes what a saved search finds, in binder order', async () => {
    const model = await listed(FLAT, { searchSettings: SEARCH }, { treatAsComplete: true });
    expect((await compileOrder(model, group)).map(({ id }) => id).slice(-2)).toEqual([
      'ONE',
      'TWO',
    ]);
    expect(await compileModel(model, { group })).toContain('general front');
  });

  it('takes an item outside the Draft folder', async () => {
    const searchSettings = { ...SEARCH, search: 'general' };
    const model = await listed(FLAT, { searchSettings });
    expect((await compileOrder(model, group)).map(({ id }) => id)).toEqual(['G']);
    expect(await compileModel(model, { group })).toContain('general front');
  });

  it('stops on an item outside the Draft folder that the compile adds as front matter too', async () => {
    const searchSettings = { ...SEARCH, search: 'general' };
    const model = await listed(FLAT, { searchSettings }, { treatAsComplete: true });
    await expect(compileModel(model, { group })).rejects.toThrow(
      `${settingLabel('contents/group-search')}: a compile group with "General" in it, which is in the folder of the front or back matter. Change the search so that it does not find the item, and save the search again`,
    );
  });

  it('stops on an item in the Trash', async () => {
    const trash: ItemSpec = {
      id: 'TRASH',
      title: 'Trash',
      type: 'TrashFolder',
      children: [{ id: 'OLD', title: 'Old', text: 'old' }],
    };
    const held = await project({}, { topLevel: [trash] });
    await expect(
      compileModel(await readModel(held), { group: { kind: 'selection', ids: ['OLD'] } }),
    ).rejects.toThrow(
      'which is in the Trash. Move it out of the Trash, or take it out of the compile group',
    );
  });

  it('names an item that compiles only as front matter', async () => {
    const items: ItemSpec[] = [{ id: 'P', type: 'Folder', title: 'Part', children: [FRONT[0]!] }];
    const held = await project({ treatAsComplete: true }, { items, topLevel: [] });
    const selection: CompileGroup = { kind: 'selection', ids: ['G'] };
    await expect(compileModel(await readModel(held), { group: selection })).rejects.toThrow(
      `${settingLabel('contents/group-selection')}: a compile group with "General" in it, which is in the folder of the front or back matter. Move it out of the folder of the front or back matter, or take it out of the compile group`,
    );
    held.collections.push({
      type: 'SavedSearch',
      id: 'C',
      color: [0, 0, 0],
      title: 'Chosen',
      searchSettings: { ...SEARCH, search: 'general' },
    });
    await expect(compileModel(await readModel(held), { group })).rejects.toThrow(
      'Change the search so that it does not find the item, and save the search again',
    );
  });

  it('leaves out the Draft folder itself, and says why', async () => {
    const { id } = draftFolder((await listed(FLAT, {})).project);
    const model = await listed(FLAT, { binderIds: [id, 'ONE'] });
    const said: string[] = [];
    const text = await compileModel(model, {
      group,
      onWarning: ({ message }) => void said.push(message),
    });
    expect(text).toContain('kept one');
    expect(said).toEqual([
      `${settingLabel('contents/group-collection')}: The compile group has the Draft folder in it. The compile leaves it out, since it never writes the text of the Draft folder itself.`,
    ]);
    const settings = { ...model.settings, includeSelectionDescendants: true };
    const all = await compileOrder({ ...model, settings }, { kind: 'selection', ids: [id] });
    expect(all.map((item) => item.id)).toEqual(['ONE', 'TWO', 'BOX', 'IN']);
  });

  it('compiles an empty collection to no section, and warns', async () => {
    const warnings: string[] = [];
    const model = await listed(FLAT, {});
    await compileModel(model, { group, onWarning: ({ message }) => void warnings.push(message) });
    expect(warnings).toEqual([
      `${settingLabel('contents/group-collection')}: The compile group is empty.`,
    ]);
    expect(await compileOrder(model, group)).toEqual([]);
  });
});

describe('the placeholders of a compile group', () => {
  const VALUES = '[<$compilegroup>|<$COMPILEGROUP>|<$doccount>|<$level1_title>]';
  /** A project whose front matter and documents hold the placeholders. */
  const placed = () =>
    fixtureProject({
      items: [
        {
          id: 'P',
          type: 'Folder',
          title: 'Part',
          children: [
            {
              id: 'A',
              type: 'Folder',
              title: 'Chapter',
              children: [{ id: 'S', title: 'Scene', text: VALUES }],
            },
          ],
        },
        { id: 'B', title: 'After', text: 'after' },
      ],
      topLevel: [
        {
          id: 'FM',
          type: 'Folder',
          title: 'Front',
          children: [{ id: 'F', title: 'Foreword', text: `front ${VALUES}` }],
        },
      ],
      scrivx: (scrivx) => {
        scrivx.collections.push({
          type: 'Arbitrary',
          id: 'C',
          color: [0, 0, 0],
          title: 'Chosen',
          binderIds: ['S'],
        });
      },
      compile: (settings) => {
        boxed({ treatAsComplete: true })(settings);
        settings.formats[0]!.frontAndBackMatter = { defaultFront: { add: true, folderId: 'FM' } };
      },
    });

  it.each<[string, CompileGroup, string]>([
    ['the Draft folder', { kind: 'draft' }, '[Draft|DRAFT|5|Part]'],
    ['a container', PART, '[Part|PART|3|Chapter]'],
    ['a collection', { kind: 'collection', id: 'C' }, '[Chosen|CHOSEN|2|Scene]'],
    [
      'a selection',
      { kind: 'selection', ids: ['S'] },
      '[Current Selection|CURRENT SELECTION|1|Part]',
    ],
  ])('name %s, count its documents, and count levels from it', async (_name, group, values) => {
    const text = await compileModel(await readModel(await placed()), { group });
    expect(text).toContain(`\n${values}`);
  });

  it('count levels in the front matter from the top of the binder', async () => {
    const text = await compileModel(await readModel(await placed()), { group: PART });
    expect(text).toContain('front [Part|PART|3|Foreword]');
  });

  it('count only the documents of a container that is no complete manuscript', async () => {
    const model = await readModel(await placed());
    model.settings.treatAsComplete = false;
    expect(await compileModel(model, { group: PART })).toContain('[Part|PART|2|Chapter]');
  });
});

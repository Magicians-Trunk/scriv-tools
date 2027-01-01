import { describe, expect, it } from 'vite-plus/test';
import type { ItemSpec } from '../../test/binder-items.ts';
import { layouts, titled } from '../../test/compile-project.ts';
import { fixtureFiles, fixtureProject } from '../../test/fixture.ts';
import type { FixtureOptions } from '../../test/fixture.ts';
import { compileInput, readModel } from '../project/model.ts';
import { draftFolder, findItem, indexBinder, openInMemory } from '../project/project.ts';
import type { Project } from '../project/project.ts';
import { copySection } from '../project/section-copy.ts';
import { compileContentsAsync, compiledTypeId } from './compile-contents.ts';
import { compileModel } from './compile.ts';
import { layoutOf } from './recompile.ts';
import type { Scrformat } from './scrformat.ts';
import { uncompile } from './uncompile.ts';

/** A folder with the items under it. */
const folder = (id: string, children: ItemSpec[]): ItemSpec => ({
  id,
  type: 'Folder',
  title: id,
  children,
});

/**
 * A project with front matter, FM, and a back matter folder, BM, three levels down in the binder, so that its
 * document, BM-T, is at level 3. Documents take Section at levels 1 and 2 and Heading below, so a
 * document's level shows in its type.
 */
async function project(dir: string, draft: ItemSpec[] = []): Promise<Project> {
  const { files } = fixtureFiles(
    {
      items: draft,
      topLevel: [
        folder('FM', [{ id: 'FM-T', text: 'start' }]),
        folder('SETS', [folder('MID', [folder('BM', [{ id: 'BM-T', text: 'end' }])])]),
      ],
      compile: (settings) => {
        settings.formats[0]!.frontAndBackMatter = {
          defaultFront: { add: true, folderId: 'FM' },
          defaultBack: { add: true, folderId: 'BM' },
        };
      },
    },
    dir,
  );
  const made = await openInMemory(dir, files);
  made.sectionTypes.levels.files = ['T-SECTION', 'T-SECTION', 'T-HEADING'];
  return made;
}

/** The section type the compile gives an item. */
async function compiledType(made: Project, id: string) {
  const contents = await compileContentsAsync(compileInput(await readModel(made)));
  const entry = contents.find(({ item }) => item.id === id)!;
  return compiledTypeId(made, entry);
}

describe("a matter item's level", () => {
  it('gives the run back the layout of the section type the compile gives', async () => {
    const made = await project('/matter/run-back');
    expect(await compiledType(made, 'BM-T')).toBe('T-HEADING');
    const model = await readModel(made);
    const item = findItem(indexBinder(model.project.binder), 'BM-T');
    expect(layoutOf(model, item)?.id).toBe('L-HEADING');
  });

  it('gives a copy from the matter into the Draft its type by hand, at its level in the Draft', async () => {
    const source = await project('/matter/source');
    const target = await project('/matter/target');
    await copySection(source, 'BM-T', target, { parent: draftFolder(target) });
    const copy = draftFolder(target).children.at(-1)!;
    expect(copy.metadata?.sectionType?.id).toBe('T-HEADING');
    expect(await compiledType(target, copy.id)).toBe('T-HEADING');
  });

  it('gives a copy into the matter no type by hand, as it takes the same at its level there', async () => {
    const deep = folder('P', [folder('Q', [{ id: 'DEEP', text: 'deep' }])]);
    const source = await project('/matter/deep-source', [deep]);
    const target = await project('/matter/deep-target');
    const index = indexBinder(target.binder);
    await copySection(source, 'DEEP', target, { parent: findItem(index, 'BM') });
    const copy = findItem(indexBinder(target.binder), 'BM').children.at(-1)!;
    expect(copy.metadata?.sectionType).toBeUndefined();
    expect(await compiledType(target, copy.id)).toBe('T-HEADING');
  });
});

/** Headings that say which layout wrote them, with nothing else of the layout around them. */
function chapters(format: Scrformat) {
  titled(false)(format);
  const { heading, textSection } = layouts(format);
  delete textSection.prefix;
  delete textSection.suffix;
  heading.titles = { prefix: { text: 'Chapter: ' } };
  textSection.titles = { prefix: { text: 'Section: ' } };
}

/**
 * Back matter, BM, three levels down in the binder, that holds a group, M1, with a document under
 * it, and `added` after M1. A group takes Heading at level 3 alone, so M1 takes it by its place in
 * the binder. A document takes Section.
 */
const backMatter = (added: ItemSpec[] = []): FixtureOptions => ({
  items: [],
  topLevel: [
    folder('FM', [{ id: 'FM-T', title: 'Start', text: 'start' }]),
    folder('SETS', [
      folder('MID', [
        folder('BM', [
          {
            id: 'M1',
            title: 'Matter',
            text: 'm',
            children: [{ id: 'C', title: 'Under', text: 'u' }],
          },
          ...added,
        ]),
      ]),
    ]),
  ],
  format: chapters,
  scrivx: (scrivx) => {
    scrivx.sectionTypes.levels.containers = [
      'T-SECTION',
      'T-SECTION',
      'T-SECTION',
      'T-HEADING',
      'T-SECTION',
    ];
  },
  compile: (settings) => {
    settings.formats[0]!.frontAndBackMatter = {
      defaultFront: { add: true, folderId: 'FM' },
      defaultBack: { add: true, folderId: 'BM' },
    };
  },
});

describe('a new heading after a matter item', () => {
  it('pins the section type the compile gives the item it follows, at its level in the matter', async () => {
    const gamma: ItemSpec = { id: 'G', title: 'Gamma', text: 'g', section: 'T-HEADING' };
    const committed = await readModel(await fixtureProject(backMatter()));
    const now = await readModel(await fixtureProject(backMatter()));
    const markdown = await compileModel(await readModel(await fixtureProject(backMatter([gamma]))));
    expect(markdown).toContain('\n### Chapter: Matter');
    expect(markdown).toContain('\n### Chapter: Gamma');
    const set = await uncompile({
      committed,
      project: now,
      output: 'out.md',
      read: async () => markdown,
    });
    expect(
      set.documents.map(({ item, place }) => ({
        place,
        title: item.title,
        sectionType: item.metadata?.sectionType?.id,
      })),
    ).toEqual([{ place: { after: 'M1' }, title: 'Gamma', sectionType: 'T-HEADING' }]);
  });
});

import { describe, expect, it } from 'vite-plus/test';
import type { ItemSpec } from '../../test/binder-items.ts';
import { filtered } from '../../test/compile-project.ts';
import { fixtureProject } from '../../test/fixture.ts';
import { emptyMetadata } from '../binder/binder-item.ts';
import { compileInput, readModel } from '../project/model.ts';
import { findItem, indexBinder } from '../project/project.ts';
import type { Project } from '../project/project.ts';
import { compileContentsAsync, compiledTypeId } from './compile-contents.ts';
import { listFormats, writeFormat } from './compile-format.ts';
import type { FileType } from './file-type.ts';
import { placedTypes } from './placed-types.ts';
import type { CompileGroup } from './compile-group.ts';

/** A folder that holds one document, for front or back matter. */
const matter = (id: string, children: ItemSpec[] = [{ id: `${id}-T`, text: id }]): ItemSpec => ({
  id,
  type: 'Folder',
  title: id,
  children,
});

/**
 * A project whose Draft holds a part with a document in it, with front matter at the top of the
 * binder and back matter in a folder beside it. Documents take Section at level 1 and Heading
 * below, so a document's level shows in its type.
 */
async function project(): Promise<Project> {
  const made = await fixtureProject({
    items: [
      { id: 'P', type: 'Folder', title: 'Part', children: [{ id: 'A', title: 'A', text: 'a' }] },
    ],
    topLevel: [matter('FM'), matter('SETS', [matter('BM')])],
    compile: (settings) => {
      settings.formats[0]!.frontAndBackMatter = {
        defaultFront: { add: true, folderId: 'FM' },
        defaultBack: { add: true, folderId: 'BM' },
      };
    },
  });
  made.sectionTypes.levels.files = ['T-SECTION', 'T-SECTION', 'T-HEADING'];
  return made;
}

/** Gives an item a section type for its subdocuments. */
function giving(made: Project, id: string, childDefault: string) {
  const item = findItem(indexBinder(made.binder), id);
  item.metadata = { ...emptyMetadata(), sectionType: { id: '', childDefault } };
}

/** Each compiled item's section type, and the one its place in the binder gives it, by ID. */
async function types(made: Project, group?: CompileGroup) {
  const contents = await compileContentsAsync(compileInput(await readModel(made)), { group });
  const placed = placedTypes(made);
  return contents.map((entry) => ({
    id: entry.item.id,
    compiled: compiledTypeId(made, entry),
    placed: placed(entry.item).id,
  }));
}

describe('the section type each compiled item takes', () => {
  it("is the one the Draft and the matter folders' Default Subdocument Type gives, as the inspector shows it", async () => {
    const made = await project();
    giving(made, 'DRAFT', 'T-SECTION');
    giving(made, 'FM', 'T-HEADING');
    giving(made, 'SETS', 'T-SECTION');
    const listed = await types(made);
    expect(listed.map(({ id, compiled }) => [id, compiled])).toEqual([
      ['FM-T', 'T-HEADING'],
      ['P', 'T-SECTION'],
      ['A', 'T-SECTION'],
      ['BM-T', 'T-SECTION'],
    ]);
    for (const { compiled, placed } of listed) {
      expect(compiled).toBe(placed);
    }
  });

  it("goes by matter's level in the binder, and the inspector gives the same", async () => {
    const listed = await types(await project());
    expect(listed.find(({ id }) => id === 'BM-T')).toEqual({
      id: 'BM-T',
      compiled: 'T-HEADING',
      placed: 'T-HEADING',
    });
    for (const { compiled, placed } of listed) {
      expect(compiled).toBe(placed);
    }
  });

  it("gives a container group's items the Draft's Default Subdocument Type", async () => {
    const made = await project();
    giving(made, 'DRAFT', 'T-SECTION');
    const listed = await types(made, { kind: 'container', id: 'P' });
    expect(listed.find(({ id }) => id === 'P')).toMatchObject({ compiled: 'T-SECTION' });
  });
});

describe('placedTypes', () => {
  it('names the group above that gives the type, and goes by the binder level outside the matter', async () => {
    const made = await project();
    giving(made, 'SETS', 'T-HEADING');
    const index = indexBinder(made.binder);
    const placed = placedTypes(made);
    expect(placed(findItem(index, 'BM-T'))).toEqual({
      id: 'T-HEADING',
      from: findItem(index, 'SETS'),
    });
    expect(placed(findItem(index, 'A'))).toEqual({ id: 'T-HEADING' });
    expect(placed(findItem(index, 'SETS'))).toEqual({ id: 'T-HEADING' });
  });

  it('narrows the compile by a saved search for the type, the same in matter that one file type has', async () => {
    const made = await project();
    const { compileSettings } = made;
    compileSettings!.formats[0]!.frontAndBackMatter!.perFileType = {
      mmd: { front: { add: true, folderId: 'P', lock: true } },
    };
    made.collections.push({
      id: 'S',
      type: 'SavedSearch',
      title: 'Sections',
      color: [0.5, 0.5, 0.5],
      searchSettings: {
        operator: 'Any',
        type: 'SectionType',
        caseSensitive: false,
        ignoreDiacritics: false,
        search: 'Section',
      },
    });
    filtered({ state: 'On', exclude: true, type: 'Collection', collectionId: 'S' })(
      compileSettings!,
    );
    const [format] = await listFormats(made);
    format!.model.supportedTypes = ['mmd', 'mmd-latex'];
    await made.files.writeAll([[format!.file, new TextEncoder().encode(writeFormat(format!))]]);
    // The document takes Heading two levels down in the binder, also where its folder is the front
    // matter of .md.
    const compiled = async (fileType: FileType) =>
      (
        await compileContentsAsync(
          compileInput(await readModel(made, { format: format!.file, fileType })),
        )
      ).some(({ item }) => item.id === 'A');
    expect([await compiled('mmd'), await compiled('mmd-latex')]).toEqual([true, true]);
  });
});

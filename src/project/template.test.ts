import { unzipSync } from 'fflate';
import * as path from 'pathe';
import { describe, expect, it, vi } from 'vite-plus/test';
import { addItem } from '../binder/binder-place.ts';
import { projectDocuments } from '../document/document.ts';
import { EditError } from '../edit/edit-pieces.ts';
import { applyEdits, readForEditing } from '../edit/editable.ts';
import { typedForms } from '../../test/typed-forms.ts';
import { markupText } from '../rtf/markup.ts';
import { latin1Bytes, latin1Text, readTextAsync, textBytes } from './files.ts';
import { memoryFiles } from './memory-files.ts';
import { createProject } from './new-project.ts';
import { flatten, openInMemory } from './project.ts';
import type { Project } from './project.ts';
import { saveProject } from './save.ts';
import { readChecksums, checksumOf } from './search-index.ts';
import {
  createFromTemplate,
  listTemplates,
  readTemplate,
  templateInfoSchema,
  writeTemplate,
} from './template.ts';
import type { TemplateInfo } from './template.ts';
import { MACHINE } from '../../test/written-on.ts';
import { isThere } from './file-reads.ts';

const PLACEHOLDERS =
  'By <$template_fullName> (<$template_initial>) of <$template_city>, for <$template_projectName>.';
const INFO: TemplateInfo = {
  title: 'Test Novel',
  category: 'Tests',
  icon: { preset: 'TemplateBlank' },
  includeStyles: true,
};
const IMAGE = Uint8Array.from([0, 1, 2, 0x89, 0xff]);

/** Writes Markdown into an item of a project. */
async function write(project: Project, id: string, markdown: string) {
  const model = await readForEditing(project);
  const item = flatten(project.binder).find((each) => each.id === id)!;
  const { edits } = await (await typedForms(model, [item])).itemEdits(id, markdown);
  await saveProject(project, {
    documents: await applyEdits(project, model.documents.promises, edits),
  });
}

/** A project made here, with placeholders in its first document and a link to it in a second. */
async function source() {
  const files = memoryFiles();
  const project = await createProject('/work', 'Source', MACHINE, files);
  const [first] = project.binder[0]!.children;
  const second = addItem(project, 'Text', 'Second', { parent: project.binder[0]! });
  await saveProject(project);
  await write(project, first!.id, PLACEHOLDERS);
  await write(project, second.id, `See [the first](scrivlnk://${first!.id}).`);
  await files.writeAll([['/work/Source.scriv/Files/user.lock', textBytes('')]]);
  await files.writeAll([['/work/Source.scriv/Snapshots/old.snapshot', textBytes('old')]]);
  return { files, project, first: first!, second };
}

/** The source project saved as a template and read back. */
async function saved(info: TemplateInfo = INFO) {
  const made = await source();
  await writeTemplate(
    made.project,
    '/templates/Test Novel.scrivtemplate',
    info,
    made.files.promises,
  );
  return {
    ...made,
    template: await readTemplate('/templates/Test Novel.scrivtemplate', made.files.promises),
  };
}

const textOf = async (project: Project, id: string) =>
  (await projectDocuments(project.dir, project.files).promises.text(id)).paragraphs
    .map(({ content }) => markupText(content))
    .join('\n');

describe('a template', () => {
  it('reads back what it was written with, and the project it holds', async () => {
    const { files, template } = await saved();
    expect(template).toMatchObject({ ...INFO, name: 'Source' });
    const held = [...template.files.keys()];
    expect(held).toContain('Source.scrivx');
    expect(held).toContain('Settings/templateinfo.xml');
    expect(held).not.toContain('Files/user.lock');
    expect(held).not.toContain('Settings/recents.txt');
    expect(template.files.get('Source.scrivx')).toEqual(
      await files.promises.readFile('/work/Source.scriv/Source.scrivx'),
    );
  });

  it('is written as Scrivener writes one, and says the same inside its project', async () => {
    const { files, template } = await saved();
    const written = await readTextAsync(files.promises, '/templates/Test Novel.scrivtemplate');
    expect(written.split('\n').slice(0, 6)).toEqual([
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<ScrivenerTemplate Version="1.0">',
      '    <Title>Test Novel</Title>',
      '    <Category Custom="Tests">Miscellaneous</Category>',
      '    <ImageName>TemplateBlank</ImageName>',
      '    <IncludeStyles>Yes</IncludeStyles>',
    ]);
    const [, zip] = /<ProjectZipData Type="Base64">(.*)<\/ProjectZipData>/.exec(written)!;
    expect(Object.keys(unzipSync(latin1Bytes(atob(zip!))))).toContain('Source.scriv/Source.scrivx');
    const inner = new TextDecoder().decode(template.files.get('Settings/templateinfo.xml'));
    expect(inner).toBe(
      '<?xml version="1.0" encoding="UTF-8"?>\n<TemplateSettings Version="1.0">\n    <Title>Test Novel</Title>\n    <Category Custom="Tests">Miscellaneous</Category>\n    <ImageName>TemplateBlank</ImageName>\n    <IncludeStyles>Yes</IncludeStyles>\n</TemplateSettings>',
    );
  });

  it.each(['Blank', 'Fiction'])(
    'names %s, one of Scrivener’s own categories, as it does',
    async (category) => {
      const { files, template } = await saved({ ...INFO, category });
      expect(template.category).toBe(category);
      const written = await readTextAsync(files.promises, '/templates/Test Novel.scrivtemplate');
      expect(written).toContain(`\n    <Category>${category}</Category>\n`);
    },
  );

  it('reads the category of one Scrivener saved under a category of its own', async () => {
    const { files } = await saved();
    const file = '/templates/Test Novel.scrivtemplate';
    const written = (await readTextAsync(files.promises, file)).replace(
      /<Category .*<\/Category>/,
      '<Category Custom="Fixture Category">Miscellaneous</Category>',
    );
    await files.writeAll([[file, textBytes(written)]]);
    expect((await readTemplate(file, files.promises)).category).toBe('Fixture Category');
  });

  it('keeps an image of its own as its icon, and leaves styles unsaid when they are off', async () => {
    const { files, template } = await saved({
      ...INFO,
      icon: { image: IMAGE },
      includeStyles: false,
    });
    expect(template.icon).toEqual({ image: IMAGE });
    expect(template.includeStyles).toBe(false);
    const written = await readTextAsync(files.promises, '/templates/Test Novel.scrivtemplate');
    expect(written).toContain('<CustomImageData Type="Base64">');
    expect(written).not.toContain('ImageName');
    expect(written).not.toContain('IncludeStyles');
  });

  it('fits the schema of what Save As Template asks for, as read, and an icon that is no image does not', async () => {
    const { template } = await saved({ ...INFO, icon: { image: IMAGE } });
    const { title, category, icon, includeStyles } = template;
    expect(templateInfoSchema.parse({ title, category, icon, includeStyles })).toEqual({
      title,
      category,
      icon: { image: IMAGE },
      includeStyles,
    });
    expect(templateInfoSchema.safeParse({ ...INFO, icon: { image: 'bytes' } }).success).toBe(false);
  });

  it('is listed with the others in its folder, by file name', async () => {
    const { files, project } = await saved();
    await writeTemplate(
      project,
      '/templates/Another.scrivtemplate',
      { ...INFO, title: 'Another' },
      files.promises,
    );
    await files.writeAll([['/templates/notes.txt', textBytes('not one')]]);
    const { icon, includeStyles } = INFO;
    expect(await listTemplates('/templates', files.promises)).toEqual([
      {
        title: 'Another',
        category: 'Tests',
        icon,
        includeStyles,
        file: '/templates/Another.scrivtemplate',
      },
      { ...INFO, file: '/templates/Test Novel.scrivtemplate' },
    ]);
  });

  it.each([
    ['text that is not XML', 'not a template'],
    [
      'a template with no project',
      '<ScrivenerTemplate Version="1.0"><Title>T</Title></ScrivenerTemplate>',
    ],
    [
      'a template with no icon',
      '<ScrivenerTemplate Version="1.0"><Title>T</Title><Category>C</Category><ProjectZipData Type="Base64">AAAA</ProjectZipData></ScrivenerTemplate>',
    ],
    [
      'a project that is not a zip',
      '<ScrivenerTemplate Version="1.0"><Title>T</Title><Category>C</Category><ImageName>TemplateBlank</ImageName><ProjectZipData Type="Base64">AAAA</ProjectZipData></ScrivenerTemplate>',
    ],
    [
      'an empty zip',
      '<ScrivenerTemplate Version="1.0"><Title>T</Title><Category>C</Category><ImageName>TemplateBlank</ImageName><ProjectZipData Type="Base64">UEsFBgAAAAAAAAAAAAAAAAAAAAAAAA==</ProjectZipData></ScrivenerTemplate>',
    ],
  ])('refuses %s', async (_what, written) => {
    const files = memoryFiles([['/bad.scrivtemplate', textBytes(written)]]);
    await expect(() => readTemplate('/bad.scrivtemplate', files.promises)).rejects.toThrow(
      '/bad.scrivtemplate is not a project template.',
    );
  });

  it('refuses a template whose bytes are not all UTF-8, which a write from its read would change', async () => {
    const written = textBytes(
      '<ScrivenerTemplate Version="1.0"><Title>T</Title></ScrivenerTemplate>',
    );
    const bytes = new Uint8Array([...written.slice(0, 40), 0xe9, ...written.slice(40)]);
    const files = memoryFiles([['/bad.scrivtemplate', bytes]]);
    await expect(() => readTemplate('/bad.scrivtemplate', files.promises)).rejects.toThrow(
      new EditError(
        '/bad.scrivtemplate is not a project template: it holds bytes that are not UTF-8.',
      ),
    );
  });
});

describe('a project from a template', () => {
  it('has the new name, the template’s items under the template’s IDs, and links to them', async () => {
    const { files, template, first, second } = await saved();
    const project = await createFromTemplate(
      '/new',
      'Mine',
      template,
      { device: MACHINE },
      files.promises,
    );
    expect(project.dir).toBe('/new/Mine.scriv');
    const [one, two] = project.binder[0]!.children;
    expect([one!.title, two!.title]).toEqual([first.title, 'Second']);
    expect([one!.id, two!.id]).toEqual([first.id, second.id]);
    expect(
      await readTextAsync(files.promises, `/new/Mine.scriv/Files/Data/${two!.id}/content.rtf`),
    ).toContain(one!.id);
    const sums = readChecksums(
      await readTextAsync(files.promises, '/new/Mine.scriv/Files/Data/docs.checksum'),
    );
    expect(sums.size).toBeGreaterThan(0);
    for (const [key, sum] of sums) {
      const [id, file] = key.split('/');
      expect(sum).toBe(
        checksumOf(
          await files.promises.readFile(`/new/Mine.scriv/Files/Data/${id!.toUpperCase()}/${file}`),
        ),
      );
    }
  });

  it('keeps the template’s snapshots and templateinfo.xml, and is refused where one is', async () => {
    const { files, template } = await saved();
    await createFromTemplate('/new', 'Mine', template, { device: MACHINE }, files.promises);
    expect(await readTextAsync(files.promises, '/new/Mine.scriv/Snapshots/old.snapshot')).toBe(
      'old',
    );
    expect(await readTextAsync(files.promises, '/new/Mine.scriv/Settings/templateinfo.xml')).toBe(
      new TextDecoder().decode(template.files.get('Settings/templateinfo.xml')),
    );
    await expect(
      createFromTemplate('/new', 'Mine', template, { device: MACHINE }, files.promises),
    ).rejects.toThrow('already there');
  });

  it('saves what changes in it later to the file system it was made in, and nothing else', async () => {
    const { files, template } = await saved();
    const device = { device: MACHINE };
    const project = await createFromTemplate('/new', 'Mine', template, device, files.promises);
    files.takeChanges();
    const item = project.binder[0]!.children[0]!;
    item.title = 'Renamed';
    await saveProject(project);
    expect([...files.takeChanges().written.keys()]).toEqual(['/new/Mine.scriv/Mine.scrivx']);
    expect(flatten((await openInMemory('/new/Mine.scriv', files)).binder)).toContainEqual(
      expect.objectContaining({ id: item.id, title: 'Renamed' }),
    );
  });

  it('goes in a folder given by a relative path, under the current folder', async () => {
    const { files, template } = await saved();
    const project = await createFromTemplate(
      'new',
      'Mine',
      template,
      { device: MACHINE },
      files.promises,
    );
    expect(project.dir).toBe(path.resolve('new/Mine.scriv'));
  });

  it('has an identifier of its own each time, and no backups of the binder', async () => {
    const { files, project: made } = await source();
    await files.writeAll([['/work/Source.scriv/Files/binder.backup', textBytes('backup')]]);
    await files.writeAll([['/work/Source.scriv/Files/binder.autosave', textBytes('autosave')]]);
    await writeTemplate(made, '/t.scrivtemplate', INFO, files.promises);
    const template = await readTemplate('/t.scrivtemplate', files.promises);
    expect([...template.files.keys()]).toContain('Files/binder.backup');
    const one = await createFromTemplate(
      '/new',
      'One',
      template,
      { device: MACHINE },
      files.promises,
    );
    const two = await createFromTemplate(
      '/new',
      'Two',
      template,
      { device: MACHINE },
      files.promises,
    );
    const identifiers = new Set([made.identifier, one.identifier, two.identifier]);
    expect(identifiers.size).toBe(3);
    expect(await isThere(files.promises, '/new/One.scriv/Files/binder.backup')).toBe(false);
    expect(await isThere(files.promises, '/new/One.scriv/Files/binder.autosave')).toBe(false);
  });

  it("leaves out every .DS_Store, the Finder's and not the project's, never reading one", async () => {
    const { files, project: made } = await source();
    const stores = ['.DS_Store', 'Files/.DS_Store', 'Snapshots/.DS_Store'];
    for (const file of stores) {
      await files.writeAll([[`/work/Source.scriv/${file}`, textBytes('Finder')]]);
    }
    const read = vi.spyOn(files.promises, 'readFile');
    await writeTemplate(made, '/t.scrivtemplate', INFO, files.promises);
    const held = [...(await readTemplate('/t.scrivtemplate', files.promises)).files.keys()];
    for (const file of stores) {
      expect(held).not.toContain(file);
    }
    expect(held).toContain('Snapshots/old.snapshot');
    const asked = read.mock.calls.map(([file]) => file);
    expect(asked).toContain('/work/Source.scriv/Snapshots/old.snapshot');
    expect(asked.filter((file) => file.endsWith('.DS_Store'))).toEqual([]);
  });

  it('fills the placeholders it has details for, and leaves the rest', async () => {
    const { files, template } = await saved();
    const author = { firstName: 'Ada', lastName: 'Byron' };
    const project = await createFromTemplate(
      '/new',
      'Mine',
      template,
      { device: MACHINE, author },
      files.promises,
    );
    expect(await textOf(project, project.binder[0]!.children[0]!.id)).toBe(
      'By Ada Byron (A) of <$template_city>, for Mine.',
    );
    const other = await createFromTemplate(
      '/new',
      'Other',
      template,
      { device: MACHINE },
      files.promises,
    );
    expect(await textOf(other, other.binder[0]!.children[0]!.id)).toBe(
      'By <$template_fullName> (<$template_initial>) of <$template_city>, for Other.',
    );
    const full = { fullName: 'A. B.', initial: 'Z', city: 'Bath' };
    const third = await createFromTemplate(
      '/new',
      'Third',
      template,
      { device: MACHINE, author: full },
      files.promises,
    );
    expect(await textOf(third, third.binder[0]!.children[0]!.id)).toBe(
      'By A. B. (Z) of Bath, for Third.',
    );
  });

  it('keeps every placeholder as written when told to', async () => {
    const { files, template } = await saved();
    const options = { device: MACHINE, author: { city: 'Bath' }, keepPlaceholders: true };
    const project = await createFromTemplate('/new', 'Mine', template, options, files.promises);
    expect(await textOf(project, project.binder[0]!.children[0]!.id)).toBe(PLACEHOLDERS);
  });

  it('takes the template’s styles only when the template says so', async () => {
    const { files, project: made } = await source();
    made.styles = made.styles.slice(0, 1);
    await saveProject(made);
    const own = await readTextAsync(files.promises, '/work/Source.scriv/Files/styles.xml');
    await writeTemplate(made, '/on.scrivtemplate', INFO, files.promises);
    await writeTemplate(
      made,
      '/off.scrivtemplate',
      { ...INFO, includeStyles: false },
      files.promises,
    );
    const options = { device: MACHINE, keepPlaceholders: true };
    await createFromTemplate(
      '/new',
      'On',
      await readTemplate('/on.scrivtemplate', files.promises),
      options,
      files.promises,
    );
    await createFromTemplate(
      '/new',
      'Off',
      await readTemplate('/off.scrivtemplate', files.promises),
      options,
      files.promises,
    );
    // Filling the placeholders saves the project, which writes no styles file either.
    const filled = { device: MACHINE, author: { firstName: 'Ada' } };
    await createFromTemplate(
      '/new',
      'Filled',
      await readTemplate('/off.scrivtemplate', files.promises),
      filled,
      files.promises,
    );
    expect(await readTextAsync(files.promises, '/new/On.scriv/Files/styles.xml')).toBe(own);
    const names = async (dir: string) =>
      (await openInMemory(dir, files)).styles.map(({ name }) => name);
    expect(await names('/new/On.scriv')).toHaveLength(1);
    for (const off of ['/new/Off.scriv', '/new/Filled.scriv']) {
      expect(await isThere(files.promises, `${off}/Files/styles.xml`)).toBe(false);
      expect(await names(off)).toEqual([]);
    }
  });

  it('with its styles off, has no styles and leaves the text’s style markers as written', async () => {
    const { files, project: made } = await source();
    const quoted = addItem(made, 'Text', 'Quoted', { parent: made.binder[0]! });
    await saveProject(made);
    await write(made, quoted.id, '> A quote.');
    const marked = (await projectDocuments(made.dir, files).promises.text(quoted.id)).styleIds;
    expect(marked).toHaveLength(1);
    await writeTemplate(
      made,
      '/off.scrivtemplate',
      { ...INFO, includeStyles: false },
      files.promises,
    );
    const template = await readTemplate('/off.scrivtemplate', files.promises);
    const off = await createFromTemplate(
      '/new',
      'Off',
      template,
      { device: MACHINE, keepPlaceholders: true },
      files.promises,
    );
    expect(off.styles).toEqual([]);
    const copy = flatten(off.binder).find(({ title }) => title === 'Quoted')!;
    expect((await projectDocuments(off.dir, files).promises.text(copy.id)).styleIds).toEqual(
      marked,
    );
  });

  it('keeps a checksum for an item the project does not have, and makes none where there were none', async () => {
    const { files, template } = await saved();
    const sums = 'Files/Data/docs.checksum';
    const held = `${new TextDecoder().decode(template.files.get(sums))}\nabc/content.rtf=00`;
    template.files.set(sums, textBytes(held));
    await createFromTemplate('/new', 'Mine', template, { device: MACHINE }, files.promises);
    const made = await readTextAsync(files.promises, `/new/Mine.scriv/${sums}`);
    expect(readChecksums(made).get('abc/content.rtf')).toBe('00');
    // Each other line stays, though a document the placeholders filled has a new checksum.
    expect([...readChecksums(made).keys()]).toEqual([...readChecksums(held).keys()]);
    template.files.delete(sums);
    await createFromTemplate(
      '/new',
      'Other',
      template,
      { device: MACHINE, keepPlaceholders: true },
      files.promises,
    );
    expect(await isThere(files.promises, `/new/Other.scriv/${sums}`)).toBe(false);
  });

  it('keeps the template’s checksums as it holds them, every line and line ending', async () => {
    const { files, template } = await saved();
    const sums = 'Files/Data/docs.checksum';
    const lines = latin1Text(template.files.get(sums)!)
      .split('\n')
      .filter((line) => line !== '');
    const [first, ...rest] = lines;
    const odd = ['not a checksum \xff', 'abc/content.rtf=00', ''];
    const held = [first!.replace(/=.*/u, '=stale'), ...rest, ...odd].join('\r\n');
    template.files.set(sums, latin1Bytes(held));
    await createFromTemplate(
      '/new',
      'Mine',
      template,
      { device: MACHINE, keepPlaceholders: true },
      files.promises,
    );
    expect(latin1Text(await files.promises.readFile(`/new/Mine.scriv/${sums}`))).toBe(held);
  });

  it('refuses a template whose project has no project file', async () => {
    const { files, template } = await saved();
    template.files.delete('Source.scrivx');
    await expect(
      createFromTemplate('/new', 'Mine', template, { device: MACHINE }, files.promises),
    ).rejects.toThrow('The template "Test Novel" holds no project.');
  });
});

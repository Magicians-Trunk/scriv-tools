import { describe, expect, it } from 'vite-plus/test';
import { writtenOn } from '../../test/written-on.ts';
import { newUnread } from '../xml/xml-codec.ts';
import { writeXml } from '../xml/xml-write.ts';
import { parseXml } from '../xml/xml.ts';
import { latin1Bytes, textBytes } from './files.ts';
import { memoryFiles } from './memory-files.ts';
import { createProject } from './new-project.ts';
import { openInMemory } from './project.ts';
import { scrivxFile } from './scrivx.ts';
import { createFromTemplate, readTemplate, writeTemplate } from './template.ts';
import type { TemplateInfo } from './template.ts';
import { isThere } from './file-reads.ts';

const INFO: TemplateInfo = {
  title: 'Test Novel',
  category: 'Tests',
  icon: { preset: 'TemplateBlank' },
  includeStyles: true,
};
const MACHINE = 'Ada-Lovelaces-MacBook-Pro';
/** The machine a person makes a project from the template on. */
const THEIRS = 'Grace-Hoppers-iMac';
const PROJECT_FILE = '/work/Source.scriv/Source.scrivx';

/** A project made here, its project file then saved by Scrivener on Ada's machine. */
async function savedOnAdasMachine() {
  const files = memoryFiles();
  const project = await createProject('/work', 'Source', MACHINE, files);
  await files.writeAll([[PROJECT_FILE, textBytes(writtenOn(project, MACHINE))]]);
  return { files, project: await openInMemory(PROJECT_FILE, files) };
}

/** A template Scrivener saved on Ada's machine, and its project file names it. */
async function scrivenersTemplate() {
  const { files, project } = await savedOnAdasMachine();
  await writeTemplate(project, '/t.scrivtemplate', INFO, files.promises);
  const read = await readTemplate('/t.scrivtemplate', files.promises);
  read.files.set('Source.scrivx', textBytes(writtenOn(project, MACHINE)));
  return { files, template: read };
}

/** The device a template's project file names. */
const templateDevice = (bytes: Uint8Array) =>
  scrivxFile.read(parseXml(new TextDecoder().decode(bytes), scrivxFile.name)!, newUnread()).device;

describe('the device a template names', () => {
  it("is the project's own in a template written from a project saved on a machine", async () => {
    const { files, project } = await savedOnAdasMachine();
    expect(project.device).toBe(MACHINE);
    await writeTemplate(project, '/t.scrivtemplate', INFO, files.promises);
    const written = (await readTemplate('/t.scrivtemplate', files.promises)).files.get(
      'Source.scrivx',
    )!;
    expect(templateDevice(written)).toBe(MACHINE);
  });

  it('refuses a project file holding what the library cannot write back, writing no template', async () => {
    const { files, project } = await savedOnAdasMachine();
    const written = scrivxFile.write(project);
    written.attributes.push(['Unknown', 'yes']);
    await files.writeAll([[PROJECT_FILE, textBytes(writeXml(written))]]);
    await expect(() =>
      writeTemplate(project, '/t.scrivtemplate', INFO, files.promises),
    ).rejects.toThrow('the Unknown attribute');
    expect(await isThere(files.promises, '/t.scrivtemplate')).toBe(false);
  });
});

describe('the device a project made from a template names', () => {
  it("is the machine it is made on, not the template's, its placeholders kept or filled", async () => {
    const { files, template: made } = await scrivenersTemplate();
    expect(templateDevice(made.files.get('Source.scrivx')!)).toBe(MACHINE);
    const keep = { device: THEIRS, keepPlaceholders: true };
    const kept = await createFromTemplate('/new', 'Kept', made, keep, files.promises);
    const filled = await createFromTemplate(
      '/new',
      'Filled',
      made,
      { device: THEIRS },
      files.promises,
    );
    expect(
      await Promise.all(
        [kept, filled].map(async ({ file }) => (await openInMemory(file, files)).device),
      ),
    ).toEqual([THEIRS, THEIRS]);
  });

  it('refuses a template whose project file it cannot write back, writing nothing', async () => {
    const { files, template: made } = await scrivenersTemplate();
    const project = await openInMemory(PROJECT_FILE, files);
    const unknown = scrivxFile.write(project);
    unknown.attributes.push(['Unknown', 'yes']);
    made.files.set('Source.scrivx', textBytes(writeXml(unknown)));
    const create = () =>
      createFromTemplate('/new', 'Mine', made, { device: THEIRS }, files.promises);
    await expect(create()).rejects.toThrow('the Unknown attribute');
    // Scrivener writes UTF-8: a name in Latin-1 is a byte that is not.
    made.files.set('Source.scrivx', latin1Bytes(writtenOn(project, 'Ad\u00e9le-Mac')));
    await expect(create()).rejects.toThrow('bytes that are not UTF-8');
    expect(await isThere(files.promises, '/new/Mine.scriv')).toBe(false);
  });
});

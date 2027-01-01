import * as fs from 'node:fs';
import * as path from 'node:path';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { EXIT } from '@magicians/command-line/exit-codes';
import { refused, streams, told } from '../../test/cli-streams.ts';
import { fixtureFiles } from '../../test/fixture.ts';
import { heldFixture } from '../../test/held-fixture.ts';
import { DISK_FOLDER, filesOnDisk, onDisk, putOnDisk } from '../../test/memory-node-fs.ts';
import { rtfDocument } from '../../test/rtf-builder.ts';
import type { CustomField, Label } from '../project/scrivx.ts';
import type { ListUses } from '../project/project-lists.ts';
import type { ProjectStyle } from '../project/project-styles.ts';
import type { StructureItem } from '../binder/structure.ts';
import { CODE_BLOCK_TYPE } from '../compile/format-manage.ts';
import type { Tool } from '@magicians/command-line/tool';

const run = vi.hoisted(() => ({
  command: undefined as Tool | undefined,
}));

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);
// A project made here is named for Ada's Mac, never this one.
vi.mock(import('../project/local-files.ts'), async (original) => ({
  ...(await original()),
  machineDevice: async () => 'Adas-MacBook-Pro',
}));

beforeAll(async () => {
  run.command = (await import('./main.ts')).tool;
});

/** What a command writes to stdout and to stderr. */
const ran = (...rawArgs: string[]) => streams(run.command!, rawArgs);

const stdout = async (...rawArgs: string[]) => (await ran(...rawArgs)).stdout;

interface Lists {
  sectionTypes: {
    definitions: { id: string; name: string }[];
    levels: Record<'folders' | 'containers' | 'files', string[]>;
  };
  labels: { title: string; defaultId: string; labels: Label[] };
  statuses: { title: string; defaultId: string; statuses: Label[] };
  fields: CustomField[];
  styles: Omit<ProjectStyle, 'format'>[];
  uses: ListUses;
}

let dir: string;
let page: string;
/** The files of the project every test starts from, made once for the file. */
let made: ReadonlyMap<string, Uint8Array>;

/** A new project on the disk in memory, with one more text in its Draft. */
beforeAll(async () => {
  dir = (await stdout('project', 'new', 'Docs', '--folder', DISK_FOLDER)).trim();
  const [draft]: StructureItem[] = JSON.parse(await stdout('binder', 'show', dir));
  page = (await stdout('item', 'add', dir, `id:${draft!.id}`, '--title', 'Page')).trim();
  made = filesOnDisk();
});

/** A copy of the project of its own for each test. */
beforeEach(() => {
  putOnDisk(made);
});

/** Scrivener's own check-editor project, read once for the file. */
const CHECK_EDITOR = heldFixture('check-editor.scriv');

/** The text of a file in memory. */
const text = (file: string) => fs.readFileSync(file, 'utf8');

/** Writes `held` to a file in memory, with the folder it needs. */
function put(file: string, held: string) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, held);
}

/** The project's .scrivx file, which every save writes. */
const scrivx = () => path.join(dir, `${path.basename(dir, '.scriv')}.scrivx`);

describe('add and field add', () => {
  it("add prints only the new item's ID, and lists the files it wrote on stderr", async () => {
    const { stdout: printed, stderr: files } = await ran('item', 'add', dir, '--top');
    const structure: StructureItem[] = JSON.parse(await stdout('binder', 'show', dir));
    expect(printed).toBe(`${structure[0]!.id}\n`);
    expect(files.split('\n')).toContain(scrivx());
  });

  it("field add prints only the new field's ID, and lists the files it wrote on stderr", async () => {
    const { stdout: printed, stderr: files } = await ran('field', 'add', dir, 'Owner');
    expect(printed).toBe('owner\n');
    expect(files.split('\n')).toContain(scrivx());
  });
});

describe('convert', () => {
  it('turns the item into a folder or a file, and refuses anything else for --to', async () => {
    const type = async () => {
      const [draft]: StructureItem[] = JSON.parse(await stdout('binder', 'show', dir));
      return draft!.children.find(({ id }) => id === page)!.type;
    };
    await ran('item', 'convert', dir, `id:${page}`, '--to', 'folder');
    expect(await type()).toBe('Folder');
    await ran('item', 'convert', dir, `id:${page}`, '--to', 'text');
    expect(await type()).toBe('Text');
    expect((await ran('item', 'convert', dir, `id:${page}`, '--to', 'pdf')).stderr).toContain(
      '--to takes one of these values: folder, text.',
    );
  });
});

const lists = async (project = dir): Promise<Lists> =>
  JSON.parse(await stdout('project', 'lists', project));
const names = (entries: { name: string }[]) => entries.map(({ name }) => name);

const types = async () => (await lists()).sectionTypes;
/** The levels of a kind, each as its type's name. */
async function levels(kind: 'folders' | 'containers' | 'files') {
  const { definitions, levels: held } = await types();
  return held[kind].map((id) => definitions.find((type) => type.id === id)!.name);
}

/** What `section-type level` wrote, and its exit code. */
const level = (...rest: string[]) => ran('section-type', 'level', dir, ...rest);

describe('section-type', () => {
  it('adds, renames, moves and removes a type', async () => {
    await stdout('section-type', 'add', dir, 'Appendix', '--index', '0');
    await stdout('section-type', 'add', dir, 'Glossary');
    expect(names((await types()).definitions)).toEqual([
      'Appendix',
      'Heading',
      'Sub-Heading',
      'Section',
      'Glossary',
    ]);
    await stdout('section-type', 'set', dir, 'Appendix', '--name', 'Annex', '--index', '4');
    await stdout('section-type', 'set', dir, 'Glossary');
    await stdout('section-type', 'remove', dir, 'Glossary', '--yes');
    expect(names((await types()).definitions)).toEqual([
      'Heading',
      'Sub-Heading',
      'Section',
      'Annex',
    ]);
  });

  it('refuses a name the list has at another place, one it has not, and a place that is no number', async () => {
    const before = text(scrivx());
    expect(await ran('section-type', 'add', dir, 'Heading', '--index', '0')).toEqual({
      stdout: '',
      stderr: '',
      exit: EXIT.done,
    });
    expect(text(scrivx())).toBe(before);
    const elsewhere = ran('section-type', 'add', dir, 'Heading', '--index', '2');
    expect(await refused(elsewhere, EXIT.alreadyThere)).toContain(
      'The project already has the section type "Heading". Its place is 0, not 2.',
    );
    expect(
      await refused(ran('section-type', 'set', dir, 'Section', '--name', 'Heading')),
    ).toContain('There is already a section type called "Heading".');
    expect(await refused(ran('section-type', 'remove', dir, 'Nope'), EXIT.notFound)).toContain(
      'There is no section type called "Nope". There are: Heading, Sub-Heading, Section',
    );
    expect(
      await told(run.command!, ['section-type', 'add', dir, 'New', '--index', 'two']),
    ).toContain('--index takes a whole number, from 0.');
  });

  it('removes a type an item has by hand, which goes by the structure again', async () => {
    await stdout('item', 'set', dir, `id:${page}`, '--section', 'Sub-Heading');
    await stdout('section-type', 'remove', dir, 'Sub-Heading', '--yes');
    expect(names((await types()).definitions)).toEqual(['Heading', 'Section']);
  });

  it('leaves a type renamed to the name it has as it is', async () => {
    await stdout('section-type', 'set', dir, 'Heading', '--name', 'Heading', '--index', '2');
    expect(names((await types()).definitions)).toEqual(['Sub-Heading', 'Section', 'Heading']);
  });

  it('gives a level its type, adds a level beneath one and removes one', async () => {
    await stdout('section-type', 'level', dir, 'files', '0', 'Heading');
    expect(await levels('files')).toEqual(['Heading']);
    await stdout('section-type', 'level', dir, 'files', '0', '--add');
    await stdout('section-type', 'level', dir, 'files', '0', 'Sub-Heading', '--add');
    expect(await levels('files')).toEqual(['Heading', 'Sub-Heading', 'Heading']);
    await stdout('section-type', 'level', dir, 'files', '1', '--remove');
    await stdout('section-type', 'level', dir, 'groups', '0', 'Sub-Heading');
    expect(await levels('files')).toEqual(['Heading', 'Heading']);
    expect(await levels('containers')).toEqual(['Sub-Heading']);
  });

  it('refuses a kind or a level there is not, the last level, and no change at all', async () => {
    expect(await told(run.command!, ['section-type', 'level', dir, 'pages', '0', 'Heading'])).toBe(
      'KIND takes folders, groups, or files, not pages.\n\n' +
        '  KIND  folders, groups or files. A group is a text item with items under it.\n\n' +
        'Run scriv-tools section-type level --help to see its arguments and options.\n',
    );
    expect(await refused(level('folders', '3', 'Heading'), EXIT.notFound)).toContain(
      'There is no level 3: there are 1.',
    );
    expect(await refused(level('folders', '0', '--remove'))).toContain(
      'The last level of a kind stays.',
    );
    expect(await told(run.command!, ['section-type', 'level', dir, 'folders', '0'])).toContain(
      'Give a section type, --add or --remove.',
    );
  });
});

/** What `label set --color` wrote, and its exit code. */
const color = (label: string, given: string) => ran('label', 'set', dir, label, '--color', given);
const toldColor = (label: string, given: string) =>
  told(run.command!, ['label', 'set', dir, label, '--color', given]);

describe('label and status', () => {
  it('adds a label in the next colour, colours it, and makes it what new items start with', async () => {
    await stdout('label', 'add', dir, 'Teal', '--index', '1');
    await stdout('label', 'set', dir, 'Teal', '--color', '0,0.5,0.5');
    await stdout('label', 'set', dir, 'Teal', '--default');
    const { labels } = await lists();
    const teal = labels.labels[1]!;
    expect(teal).toEqual({ id: '6', name: 'Teal', color: [0, 0.5, 0.5] });
    expect(labels.defaultId).toBe(teal.id);
    const added = (await stdout('item', 'add', dir, '--top', '--title', 'Readme')).trim();
    expect((await lists()).uses.labels).toEqual({ [teal.id]: 1 });
    const structure: StructureItem[] = JSON.parse(await stdout('binder', 'show', dir));
    expect(structure[0]).toMatchObject({ id: added, title: 'Readme' });
  });

  it('refuses a colour that is none, and one for the entry for no label', async () => {
    const none = (await lists()).labels.labels[0]!.name;
    expect(await refused(color(none, '1,0,0'))).toContain('is for no label, and has no colour.');
    expect(await toldColor('Red', '1,0')).toContain('--color takes red, green and blue');
    expect(await toldColor('Red', '')).toContain('--color takes red, green and blue');
  });

  it('renames and moves a label, the one for none too, and removes one from its items', async () => {
    await stdout('item', 'set', dir, `id:${page}`, '--label', 'Red');
    await stdout(
      'label',
      'set',
      dir,
      'Red',
      '--name',
      'Urgent',
      '--index',
      '6',
      '--color',
      '1,0,0',
    );
    await stdout('label', 'set', dir, 'No Label', '--name', 'N/A');
    await stdout('label', 'set', dir, 'N/A', '--name', 'N/A');
    const { labels, uses } = await lists();
    expect(names(labels.labels)).toEqual([
      'N/A',
      'Orange',
      'Yellow',
      'Green',
      'Blue',
      'Purple',
      'Urgent',
    ]);
    expect(labels.labels.at(-1)).toMatchObject({ name: 'Urgent', color: [1, 0, 0] });
    expect(uses.labels).toEqual({ '0': 1 });
    await stdout('label', 'remove', dir, 'Urgent', '--yes');
    expect((await lists()).uses.labels).toEqual({});
    expect(await refused(ran('label', 'remove', dir, 'N/A'))).toContain(
      'The label list must keep its entry for none.',
    );
    expect(await toldColor('Blue', '2,0,x')).toContain(
      '--color takes red, green and blue, each from 0 to 1, such as 1,0.5,0.',
    );
    expect(await toldColor('Blue', '1,,0')).toContain('--color takes');
  });

  it('renames and moves a status, and makes it what new items start with', async () => {
    await stdout('status', 'set', dir, 'To Do', '--name', 'Next', '--index', '2', '--default');
    const { statuses } = await lists();
    const next = statuses.statuses[2]!;
    expect(next.name).toBe('Next');
    expect(statuses.defaultId).toBe(next.id);
  });

  // Scrivener 3.5.2 does the same: `11-label-gone` and `11c-status-gone` of the sitting.
  it.each([
    ['label', 'Red'],
    ['status', 'To Do'],
  ])(
    'keeps the compile filter on a removed %s, which then takes no document',
    async (kind, name) => {
      await stdout('item', 'set', dir, `id:${page}`, `--${kind}`, name);
      const choices = path.join(dir, '..', 'choices.json');
      put(choices, JSON.stringify({ filter: { keep: true, field: kind, value: '0' } }));
      await stdout('project', 'choices', dir, '--set', choices);
      await stdout('project', 'compile', dir);
      const settings = path.join(dir, 'Settings/compile.xml');
      const held = text(settings);
      await stdout(kind, 'remove', dir, name, '--yes');
      expect(text(settings)).toBe(held);
      expect(await refused(ran('project', 'compile', dir))).toContain(
        'There is nothing to compile.',
      );
    },
  );

  it('adds a status and titles the status list', async () => {
    await stdout('status', 'add', dir, 'Published');
    await stdout('status', 'title', dir, 'Stage');
    const { statuses } = await lists();
    expect(statuses.title).toBe('Stage');
    expect(statuses.statuses.at(-1)).toEqual({ id: '6', name: 'Published' });
    const before = text(scrivx());
    expect(await stdout('status', 'add', dir, 'To Do')).toBe('');
    expect(text(scrivx())).toBe(before);
  });
});

const fields = async () => (await lists()).fields;
const field = (...rest: string[]) => stdout('field', ...rest);

describe('field', () => {
  it('adds fields of a type at a place, and prints each ID', async () => {
    expect(await field('add', dir, 'Owner')).toBe('owner\n');
    await field('add', dir, 'Done', '--type', 'Checkbox', '--index', '0');
    expect((await fields()).map(({ id, type }) => [id, type])).toEqual([
      ['done', 'Checkbox'],
      ['owner', 'Text'],
    ]);
    expect(await field('add', dir, 'Owner', '--type', 'Text', '--index', '1')).toBe('owner\n');
    expect(await field('add', dir, 'Done')).toBe('done\n');
    const again = ran('field', 'add', dir, 'owner', '--type', 'List', '--index', '0');
    expect(await refused(again, EXIT.alreadyThere)).toContain(
      'The project already has the custom field "owner". Its title is "Owner". Its type is Text, not List. Its place is 1, not 0.',
    );
    expect(await told(run.command!, ['field', 'add', dir, 'When', '--type', 'Time'])).toBe(
      '--type takes Text, Checkbox, List, or Date, not Time.\n\n' +
        '  --type  The type of the field: Text, Checkbox, List or Date. If you do not give it, the type is Text.\n\n' +
        'Run scriv-tools field add --help to see its arguments and options.\n',
    );
  });

  it("changes a field's title, place and the settings of its type", async () => {
    await field('add', dir, 'Owner');
    await field('add', dir, 'Done', '--type', 'Checkbox');
    await field('set', dir, 'owner', '--title', 'Writer', '--wrap', 'yes', '--color', '1,0,0');
    await field('set', dir, 'done', '--checked', 'yes', '--index', '0');
    expect(await fields()).toEqual([
      { id: 'done', type: 'Checkbox', title: 'Done', defaultChecked: true },
      { id: 'owner', type: 'Text', title: 'Writer', wraps: true, align: 'Left', color: [1, 0, 0] },
    ]);
    await field('set', dir, 'owner', '--color', '');
    expect((await fields())[1]).not.toHaveProperty('color');
    expect(await refused(ran('field', 'set', dir, 'owner', '--checked', 'yes'))).toContain(
      'A tick by default is for a Checkbox field, and this is a Text field.',
    );
    expect(
      await refused(ran('field', 'set', dir, 'nope', '--title', 'X'), EXIT.notFound),
    ).toContain(
      'There is no custom field with the ID "nope". There are: done (Done), owner (Writer)',
    );
  });

  // Scrivener 3.5.2 does the same: `field-renamed` of the sitting.
  it('leaves the placeholders of the old title in the text, where they print nothing', async () => {
    await field('add', dir, 'Stage');
    await stdout('item', 'set', dir, `id:${page}`, '--field', 'stage', '--value', 'Final');
    const rtf = path.join(dir, 'Files/Data', page, 'content.rtf');
    const held = rtfDocument('Stage: <$custom:Stage>.');
    put(rtf, held);
    expect(await stdout('project', 'compile', dir)).toContain('Stage: Final.');
    await field('set', dir, 'stage', '--title', 'Phase');
    expect(text(rtf)).toBe(held);
    expect(await stdout('project', 'compile', dir)).toContain('Stage: .');
  });

  it('makes a field another type, clearing its values, and removes one', async () => {
    await field('add', dir, 'Owner');
    await stdout('item', 'set', dir, `id:${page}`, '--field', 'owner', '--value', 'Me');
    await field('set', dir, 'owner', '--type', 'Text', '--yes');
    expect((await lists()).uses.fields).toEqual({ owner: 1 });
    await field('set', dir, 'owner', '--type', 'Date', '--ignore-time-zone', 'yes', '--yes');
    const { fields: held, uses } = await lists();
    expect(held).toEqual([
      {
        id: 'owner',
        type: 'Date',
        title: 'Owner',
        dateType: 'Short',
        dateFormat: '',
        absolute: true,
      },
    ]);
    expect(uses.fields).toEqual({});
    await field('remove', dir, 'owner', '--yes');
    expect(await fields()).toEqual([]);
  });

  it("sets a Date field's format and custom format", async () => {
    await field('add', dir, 'Due', '--type', 'Date');
    await field('add', dir, 'Owner');
    await field('set', dir, 'due', '--date-format', 'Custom', '--custom-format', 'yyyy-MM-dd');
    expect((await fields())[0]).toEqual({
      id: 'due',
      type: 'Date',
      title: 'Due',
      dateType: 'Custom',
      dateFormat: 'yyyy-MM-dd',
    });
    await field('set', dir, 'due', '--date-format', 'Long+Time');
    expect((await fields())[0]).toMatchObject({ dateType: 'Long+Time' });
    await field('set', dir, 'due', '--date-format', 'Short');
    expect((await fields())[0]).toMatchObject({ dateType: 'Short', dateFormat: 'yyyy-MM-dd' });
    expect(await refused(ran('field', 'set', dir, 'owner', '--date-format', 'Short'))).toContain(
      'A date format is for a Date field, and this is a Text field.',
    );
    expect(await refused(ran('field', 'set', dir, 'owner', '--custom-format', 'yyyy'))).toContain(
      'A custom date format is for a Date field, and this is a Text field.',
    );
    const formats =
      'Short, Medium, Long, Full, Short+Time, Medium+Time, Long+Time, Full+Time, TimeOnly';
    expect(await told(run.command!, ['field', 'set', dir, 'due', '--date-format', 'Lunar'])).toBe(
      `--date-format takes ${formats}, or Custom, not Lunar.\n\n` +
        `  --date-format  How a Date field shows its dates: ${formats} or Custom. Custom uses --custom-format.\n\n` +
        'Run scriv-tools field set --help to see its arguments and options.\n',
    );
  });

  it("adds, renames, moves and removes a list field's choices, and names its none", async () => {
    await field('add', dir, 'Kind', '--type', 'List');
    await field('set', dir, 'kind', '--none', 'Unsorted');
    await field('choice', dir, 'kind', 'Book', '--add');
    await field('choice', dir, 'kind', 'Article', '--add', '--index', '0');
    await stdout('item', 'set', dir, `id:${page}`, '--field', 'kind', '--value', '0');
    await field('choice', dir, 'kind', 'Book', '--name', 'Volume');
    await field('choice', dir, 'kind', 'Volume', '--name', 'Volume');
    const { fields: held, uses } = await lists();
    expect(held[0]!.listOptions).toEqual({
      none: 'Unsorted',
      options: [
        { id: '1', name: 'Article' },
        { id: '0', name: 'Volume' },
      ],
    });
    expect(uses.options).toEqual({ kind: { '0': 1 } });
    await field('choice', dir, 'kind', 'Volume', '--remove', '--yes');
    expect((await lists()).uses.options).toEqual({});
    expect(await field('choice', dir, 'kind', 'Article', '--add', '--index', '0')).toBe('');
    const moved = ran('field', 'choice', dir, 'kind', 'Article', '--add', '--index', '1');
    expect(await refused(moved, EXIT.alreadyThere)).toContain(
      'The project already has the choice "Article". Its place is 0, not 1.',
    );
    await field('add', dir, 'Owner');
    expect(await refused(ran('field', 'choice', dir, 'owner', 'One', '--add'))).toContain(
      '"Owner" is not a List field.',
    );
  });
});

const styles = async (project = dir) => (await lists(project)).styles;
const style = (...rest: string[]) => stdout('style', ...rest);

describe('style', () => {
  it('adds a style of a type, and gives it a shortcut and a highlight box', async () => {
    await style('add', dir, 'Aside', '--type', 'Para');
    const [first] = await styles();
    await style('set', dir, first!.name, '--shortcut', '7');
    await style('set', dir, 'Aside', '--shortcut', '7', '--box', '1,0,0');
    const held = await styles();
    expect(held.at(-1)).toMatchObject({
      name: 'Aside',
      type: 'Para',
      shortcut: '7',
      box: [1, 0, 0],
    });
    expect(held[0]).not.toHaveProperty('shortcut');
    await style('set', dir, 'Aside', '--shortcut', '', '--box', '');
    await style('set', dir, 'Aside');
    const plain = (await styles()).at(-1)!;
    expect(plain).not.toHaveProperty('shortcut');
    expect(plain).not.toHaveProperty('box');
  });

  it('renames a style, and leaves one renamed to the name it has as it is', async () => {
    const [first] = await styles();
    await style('set', dir, first!.name, '--name', 'Title');
    await style('set', dir, 'Title', '--name', 'Title');
    const [renamed, second] = await styles();
    expect(renamed).toEqual({ ...first, name: 'Title' });
    expect(await refused(ran('style', 'set', dir, 'Title', '--name', second!.name))).toContain(
      `There is already a style called "${second!.name}".`,
    );
  });

  it('gives a paragraph style its next style, itself or another, and none', async () => {
    await style('add', dir, 'Figure', '--type', 'Para');
    await style('add', dir, 'Legend', '--type', 'Para+Char');
    await style('add', dir, 'Stress', '--type', 'Char');
    await style('set', dir, 'Figure', '--next', 'Legend');
    await style('set', dir, 'Legend', '--next', 'Legend');
    const [figure, legend] = (await styles()).slice(-3);
    expect(figure!.next).toBe(legend!.id);
    expect(legend!.next).toBe(legend!.id);
    await style('set', dir, 'Figure', '--next', '');
    expect((await styles()).at(-3)).not.toHaveProperty('next');
    expect(await refused(ran('style', 'set', dir, 'Stress', '--next', 'Legend'))).toContain(
      '"Stress" is a character style, and has no next style.',
    );
    expect(await refused(ran('style', 'set', dir, 'Figure', '--next', 'Stress'))).toContain(
      '"Stress" is a character style, and no paragraph takes it.',
    );
    expect(
      await refused(ran('style', 'set', dir, 'Figure', '--next', 'Nope'), EXIT.notFound),
    ).toContain('There is no style called "Nope".');
  });

  it('deletes a style, its own next style or not, but not the next style of another', async () => {
    await style('add', dir, 'Figure', '--type', 'Para');
    await style('add', dir, 'Legend', '--type', 'Para');
    await style('set', dir, 'Figure', '--next', 'Legend');
    await style('set', dir, 'Legend', '--next', 'Legend');
    expect(await refused(ran('style', 'remove', dir, 'Legend'))).toContain(
      '"Legend" is the next style of "Figure": change that first.',
    );
    const before = names(await styles());
    await style('remove', dir, 'Figure', '--yes');
    await style('remove', dir, 'Legend', '--yes');
    expect(names(await styles())).toEqual(before.slice(0, -2));
    expect(await refused(ran('style', 'remove', dir, 'Legend'), EXIT.notFound)).toContain(
      'There is no style called "Legend".',
    );
  });

  it('takes a deleted style out of each text and notes that lists it but does not use it', async () => {
    await style('add', dir, 'Figure', '--type', 'Para');
    const figure = (await styles()).at(-1)!.id;
    const used = (await stdout('item', 'add', dir, `id:${page}`, '--title', 'Used')).trim();
    const file = (item: string, name: string) => path.join(dir, 'Files', 'Data', item, name);
    const write = (item: string, part: string, body: string) => {
      put(file(item, `${part}.rtf`), rtfDocument(body));
      put(file(item, `${part}.styles`), figure);
    };
    write(page, 'content', 'Plain words');
    write(page, 'notes', 'Plain notes');
    write(used, 'content', '<$Scr_Ps::0>Figure words<!$Scr_Ps::0>');
    const written = await style('remove', dir, 'Figure', '--yes');
    expect(written).toContain(file(page, 'content.styles'));
    expect(written).toContain(file(page, 'notes.styles'));
    expect(fs.existsSync(file(page, 'content.styles'))).toBe(false);
    expect(fs.existsSync(file(page, 'notes.styles'))).toBe(false);
    expect(text(file(page, 'content.rtf'))).toContain('Plain words');
    expect(text(file(used, 'content.styles'))).toBe(figure);
    expect(written).not.toContain(file(used, 'content'));
  });

  it("takes a style ID the stylesheet lacks out of a Scrivener page's list, and keeps its words", async () => {
    const project = path.join(DISK_FOLDER, 'Kept.scriv');
    CHECK_EDITOR.writeTo(project);
    const item = path.join(project, 'Files', 'Data', '852C27CE-824E-448F-9C37-22138FA5E11B');
    const list = path.join(item, 'content.styles');
    const rtf = text(path.join(item, 'content.rtf'));
    const listed = text(list);
    const lost = 'E527A440-B680-4D60-84A6-7A22F55F83CD';
    put(list, `${listed},${lost}`);
    const before = await styles(project);
    expect(await style('remove', project, `id:${lost}`)).toContain(list);
    expect(text(list)).toBe(listed);
    expect(text(path.join(item, 'content.rtf'))).toBe(rtf);
    expect(await styles(project)).toEqual(before);
  });

  it('keeps a style ID the stylesheet lacks where the text uses it, and numbers the rest', async () => {
    const used = (await stdout('item', 'add', dir, `id:${page}`, '--title', 'Used')).trim();
    const file = (item: string, name: string) => path.join(dir, 'Files', 'Data', item, name);
    const write = (item: string, body: string, ids: string) => {
      put(file(item, 'content.rtf'), rtfDocument(body));
      put(file(item, 'content.styles'), ids);
    };
    const [heading] = await styles();
    write(page, '<$Scr_Ps::1>Heading words<!$Scr_Ps::1>', `LOST,${heading!.id}`);
    write(used, '<$Scr_Ps::0>Lost words<!$Scr_Ps::0>', 'LOST');
    const written = await style('remove', dir, 'id:LOST');
    expect(text(file(page, 'content.styles'))).toBe(heading!.id);
    expect(text(file(page, 'content.rtf'))).toContain('<$Scr_Ps::0>Heading words');
    expect(text(file(used, 'content.styles'))).toBe('LOST');
    expect(written).not.toContain(file(used, 'content'));
    expect(await refused(ran('style', 'remove', dir, 'id:LOST'))).toContain(
      'The stylesheet has no style with the ID "LOST". No text or notes list it as a style that they do not use.',
    );
  });

  it('deletes a style by its ID, and by a name that starts as an ID does', async () => {
    await style('add', dir, 'Figure', '--type', 'Para');
    await style('add', dir, 'id:Aside', '--type', 'Para');
    const before = await styles();
    await style('remove', dir, `id:${before.at(-2)!.id}`, '--yes');
    await style('remove', dir, 'id:Aside', '--yes');
    expect(await styles()).toEqual(before.slice(0, -2));
  });

  it('refuses a type or shortcut that is none, and a style it has or has not', async () => {
    expect(await refused(ran('style', 'add', dir, 'Aside'))).toContain(
      '"Aside" needs a type: Para, Char, Para+Char.',
    );
    const before = await styles();
    const heading = before.find(({ name }) => name === 'Heading 1')!;
    expect(await style('add', dir, 'Heading 1')).toBe('');
    expect(await style('add', dir, 'Heading 1', '--type', heading.type)).toBe('');
    expect(await styles()).toEqual(before);
    const other = heading.type === 'Char' ? 'Para' : 'Char';
    expect(
      await refused(ran('style', 'add', dir, 'Heading 1', '--type', other), EXIT.alreadyThere),
    ).toContain(
      `The project already has the style "Heading 1". Its type is ${heading.type}, not ${other}.`,
    );
    expect(await told(run.command!, ['style', 'set', dir, 'Heading 1', '--shortcut', '12'])).toBe(
      '--shortcut is wrong: it takes one digit, or "" for none.\n\n' +
        '  --shortcut  The digit of the keyboard shortcut. If a different style has this shortcut, that style loses it. "" removes the shortcut.\n\n' +
        'Run scriv-tools style set --help to see its arguments and options.\n',
    );
    expect(
      await refused(ran('style', 'set', dir, 'Nope', '--shortcut', '1'), EXIT.notFound),
    ).toContain('There is no style called "Nope".');
  });

  it('makes a style the project names a heading that, given no type', async () => {
    const project = onDisk(
      fixtureFiles(
        { items: [{ id: 'A', title: 'A', text: 'Hello' }] },
        path.join(DISK_FOLDER, 'Own.scriv'),
      ),
    );
    expect(names(await styles(project))).not.toContain('Heading 2');
    await style('add', project, 'Heading 2');
    expect((await styles(project)).at(-1)).toMatchObject({ name: 'Heading 2', type: 'Para+Char' });
  });

  it("makes a language's code block style one for code in it, of its code block style's type, given no type", async () => {
    await style('remove', dir, 'Code Block', '--yes');
    await style('add', dir, 'Code Block ts');
    const alone = (await styles()).find(({ name }) => name === 'Code Block ts')!;
    expect(alone).toMatchObject({ type: CODE_BLOCK_TYPE, next: alone.id });
    expect(alone).not.toHaveProperty('shortcut');
    await style('add', dir, 'Code Block', '--type', 'Para');
    await style('add', dir, 'Code Block py');
    const python = (await styles()).find(({ name }) => name === 'Code Block py')!;
    expect(python).toMatchObject({ type: 'Para', next: python.id });
    expect(python).not.toHaveProperty('shortcut');
  });
});

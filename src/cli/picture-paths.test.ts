/** The path of a new picture, as a person writes it in a file that a command takes into a project. */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { EXIT } from '@magicians/command-line/exit-codes';
import type { Tool } from '@magicians/command-line/tool';
import { streams } from '../../test/cli-streams.ts';
import { committed, edit, FILED, scrivTools } from '../../test/committed-files.ts';
import { scratchFolder } from '../../test/disk-repos.ts';
import { fixtureOnDisk } from '../../test/fixture.ts';
import { jpegFile, ON_ITS_SIDE } from '../../test/jpeg-file.ts';
import { OTHER_DRIVE } from '../../test/other-drive.ts';
import { pngFile } from '../../test/png-file.ts';

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there. So is each call in
// OTHER_DRIVE, by a second disk.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(
    (await import('../../test/other-drive.ts')).driveFs(await real()),
  ),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(
    (await import('../../test/other-drive.ts')).drivePromises(await real()),
  ),
);

const place = vi.hoisted(() => ({ home: '' }));
vi.mock(import('node:os'), async (real) => ({ ...(await real()), homedir: () => place.home }));

const run = vi.hoisted(() => ({ command: undefined as Tool | undefined }));

beforeAll(async () => {
  run.command = (await import('./main.ts')).tool;
  // The command line loads each group of commands as it first runs one, which no test is to wait for.
  await Promise.all([import('./binder.ts'), import('./whole.ts')]);
});

/** A picture file, and how its bytes start in the text of an item. */
const PNG = pngFile(4, 6);
const PNG_START = '89504e47';
const JPEG = jpegFile(4, 6);

/** Puts a picture file on the disk, with the folders on its way. */
function putPicture(file: string, bytes = PNG): string {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, bytes);
  return file;
}

/** A project with an exported item, and what imports a picture into it by each form. */
async function exported() {
  const dir = fixtureOnDisk({ items: [{ id: 'A', title: 'A', text: 'one' }] });
  const out = path.join(scratchFolder('pictures'), 'a');
  await streams(run.command!, ['item', 'export', dir, 'id:A', '-o', out]);
  const imported = (extension: string, ...options: string[]) =>
    streams(run.command!, ['item', 'import', dir, 'id:A', `${out}.${extension}`, ...options]);
  const written = () =>
    fs.readFileSync(path.join(dir, 'Files', 'Data', 'A', 'content.rtf'), 'utf8');
  return {
    dir,
    written,
    markdown: async (address: string, ...options: string[]) => {
      const text = fs.readFileSync(`${out}.md`, 'utf8');
      fs.writeFileSync(`${out}.md`, text.replace('one', `one\n\n![x](<${address}>)`));
      return await imported('md', ...options);
    },
    structured: async (note: 'picture' | 'image', at: string) => {
      const items = JSON.parse(fs.readFileSync(`${out}.json`, 'utf8'));
      items[0].paragraphs.push({ text: [{ text: at, note }] });
      fs.writeFileSync(`${out}.json`, JSON.stringify(items));
      return await imported('json');
    },
  };
}

type Exported = Awaited<ReturnType<typeof exported>>;

/** Each form of a path that both kinds of picture take, with the file that it names. */
const PATHS: [string, (project: Exported) => string][] = [
  ['a full path', () => putPicture(path.join(scratchFolder('full'), 'shot.png'))],
  ['a path on another drive', () => putPicture(path.join(OTHER_DRIVE, 'pictures', 'shot.png'))],
  ['a space', () => putPicture(path.join(scratchFolder('space'), 'my shot.png'))],
  ['an accent', () => putPicture(path.join(scratchFolder('accent'), 'café.png'))],
  ['a tilde in a name', () => putPicture(path.join(scratchFolder('tilde'), '~shot.png'))],
  ['capitals in the extension', () => putPicture(path.join(scratchFolder('capitals'), 'A.PNG'))],
  [
    'a path from the folder that the project is in',
    ({ dir }) => {
      putPicture(path.join(path.dirname(dir), 'beside', 'shot.png'));
      return 'beside/shot.png';
    },
  ],
  [
    'a link',
    () => {
      const folder = scratchFolder('link');
      const link = path.join(folder, 'link.png');
      fs.symlinkSync(putPicture(path.join(folder, 'shot.png')), link);
      return link;
    },
  ],
];

describe('item import of a new picture', () => {
  it.each(PATHS)('embeds one from Markdown by %s, and names its file', async (_name, pathIn) => {
    const project = await exported();
    const at = pathIn(project);
    const { stderr, exit } = await project.markdown(at);
    const full = path.resolve(path.dirname(project.dir), at);
    expect(stderr).toContain(`The command read files from outside the project: ${full}.`);
    expect(exit).toBe(EXIT.done);
    expect(project.written()).toContain(PNG_START);
  });

  it.each(PATHS)('embeds one from the typed form by %s', async (_name, pathIn) => {
    const project = await exported();
    const done = await project.structured('picture', pathIn(project));
    expect(done.exit).toBe(EXIT.done);
    expect(project.written()).toContain(PNG_START);
  });

  it.each(PATHS)('links one at its own size by %s', async (_name, pathIn) => {
    const project = await exported();
    const done = await project.structured('image', pathIn(project));
    expect(done.exit).toBe(EXIT.done);
    expect(project.written()).toContain('w:4;h:6]');
  });

  it('embeds one from the home folder', async () => {
    place.home = scratchFolder('home');
    putPicture(path.join(place.home, 'shot.png'));
    const project = await exported();
    expect((await project.markdown('~/shot.png')).exit).toBe(EXIT.done);
    expect(project.written()).toContain(PNG_START);
  });

  it('links none from the home folder, since the compile finds no such link', async () => {
    place.home = scratchFolder('home-link');
    putPicture(path.join(place.home, 'shot.png'));
    const { stderr, exit } = await (await exported()).structured('image', '~/shot.png');
    expect(stderr).toContain('There is no file at ~/shot.png.');
    expect(exit).toBe(EXIT.failed);
  });

  it('names the folder where it looked for a relative path', async () => {
    const project = await exported();
    const { stderr, exit } = await project.markdown('none/shot.png');
    expect(stderr).toContain(`There is no file at none/shot.png in ${path.dirname(project.dir)}.`);
    expect(exit).toBe(EXIT.failed);
  });

  it.each(['café', 'Żaba', '9.41.00\u202fAM', 'party 🎉', '{open', 'close}'])(
    'keeps the name %s, and compiles it',
    async (name) => {
      const project = await exported();
      const picture = putPicture(path.join(scratchFolder('names'), `${name}.png`));
      expect((await project.markdown(encodeURI(picture))).exit).toBe(EXIT.done);
      const out = scratchFolder('compiled');
      const command = ['project', 'compile', project.dir, '-o', path.join(out, 'out.md')];
      expect((await streams(run.command!, command)).exit).toBe(EXIT.done);
      expect(fs.readdirSync(out).toSorted()).toEqual([`${name}.png`, 'out.md'].toSorted());
      expect(new Uint8Array(fs.readFileSync(path.join(out, `${name}.png`)))).toEqual(PNG);
      expect(fs.readFileSync(path.join(out, 'out.md'), 'utf8')).toContain('one');
    },
  );

  it('stops on one outside the project with --refuse-outside-files, and changes nothing', async () => {
    const project = await exported();
    const before = project.written();
    const picture = putPicture(path.join(scratchFolder('refused'), 'shot.png'));
    const { stderr, exit } = await project.markdown(picture, '--refuse-outside-files');
    expect(stderr).toContain(`Unsupported: the file ${picture}, from outside the project`);
    expect(exit).toBe(EXIT.failed);
    expect(project.written()).toBe(before);
  });

  it('reads a backslash of a Windows path, but not one before a punctuation mark', async () => {
    const letters = await (await exported()).markdown(String.raw`C:\pics\shot.png`);
    expect(letters.stderr).toContain(String.raw`There is no file at C:\pics\shot.png.`);
    const marks = await (await exported()).markdown(String.raw`C:\pics\_shot.png`);
    expect(marks.stderr).toContain(String.raw`There is no file at C:\pics_shot.png.`);
  });

  it.each(['/none/shot.png', '~/none.png'])(
    'names %s as it is written where no file is there',
    async (address) => {
      place.home = scratchFolder('home-none');
      const project = await exported();
      const { stderr, exit } = await project.markdown(address);
      expect(stderr).toContain(`There is no file at ${address}.`);
      expect(exit).toBe(EXIT.failed);
      expect(project.written()).not.toContain(PNG_START);
    },
  );
});

/** Each kind of picture file that an import embeds: its extension, its bytes, and how RTF has it. */
const KINDS: [string, Uint8Array, string][] = [
  ['.png', PNG, `\\pngblip ${Buffer.from(PNG).toString('hex')}`],
  ['.jpg', JPEG, `\\jpegblip ${Buffer.from(JPEG).toString('hex')}`],
  ['.jpeg', JPEG, `\\jpegblip ${Buffer.from(JPEG).toString('hex')}`],
  ['.JPG', JPEG, `\\jpegblip ${Buffer.from(JPEG).toString('hex')}`],
];

describe.each(KINDS)('a new picture with the extension %s', (extension, bytes, embedded) => {
  const picture = () => putPicture(path.join(scratchFolder('kinds'), `shot${extension}`), bytes);

  it('is embedded from Markdown, and compiles to the same file', async () => {
    const project = await exported();
    expect((await project.markdown(picture())).exit).toBe(EXIT.done);
    expect(project.written()).toContain(embedded);
    const out = scratchFolder('kinds-compiled');
    const command = ['project', 'compile', project.dir, '-o', path.join(out, 'out.md')];
    expect((await streams(run.command!, command)).exit).toBe(EXIT.done);
    const file = fs.readdirSync(out).find((name) => name !== 'out.md')!;
    expect(file).toBe(bytes === PNG ? 'shot.png' : 'shot.jpg');
    expect(new Uint8Array(fs.readFileSync(path.join(out, file)))).toEqual(bytes);
  });

  it('is embedded from the typed form', async () => {
    const project = await exported();
    expect((await project.structured('picture', picture())).exit).toBe(EXIT.done);
    expect(project.written()).toContain(embedded);
  });

  it('is linked at its own size', async () => {
    const project = await exported();
    expect((await project.structured('image', picture())).exit).toBe(EXIT.done);
    expect(project.written()).toContain('w:4;h:6]');
  });

  it('is embedded by an ingest', async () => {
    const { exit, texts } = await ingested(picture());
    expect(exit).toBe(EXIT.done);
    expect(texts).toContain(embedded);
  });
});

it.each(['.gif', '.tiff', '.bmp', '.pdf'])(
  'a new picture with the extension %s is not embedded',
  async (extension) => {
    const project = await exported();
    const before = project.written();
    const file = putPicture(path.join(scratchFolder('others'), `shot${extension}`));
    const { stderr, exit } = await project.structured('picture', file);
    expect(stderr).toContain(`${file} is not a picture this can embed.`);
    expect(exit).toBe(EXIT.failed);
    expect(project.written()).toBe(before);
  },
);

/** Puts a photo on the disk that its file turns on its side, so a person sees it 4 by 6. */
const photo = () =>
  putPicture(path.join(scratchFolder('photo'), 'photo.jpg'), jpegFile(6, 4, ON_ITS_SIDE));

describe('a new photo that its file turns on its side', () => {
  it('is embedded at the size that a person sees', async () => {
    const project = await exported();
    expect((await project.markdown(photo())).exit).toBe(EXIT.done);
    expect(project.written()).toContain(String.raw`\picw4\pich6\picwgoal80\pichgoal120`);
  });

  it('is linked at the size that a person sees, which the compile takes as its own', async () => {
    const project = await exported();
    expect((await project.structured('image', photo())).exit).toBe(EXIT.done);
    expect(project.written()).toContain('w:4;h:6]');
    const out = path.join(scratchFolder('photo-compiled'), 'out.md');
    const command = ['project', 'compile', project.dir, '-o', out];
    expect((await streams(run.command!, command)).exit).toBe(EXIT.done);
    const compiled = fs.readFileSync(out, 'utf8');
    expect(compiled).toContain('photo.jpg');
    expect(compiled).not.toContain('width=');
  });
});

/** Ingests a file that names a picture at an address, as a new item. */
async function ingested(address: string, ...options: string[]) {
  const dir = fixtureOnDisk({ items: [{ id: 'A', title: 'A', text: 'one' }] });
  putPicture(path.join(path.dirname(dir), 'shot.png'));
  const file = path.join(scratchFolder('ingest'), 'page.md');
  fs.writeFileSync(file, `words\n\n![x](<${address}>)\n`);
  const command = ['item', 'ingest', dir, 'id:A', file, ...options];
  const { stderr, exit } = await streams(run.command!, command);
  const data = path.join(dir, 'Files', 'Data');
  const texts = fs
    .readdirSync(data, { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith('content.rtf'))
    .map((name) => fs.readFileSync(path.join(data, name), 'utf8'))
    .join('\n');
  return { stderr, exit, texts, embeds: texts.includes(PNG_START) };
}

describe('item ingest of a file with a new picture', () => {
  it('embeds one by its full path, and names its file', async () => {
    const picture = putPicture(path.join(scratchFolder('ingest-full'), 'my shot.png'));
    const { stderr, exit, embeds } = await ingested(picture);
    expect(stderr).toContain(`The command read files from outside the project: ${picture}.`);
    expect(exit).toBe(EXIT.done);
    expect(embeds).toBe(true);
  });

  it('stops on it with --refuse-outside-files', async () => {
    const picture = putPicture(path.join(scratchFolder('ingest-refused'), 'shot.png'));
    const { stderr, exit, embeds } = await ingested(picture, '--refuse-outside-files');
    expect(stderr).toContain(`Unsupported: the file ${picture}, from outside the project`);
    expect(exit).toBe(EXIT.failed);
    expect(embeds).toBe(false);
  });

  it('takes no picture of the same name from the folder that the project is in', async () => {
    const { stderr, exit, embeds } = await ingested('shot.png');
    expect(stderr).toContain('There is no file at shot.png.');
    expect(exit).toBe(EXIT.failed);
    expect(embeds).toBe(false);
  });
});

/** Uncompiles a file that names a picture outside the project. */
async function uncompiled(...options: string[]) {
  const picture = putPicture(path.join(scratchFolder('uncompile'), 'shot.png'));
  const { dir, output } = await committed(FILED, { filed: true });
  edit(path.join(output, 'a.md'), 'First words', `First words\n\n![x](${picture})`);
  const command = ['project', 'uncompile', dir, '-o', output, '--dry-run', ...options];
  return { picture, ...(await scrivTools(...command)) };
}

describe('project uncompile of a file with a new picture', () => {
  it('says why the picture cannot come back, and names the file that it read', async () => {
    const { picture, stdout, stderr } = await uncompiled();
    expect(stdout).toContain(
      `The compile writes a picture by the name of its file, not by its path, so the picture "${picture}" cannot come back from a compiled file.`,
    );
    expect(stderr).toContain(`The command read files from outside the project: ${picture}.`);
  });

  it('stops on it with --refuse-outside-files', async () => {
    const { picture, stderr, exit } = await uncompiled('--refuse-outside-files');
    expect(stderr).toContain(`Unsupported: the file ${picture}, from outside the project`);
    expect(exit).toBe(EXIT.failed);
  });
});

import { gifFile } from '../../test/gif-file.ts';
import { roundTrip } from '../../test/round-trip.ts';
import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import type { ItemSpec } from '../../test/binder-items.ts';
import { fixtureFiles, fixtureProject } from '../../test/fixture.ts';
import { MEMORY_FOLDER } from '../../test/fixture-folder.ts';
import type { FixtureOptions } from '../../test/fixture.ts';
import { compileModel, compileWithImages, imagesRead, readText } from './compile.ts';
import type { CompileOptions } from './compile.ts';
import { compileFiles } from './compile-files.ts';
import type { CompileWarning } from './compile-contents.ts';
import { readModel } from '../project/model.ts';
import { openInMemory } from '../project/project.ts';
import { textBytes } from '../project/files.ts';
import {
  compile,
  compileProject,
  linkTo,
  multiMarkdown,
  named,
} from '../../test/compile-project.ts';
import { footnote } from '../../test/rtf-builder.ts';
import { settingLabel } from './register/setting-stop.ts';

/** The made-up folder in memory that the linked images and the files beyond the project are in. */
const ELSEWHERE = path.join(MEMORY_FOLDER, 'elsewhere');

/** Compiles one document that links to an empty image `name` beside the project, in memory. */
async function linkedTo(name: string, text: (image: string) => string): Promise<string> {
  const image = path.join(ELSEWHERE, name);
  const { dir, files } = fixtureFiles({ items: [{ id: 'A', title: 'A', text: text(image) }] });
  await files.writeAll([[image, new Uint8Array()]]);
  return await compileProject(await openInMemory(dir, files), { author: 'Ada' });
}

/** The file that the compile looks for, for a path from the folder that the project is in. */
const lookedFor = (image: string) => ({
  path: image,
  ...(/\.(png|jpg)$/.test(image) && !image.startsWith('~')
    ? { file: path.join(MEMORY_FOLDER, image) }
    : {}),
});

/** The warning of an image that the compile did not find, in the item whose ID is its title. */
const missing = (image: string, item: string): CompileWarning => ({
  missingImage: lookedFor(image),
  message: `The compile found no image "${image}", named in "${item}". Add the image, or correct its name or path.`,
  item,
});

/** The warnings of a compile of a project in memory, each in order. */
async function warningsOf(options: FixtureOptions, group?: CompileOptions['group']) {
  const warnings: CompileWarning[] = [];
  const onWarning = (warning: CompileWarning) => void warnings.push(warning);
  const text = await compileModel(await readModel(await fixtureProject(options)), {
    onWarning,
    ...(group ? { group } : {}),
  });
  return { text, warnings };
}

/** The markup of an image linked to the file at `file`. */
const linkedImage = (file: string) => `\\{$SCRImageLink[w:1;h:1]=${file}\\}`;

describe('the address of an image', () => {
  const NAME = 'Screen 1 (a).png';
  const ADDRESS = 'Screen%201%20%28a%29.png';

  it('has no space, in its place and in its definition', async () => {
    const { text, images } = await withPictures(
      `one ${namedPicture('Screen 1 (a)', '50', 'pngblip')} two`,
      [],
    );
    expect(text).toContain(`![${NAME}](${ADDRESS})`);
    expect(images.map(({ file }) => file)).toEqual([NAME]);
    expect(await linkedTo(NAME, linkedImage)).toContain(`[Screen 1 (a)]: ${ADDRESS}`);
  });
});

describe('the warning of a missing image', () => {
  it('names each item that links to it, once for each, and the path', async () => {
    const { text, warnings } = await warningsOf({
      items: [
        { id: 'A', title: 'A', text: `${linkedImage('a.png')} ${linkedImage('a.png')}` },
        { id: 'B', title: 'B', text: `${linkedImage('a.png')} ${linkedImage('b.png')}` },
        { id: 'C', title: 'C', text: 'none' },
      ],
    });
    expect(text.match(/MISSING_IMAGE:a\.png/g)).toHaveLength(3);
    expect(warnings).toEqual([missing('a.png', 'A'), missing('a.png', 'B'), missing('b.png', 'B')]);
  });

  it('names the document that holds the link, once, when others include it', async () => {
    const { warnings } = await warningsOf({
      items: [
        { id: 'A', title: 'A', text: linkTo('X', '<$include>') },
        { id: 'B', title: 'B', text: '<$include:X>' },
      ],
      topLevel: [{ id: 'X', title: 'X', text: linkedImage('x.png') }],
    });
    expect(warnings).toEqual([missing('x.png', 'X')]);
  });

  it('comes from a footnote, and not from one that the compile removes', async () => {
    const text = `one${footnote(linkedImage('note.png'))}`;
    const compiledWith = (removeFootnotes: boolean) =>
      warningsOf({
        items: [{ id: 'A', title: 'A', text }],
        compile: ({ projectSettings }) => {
          projectSettings.options.removeFootnotes = removeFootnotes;
        },
      });
    const kept = await compiledWith(false);
    expect(kept.text).toContain(': MISSING_IMAGE:note.png');
    expect(kept.warnings).toEqual([missing('note.png', 'A')]);
    expect((await compiledWith(true)).warnings).toEqual([]);
  });

  it('names no item for an image that the metadata names', async () => {
    const { text, warnings } = await warningsOf({
      items: [{ id: 'A', title: 'A', text: 'one' }],
      compile: ({ projectSettings }) => {
        projectSettings.metadata!.mmd[1]!.value = '<$img:cover.png>';
      },
    });
    expect(text).toContain('<$img:cover.png>');
    expect(warnings).toEqual([
      {
        message:
          'The compile found no image "cover.png". Add the image, or correct its name or path.',
        missingImage: lookedFor('cover.png'),
      },
    ]);
  });

  it('leaves out the items outside the compile group', async () => {
    const both = `${linkedImage('a.png')} <$img:b.png>`;
    const { warnings } = await warningsOf(
      {
        items: [
          { id: 'A', title: 'A', text: both },
          { id: 'B', title: 'B', text: both },
        ],
      },
      { kind: 'selection', ids: ['B'] },
    );
    expect(warnings).toEqual([missing('a.png', 'B'), missing('b.png', 'B')]);
  });

  it('takes a folder with the name of an image for no image', async () => {
    const { text, images, warnings } = await withFilesBeside('<$img:art.png>', {
      'art.png/a.txt': 'x',
    });
    expect(text).toContain('<$img:art.png>');
    expect(images).toEqual([]);
    expect(warnings).toEqual([missing('art.png', 'A')]);
  });

  it('lists a placeholder that names no image with the others left as written', async () => {
    const { left, warnings } = await withFilesBeside('<$img> <$img:;w=1>', {});
    expect(left).toEqual(['<$img>', '<$img:;w=1>']);
    expect(warnings).toEqual([]);
  });
});

describe('the image source of a model', () => {
  it('gives each image that a path names, from its own folders, and none that the binder holds', async () => {
    const { dir, files } = fixtureFiles({
      items: [
        {
          id: 'A',
          title: 'A',
          text: `${linkedImage('art/a.png')} <$img:~/b.png> <$img:Pic> ${linkedImage('gone.png')}`,
        },
      ],
      topLevel: [picture('P', 'Pic', 'png')],
    });
    const real = path.join(ELSEWHERE, 'real');
    const home = path.join(ELSEWHERE, 'home');
    const beside = [path.join(real, 'art/a.png'), path.join(home, 'b.png')];
    const beyond = fixtureFiles({ items: [] }).files;
    await beyond.writeAll(beside.map((file) => [file, textBytes(path.basename(file))]));
    const model = {
      ...(await readModel(await openInMemory(dir, files))),
      imageSource: { folder: real, home, reads: beyond.promises },
    };
    const warnings: CompileWarning[] = [];
    const { text, images } = await compileWithImages(model, {
      onWarning: (warning) => warnings.push(warning),
    });
    expect(text).toContain('![][a] ![b.png](b.png) ![Pic.png](Pic.png) MISSING_IMAGE:gone.png');
    expect(images.map(fileText)).toEqual([
      ['a.png', 'a.png'],
      ['b.png', 'b.png'],
      ['Pic.png', 'P'],
    ]);
    const gone = path.join(real, 'gone.png');
    expect(warnings.map(({ missingImage }) => missingImage)).toEqual([
      { path: 'gone.png', file: gone },
      undefined,
    ]);
    expect(warnings[1]!.message).toBe(
      `The compile took files from outside the project: ${beside.join(', ')}.`,
    );
    expect(await imagesRead(model)).toEqual([beside[0], gone, beside[1]]);
  });
});

/** An embedded picture with a file name. */
const namedPicture = (name: string, bytes: string, kind = 'jpegblip') =>
  `{\\*\\shppict{\\pict {\\*\\nisusfilename ${name}}\\picw1\\pich1\\${kind} ${bytes}}}`;

/** An embedded picture with no file name. */
const unnamed = (bytes: string, kind = 'jpegblip') =>
  `{\\*\\shppict{\\pict\\picw1\\pich1\\${kind} ${bytes}}}`;

/** An image linked to `chart.gif`, which its link shows at a size. */
const chartLinked = (size: string) => String.raw`\{$SCRImageLink[${size}]=chart.gif\}`;

/** A PDF file of one page, whose object has `box`. */
const PDF_PAGE = (box: string) => `1 0 obj << /Type /Page ${box} >> endobj`;

/** An embedded PDF, as Scrivener writes one. */
const embeddedPdf = (box: string) =>
  `{\\*\\scrivenerpdf {{\\*\\pdffilename plan} ${Buffer.from(PDF_PAGE(box)).toString('hex')}}}`;

describe('linked images', () => {
  it('writes an image whose file is missing as Scrivener does', async () => {
    const output = await compile({
      items: [{ id: 'A', title: 'A', text: '\\{$SCRImageLink[w:1;h:1]=no/such/image.png\\}' }],
    });
    expect(output).toContain('MISSING_IMAGE:no/such/image.png');
  });

  it('numbers a list whose level writes a number, though its format says bullet', async () => {
    const level = String.raw`{\listlevel\levelnfc23\levelnfcn23\levelstartat1{\*\levelmarker PRE\{x\}}{\leveltext\'04PRE\'00;}{\levelnumbers\'04;}\fi-360\li720\lin720 }`;
    const tables = String.raw`{\*\listtable{\list\listhybrid${level}\listid7}}{\*\listoverridetable{\listoverride\listid7\listoverridecount0\ls7}}`;
    const items = String.raw`\ls7\ilvl0 {\listtext PRE1 }a\par {\listtext PRE2 }b\par\pard after`;
    const out = await compile({ items: [{ id: 'A', title: 'A', text: `${tables}${items}` }] });
    expect(out).toContain('1. a\n2. b');
  });

  it('defines a linked image with no size in its link', async () => {
    const out = await linkedTo(
      'scriv-tools-unsized.png',
      (image) => `\\{$SCRImageLink[]=${image}\\}`,
    );
    expect(out).toContain('[scriv-tools-unsized]: scriv-tools-unsized.png');
  });

  it('refers to a linked image, and defines it after the text with its size', async () => {
    const out = await linkedTo(
      'scriv-tools-linked.png',
      (image) => `one \\{$SCRImageLink[w:10;h:20]=${image}\\}`,
    );
    expect(out).toContain('one ![][scriv-tools-linked]');
    expect(out).toContain('[scriv-tools-linked]: scriv-tools-linked.png {width=10 height=20}');
  });

  it.each([
    ['Pandoc', undefined, '{width=2 height=3}'],
    ['MultiMarkdown', multiMarkdown(() => {}), 'width=2px height=3px'],
  ])('defines an embedded picture at another size as %s takes it', async (_, format, size) => {
    const shown = String.raw`{\*\shppict{\pict {\*\nisusfilename shot_1}\picw1\pich1\picwgoal40\pichgoal60\jpegblip ffd8}}`;
    const out = await compile({
      items: [{ id: 'A', title: 'A', text: `one ${shown}` }],
      ...(format ? { format } : {}),
    });
    expect(out).toContain('one ![][shot_1]');
    expect(out).toContain(`[shot_1]: shot_1.jpg ${size}`);
  });

  it('gives each reference a label of its own, past the label of another image', async () => {
    const pictures = [picture('P', 'Pic', 'png'), picture('Q', 'pic-1', 'png')];
    const text = '<$img:Pic;w=1;h=1> <$img:pic-1;w=1;h=1> <$img:Pic;w=1;h=1> <$img:Pic;w=2;h=2>';
    const compiled = await withPictures(text, pictures);
    expect(compiled.text).toContain('![][Pic] ![][pic-1] ![][Pic-2] ![][Pic-3]');
    expect(compiled.text).toContain(
      '[Pic]: Pic.png {width=1 height=1}\n\n[pic-1]: pic-1.png {width=1 height=1}\n\n[Pic-2]: Pic.png {width=1 height=1}\n\n[Pic-3]: Pic.png {width=2 height=2}',
    );
    expect(compiled.images).toHaveLength(2);
  });

  it('takes two files of one name for one image where they hold the same', async () => {
    const same = namedPicture('Pic', '50', 'pngblip');
    const { text, images } = await withPictures(`${same} <$img:Pic>`, [picture('P', 'Pic', 'png')]);
    expect(text).toContain('![Pic.png](Pic.png) ![Pic.png](Pic.png)');
    expect(images.map(fileText)).toEqual([['Pic.png', 'P']]);
  });

  it('names no image where a replacement takes the place of more than its name', async () => {
    const { text, images } = await withPictures(
      `one ${namedPicture('Pic', '50', 'pngblip')} two`,
      [],
      {
        compile: ({ projectSettings }) => {
          projectSettings.replacements = [{ replace: '![Pic.png](Pic.png)', with: 'gone' }];
        },
      },
    );
    expect(text).toContain('one gone two');
    expect(images).toEqual([]);
  });

  it('numbers the embedded pictures with no file name through the whole compile', async () => {
    const out = await compile({
      items: [
        { id: 'A', title: 'A', text: `${unnamed('ffd8')} ${unnamed('ffd9')}` },
        { id: 'B', title: 'B', text: `${unnamed('89', 'pngblip')} again ${unnamed('ffd8')}` },
      ],
    });
    expect(out).toContain('![Image1.jpg](Image1.jpg) ![Image2.jpg](Image2.jpg)');
    expect(out).toContain('![Image3.png](Image3.png) again ![Image1.jpg](Image1.jpg)');
  });

  it('numbers them past each name that another image has, in any case and any place', async () => {
    const model = await readModel(
      await fixtureProject({
        items: [
          { id: 'A', title: 'A', text: `${unnamed('ffd8')} <$img:Image3>` },
          { id: 'B', title: 'B', text: `${unnamed('ffd9')} ${namedPicture('image1', 'ffda')}` },
        ],
        topLevel: [picture('P', 'Image3', 'png')],
      }),
    );
    const { text, images } = await compileWithImages(model);
    expect(text).toContain('![Image2.jpg](Image2.jpg) ![Image3.png](Image3.png)');
    expect(text).toContain('![Image4.jpg](Image4.jpg) ![image1.jpg](image1.jpg)');
    expect(images.map(({ file }) => file).toSorted()).toEqual([
      'Image2.jpg',
      'Image3.png',
      'Image4.jpg',
      'image1.jpg',
    ]);
    expect(await readText(model, model.project.binder[0]!.children[0]!)).toContain(
      '![Image1.jpg](Image1.jpg)',
    );
  });

  it('stops on two images whose names differ in case alone', async () => {
    const text = `${namedPicture('chart', 'ffd8')} ${namedPicture('Chart', 'ffd9')}`;
    await expect(compile({ items: [{ id: 'A', title: 'A', text }] })).rejects.toThrow(
      'two different images named Chart.jpg',
    );
  });

  it('refers to an embedded PDF, and defines it with the size of its page', async () => {
    const { text, images } = await withPictures(embeddedPdf('/MediaBox [0 0 120 60]'), []);
    expect(text).toContain('![][plan]');
    expect(text).toContain('[plan]: plan.pdf {width=120 height=60}');
    expect(images.map(fileText)).toEqual([['plan.pdf', PDF_PAGE('/MediaBox [0 0 120 60]')]]);
  });

  it('stops on an embedded PDF that gives no page size', async () => {
    await expect(withPictures(embeddedPdf(''), [])).rejects.toThrow(
      `Unsupported: ${settingLabel('text-to-markdown/embedded-image')}: the embedded PDF "plan.pdf", whose file gives no page size that can be read in "A" (A)`,
    );
  });

  it('stops on an embedded picture of another kind than PNG, JPEG and PDF', async () => {
    await expect(
      compile({ items: [{ id: 'A', title: 'A', text: unnamed('ffd8', 'emfblip') }] }),
    ).rejects.toThrow(
      `Unsupported: ${settingLabel('text-to-markdown/embedded-image')}: an embedded picture that is no PNG, no JPEG and no PDF in "A" (A). No change to the project or its settings gets past this stop`,
    );
  });

  it('compiles text only, by no layout, for a format with no choices of its own', async () => {
    const out = await compile({
      items: [
        { id: 'A', type: 'Folder', title: 'A', children: [{ id: 'B', title: 'B', text: 'one' }] },
        { id: 'C', title: 'C', text: 'two' },
      ],
      compile: (settings) => {
        for (const choices of settings.formats) {
          choices.id = 'DEFAULT';
        }
      },
    });
    expect(out).toBe('---\ntitle: Fixture  \nauthor: Ada\n---\n\none\n\ntwo');
  });
});

/** An image in the binder, beside the Draft folder. */
const picture = (id: string, title: string, extension: string): ItemSpec => ({
  id,
  title,
  type: 'Other',
  file: { extension, content: id },
});

/** A picture in the binder, with a size of its own. */
const sized = (id: string, title: string, width: number, height: number): ItemSpec => ({
  ...picture(id, title, 'gif'),
  file: { extension: 'gif', content: gifFile(width, height) },
});

/** A compile of one document with `text`, with `pictures` in the binder too. */
const withPictures = async (
  text: string,
  pictures: ItemSpec[],
  options: Partial<FixtureOptions> = {},
) =>
  await compileWithImages(
    await readModel(
      await fixtureProject({
        items: [{ id: 'A', title: 'A', text }],
        topLevel: pictures,
        ...options,
      }),
    ),
  );

const fileText = ({ file, bytes }: { file: string; bytes: Uint8Array }) => [
  file,
  Buffer.from(bytes).toString(),
];

describe('an image in the text that is linked to one in the binder', () => {
  it('refers to the image by its title, and exports it', async () => {
    const link = String.raw`\{$SCRImageLink[w:100;h:66]=$PROJECT://P.gif\}`;
    const { text, images } = await withPictures(link, [sized('P', 'Pic', 100, 66)]);
    expect(text).toContain('![][Pic]');
    expect(text).toMatch(/\[Pic\]: Pic\.gif$/);
    expect(images.map(({ file }) => file)).toEqual(['Pic.gif']);
  });

  it('is missing where the binder has no such image', async () => {
    const { text } = await withPictures(
      String.raw`\{$SCRImageLink[w:1;h:1]=$PROJECT://Q.gif\}`,
      [],
    );
    expect(text).toContain('MISSING_IMAGE:$PROJECT://Q.gif');
  });
});

describe('a document link to an image', () => {
  it('gives the file name of the image in typed Markdown, and exports the image', async () => {
    const pictures = [picture('P', 'Chart', 'png')];
    const link = linkTo('P', 'any words');
    const { text, images } = await withPictures(`![A chart](${link})`, pictures);
    expect(text).toContain('![A chart](Chart.png)');
    expect(text).not.toContain('[Chart]:');
    expect(images.map(fileText)).toEqual([['Chart.png', 'P']]);
    const defined = await withPictures(`[c]: ${link}\\par <$img:Chart>`, pictures);
    expect(defined.text).toContain('[c]: Chart.png\n![Chart.png](Chart.png)');
    expect(defined.images).toHaveLength(1);
  });

  it('gives an image with no title its extension alone', async () => {
    const { title: _, ...untitled } = picture('P', 'none', 'png');
    const { text, images } = await withPictures(`![A](${linkTo('P', 'x')})`, [untitled]);
    expect(text).toContain('![A](.png)');
    expect(images.map(fileText)).toEqual([['.png', 'P']]);
  });

  it('stays a link anywhere else, and to anything else', async () => {
    const pictures = [picture('P', 'Chart', 'png'), { id: 'T', title: 'Text', text: 'x' }];
    const beside = await withPictures(`see ${linkTo('P', 'this')}`, pictures);
    expect(beside.text).toContain('see this');
    expect(beside.images).toEqual([]);
    const other = await withPictures(`![A](${linkTo('T', 'this')})`, pictures);
    expect(other.text).toContain('![A](this)');
  });
});

describe('<$img:name>', () => {
  it("writes the binder's image with that title in its place, by the name of its file", async () => {
    const pictures = [
      { id: 'T', title: 'Chart', text: 'not an image' },
      picture('P', 'Chart', 'png'),
    ];
    const { text, images } = await withPictures('see <$img:Chart> here', pictures);
    expect(text).toContain('see ![Chart.png](Chart.png) here');
    expect(text).not.toContain(']: ');
    expect(images.map(fileText)).toEqual([['Chart.png', 'P']]);
  });

  it('takes the first image from the top of the binder when several share a title', async () => {
    const pictures = [
      { id: 'F', type: 'Folder' as const, title: 'Art', children: [picture('P1', 'Pic', 'png')] },
      picture('P2', 'Pic', 'jpg'),
    ];
    const { text, images } = await withPictures('<$img:Pic>', pictures);
    expect(text).toContain('![Pic.png](Pic.png)');
    expect(images.map(fileText)).toEqual([['Pic.png', 'P1']]);
  });

  it('passes over a file that is no image, as a sound with that title', async () => {
    const pictures = [picture('S', 'Pic', 'mp3'), picture('P', 'Pic', 'png')];
    const { text, images } = await withPictures('<$img:Pic>', pictures);
    expect(text).toContain('![Pic.png](Pic.png)');
    expect(images.map(fileText)).toEqual([['Pic.png', 'P']]);
  });

  it.each(['png', 'jpg', 'jpeg', 'gif', 'tif', 'tiff', 'bmp', 'pdf', 'PNG', 'Jpeg', 'TIFF'])(
    'refers to an image whose file is %s',
    async (extension) => {
      const { text } = await withPictures('<$img:Pic>', [picture('P', 'Pic', extension)]);
      expect(text).toContain(`![Pic.${extension}](Pic.${extension})`);
    },
  );

  it('takes the image a document link on it goes to, whatever shares its title', async () => {
    const pictures = [picture('P1', 'Pic', 'png'), picture('P2', 'Pic', 'jpg')];
    const { text, images } = await withPictures(`see ${linkTo('P2', '<$img:Pic>')} here`, pictures);
    expect(text).toContain('see ![Pic.jpg](Pic.jpg) here');
    expect(images.map(fileText)).toEqual([['Pic.jpg', 'P2']]);
  });

  it('is left as written, and reported, when the binder has no image with that title', async () => {
    const left: string[] = [];
    const warnings: CompileWarning[] = [];
    const project = await fixtureProject({
      items: [{ id: 'A', title: 'A', text: 'see <$img:Missing> and <$img:art/Pic.png;w=10>' }],
      topLevel: [picture('P', 'Pic', 'png')],
    });
    const { text, images } = await compileWithImages(await readModel(project), {
      onLeftAsWritten: (placeholder) => left.push(placeholder),
      onWarning: (warning) => warnings.push(warning),
    });
    expect(text).toContain('see <$img:Missing> and <$img:art/Pic.png;w=10>');
    expect(images).toEqual([]);
    expect(left).toEqual([]);
    expect(warnings).toEqual([missing('Missing', 'A'), missing('art/Pic.png', 'A')]);
  });

  it('includes the image after the replacements, which may change its name', async () => {
    const { text } = await withPictures('<$img:Draft Pic>', [picture('P', 'Pic', 'png')], {
      compile: ({ projectSettings }) => {
        projectSettings.replacements = [{ replace: 'Draft Pic', with: 'Pic' }];
      },
    });
    expect(text).toContain('![Pic.png](Pic.png)');
  });

  it('gives a file the images its placeholders refer to', async () => {
    const items = [named('A', 'a.md', '<$img:Pic>'), named('B', 'b.md', 'two')];
    const model = await readModel(
      await fixtureProject({ items, topLevel: [picture('P', 'Pic', 'png')] }),
    );
    const [a, b] = (await compileFiles(model, 'targetfile')).files;
    expect(a!.images.map(fileText)).toEqual([['Pic.png', 'P']]);
    expect(a!.text).toContain('![Pic.png](Pic.png)');
    expect(b!.images).toEqual([]);
  });

  it.each([
    ['a width', 'w=468', '{width=468 height=309}'],
    ['a height', 'h=33', '{width=50 height=33}'],
  ])('keeps the shape of the image with %s alone', async (_, option, size) => {
    const { text } = await withPictures(`<$img:Pic;${option}>`, [sized('P', 'Pic', 100, 66)]);
    expect(text).toContain(`[Pic]: Pic.gif ${size}`);
  });

  it('is one point at the least where the shape of the image leaves less', async () => {
    const { text } = await withPictures('<$img:Pic;w=20>', [sized('P', 'Pic', 100, 2)]);
    expect(text).toContain('[Pic]: Pic.gif {width=20 height=1}');
  });

  it('stops on a width alone where the file gives no size', async () => {
    await expect(withPictures('<$img:Pic;w=468>', [picture('P', 'Pic', 'pdf')])).rejects.toThrow(
      'the other side of <$img:Pic;w=468>, whose image file gives no size in "A" (A). Give both the width and the height',
    );
  });

  it('comes back as its placeholder, with an edit beside it', async () => {
    const trip = await roundTrip({
      a: { text: 'see <$img:Pic;w=40> here' },
      fixture: { topLevel: [sized('P', 'Pic', 100, 50)] },
      change: ['here', 'there'],
    });
    expect(trip.text).toEqual(['see <$img:Pic;w=40> there']);
    expect(trip.again).toBe(trip.file);
  });
});

/** What a test puts in memory beside the project: files by their paths, and a home folder or none. */
interface Around {
  pictures?: ItemSpec[];
  /** Files by their paths, each with its text. */
  elsewhere?: Record<string, string>;
  /** The home folder, where the files have one. */
  home?: string;
}

/**
 * A compile of one document with `text`, in a project in memory with `beside` in the folder it is
 * in, and the files `around` names.
 */
async function withFilesBeside(
  text: string,
  beside: Record<string, string>,
  { pictures = [], elsewhere = {}, home }: Around = {},
) {
  const { dir, files } = fixtureFiles({
    items: [{ id: 'A', title: 'A', text }],
    topLevel: pictures,
  });
  const put = async (folder: string, held: Record<string, string>) => {
    for (const [file, content] of Object.entries(held)) {
      await files.writeAll([[path.join(folder, file), textBytes(content)]]);
    }
  };
  await put(path.dirname(dir), beside);
  await put('/', elsewhere);
  if (home !== undefined) {
    files.home = () => home;
  }
  const left: string[] = [];
  const warnings: CompileWarning[] = [];
  const compiled = await compileWithImages(await readModel(await openInMemory(dir, files)), {
    onLeftAsWritten: (placeholder) => left.push(placeholder),
    onWarning: (warning) => warnings.push(warning),
  });
  return { ...compiled, left, warnings };
}

describe('<$img:path>', () => {
  it('reads a relative path from the folder the project is in', async () => {
    const { text, images } = await withFilesBeside('see <$img:Resources/chart.jpg> here', {
      'Resources/chart.jpg': 'beside',
    });
    expect(text).toContain('see ![chart.jpg](chart.jpg) here');
    expect(images.map(fileText)).toEqual([['chart.jpg', 'beside']]);
  });

  it('reads an absolute path', async () => {
    const far = path.join(ELSEWHERE, 'data.png');
    const { text, images } = await withFilesBeside(
      `<$img:${far}>`,
      {},
      { elsewhere: { [far]: 'far' } },
    );
    expect(text).toContain('![data.png](data.png)');
    expect(images.map(fileText)).toEqual([['data.png', 'far']]);
  });

  it('reads a path under ~ from the home folder, where the files have one', async () => {
    const home = path.join(ELSEWHERE, 'home');
    const elsewhere = { [path.join(home, 'break.png')]: 'home' };
    const text = '<$img:~/break.png>';
    expect((await withFilesBeside(text, {}, { elsewhere, home })).images.map(fileText)).toEqual([
      ['break.png', 'home'],
    ]);
    const homeless = await withFilesBeside(text, {}, { elsewhere });
    expect(homeless.text).toContain(text);
    expect(homeless.warnings).toEqual([missing('~/break.png', 'A')]);
  });

  it("prefers the binder's image with that title to a file at that path", async () => {
    const { text, images } = await withFilesBeside(
      '<$img:chart.jpg>',
      { 'chart.jpg': 'beside' },
      {
        pictures: [picture('P', 'chart.jpg', 'png')],
      },
    );
    expect(text).toContain('![chart.jpg.png](chart.jpg.png)');
    expect(images.map(fileText)).toEqual([['chart.jpg.png', 'P']]);
  });

  it('is left as written, and reported, when the path is a folder, no file or no image', async () => {
    const written = '<$img:Resources> <$img:gone.png> <$img:notes.txt>';
    const { text, images, left, warnings } = await withFilesBeside(written, {
      'Resources/chart.jpg': 'beside',
      'notes.txt': 'beside',
    });
    expect(text).toContain(written);
    expect(images).toEqual([]);
    expect(left).toEqual([]);
    expect(warnings).toEqual([
      missing('Resources', 'A'),
      missing('gone.png', 'A'),
      missing('notes.txt', 'A'),
    ]);
  });

  it('gives a linked image no size where its link shows it at its own', async () => {
    const beside = { 'chart.gif': gifFile(100, 66) };
    const { text } = await withFilesBeside(
      `${chartLinked('w:100;h:66')} ${chartLinked('w:100;h:33')}`,
      beside,
    );
    expect(text).toContain('![][chart] ![][chart-1]');
    expect(text).toContain('[chart]: chart.gif\n\n[chart-1]: chart.gif {width=100 height=33}');
  });

  it('keeps its shape with a width alone, as an image in the binder does', async () => {
    const { text } = await withFilesBeside('<$img:chart.gif;w=50>', {
      'chart.gif': gifFile(100, 66),
    });
    expect(text).toContain('chart.gif {width=50 height=33}');
    await expect(
      withFilesBeside('<$img:chart.jpg;w=468>', { 'chart.jpg': 'beside' }),
    ).rejects.toThrow('the other side of <$img:chart.jpg;w=468>, whose image file gives no size');
  });
});

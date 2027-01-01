import { NotFoundError } from '../edit/edit-pieces.ts';
import * as path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { fixtureFiles, fixtureProject } from '../../test/fixture.ts';
import { heldFixture } from '../../test/held-fixture.ts';
import { FORMAT_READS_KEPT, listFormats, readFormatFile, writeFormat } from './compile-format.ts';
import { findFormat } from './compiled-format.ts';
import { scrformat } from './scrformat.ts';
import type { Scrformat } from './scrformat.ts';
import { newUnread } from '../xml/xml-codec.ts';
import { readXmlAsync } from '../xml/xml.ts';
import { openInMemory } from '../project/project.ts';
import { readTextAsync, textBytes } from '../project/files.ts';
import { settingLabel } from './register/setting-stop.ts';

/** The fixture's format, changed, as the compile reads it. */
const load = async (change?: (format: Scrformat) => void) =>
  findFormat(
    await fixtureProject({ items: [], ...(change ? { format: change } : {}) }),
    'Fixture Format',
  );

/** The fixture format's two layouts: Heading, for folders, and Text Section. */
function layouts(format: Scrformat) {
  const [heading, textSection] = format.sectionLayouts;
  return { heading: heading!, textSection: textSection! };
}

/** A format file, Mine, in this folder. */
const mineIn = (folder: string) => path.join(folder, 'Mine.scrformat');

describe('listFormats', () => {
  it("finds the project's own formats, and none in the home folder or the Scrivener app", async () => {
    const { dir, held } = heldFixture('basic.scriv');
    const home = path.join(path.sep, 'memory', 'home');
    const files = { ...held(), home: () => home };
    const mine = new TextEncoder().encode('<CompileFormat Name="Mine" ID="MINE"/>');
    await files.writeAll([
      [mineIn(path.join(home, 'Library/Application Support/Scrivener/CompileFormats')), mine],
    ]);
    await files.writeAll([
      [
        mineIn(
          '/Applications/Scrivener.app/Contents/Resources/Default Support Folder/CompileFormats',
        ),
        mine,
      ],
    ]);

    expect((await listFormats(await openInMemory(dir, files))).map(({ name }) => name)).toEqual([
      'Fixture MultiMarkdown',
    ]);
  });

  it('finds none in a project with no folder of formats', async () => {
    const { dir, held } = heldFixture('basic.scriv');
    const files = held();
    await files.writeAll([
      [path.join(dir, 'Settings', 'Compile Formats', 'Fixture-MultiMarkdown.scrformat'), undefined],
    ]);
    expect(await listFormats(await openInMemory(dir, files))).toEqual([]);
  });

  it('stops on a file that is not a compile format', async () => {
    const { dir: project, files } = fixtureFiles({ items: [] });
    const file = path.join(project, 'Settings', 'Compile Formats', 'Fixture-Format.scrformat');
    await files.writeAll([[file, textBytes('<Other/>')]]);
    await expect(async () => listFormats(await openInMemory(project, files))).rejects.toThrow(
      'has no <CompileFormat> element.',
    );
  });
});

describe('writeFormat', () => {
  it('writes a format back as it was read, and refuses one read without parts Scrivener writes', async () => {
    const { dir: project, files } = fixtureFiles({ items: [] });
    const file = path.join(project, 'Settings', 'Compile Formats', 'Fixture-Format.scrformat');
    expect(writeFormat(await readFormatFile(file, files.promises))).toBe(
      await readTextAsync(files.promises, file),
    );
    const held = await readTextAsync(files.promises, file);
    await files.writeAll([[file, textBytes(held.replace(/<Between [^>]*\/>/u, ''))]]);
    await expect(async () =>
      writeFormat(await readFormatFile(file, files.promises)),
    ).rejects.toThrow(
      'Unsupported: a write of the compile format "Fixture Format", which holds a missing',
    );
  });
});

describe('a Yes or No setting of a format', () => {
  it('reads one that is neither, and refuses to write the format', async () => {
    const { dir: project, files } = fixtureFiles({ items: [] });
    const file = path.join(project, 'Settings', 'Compile Formats', 'Fixture-Format.scrformat');
    const held = await readTextAsync(files.promises, file);
    expect(held).toContain('SkipStyles="Yes"');
    const odd = held.replace('SkipStyles="Yes"', 'SkipStyles="1"');
    await files.writeAll([[file, textBytes(odd)]]);
    const found = await readFormatFile(file, files.promises);
    expect([...found.unsupported.unknown]).toEqual([
      'the Yes or No value "1" of the SkipStyles attribute of BlankLineSeparator',
    ]);
    expect(() => writeFormat(found)).toThrow(
      'Unsupported: a write of the compile format "Fixture Format", which holds the Yes or No value "1" of the SkipStyles attribute of BlankLineSeparator',
    );
    expect(await readTextAsync(files.promises, file)).toBe(odd);
  });
});

describe('findFormat', () => {
  it('finds a format by name, file name with or without its extension, path, or as the last one used', async () => {
    const project = await fixtureProject({ items: [] });
    const fileName = 'Fixture-Format.scrformat';
    const file = path.join(project.dir, 'Settings', 'Compile Formats', fileName);
    for (const request of ['Fixture Format', 'Fixture-Format', fileName, file, undefined]) {
      expect((await findFormat(project, request)).name).toBe('Fixture Format');
    }
  });

  it('names what it looked for and what it found', async () => {
    const project = await fixtureProject({ items: [] });
    await expect(() => findFormat(project, 'Nope')).rejects.toThrow(
      new NotFoundError('compile format', 'Compile format not found: Nope. Found: Fixture Format'),
    );
    await expect(() => findFormat(project, 'Nope')).rejects.toThrow(NotFoundError);
    const { compileSettings: _, ...neverCompiled } = project;
    await expect(() => findFormat(neverCompiled)).rejects.toThrow('the last used format (none)');
  });

  it('reads separators: a single return, an empty line, page breaks and custom text their own line', async () => {
    const format = await load((model) => {
      layouts(model).textSection.separators = {
        useDefault: false,
        before: { type: 'Single', text: '' },
        between: { type: 'PageBreak', text: '' },
        afterOverride: { use: true, type: 'Custom', text: '@' },
      };
    });
    expect(format.layouts.get('L-TEXT')?.separators).toEqual({
      before: '\n',
      between: '\n\n----\n\n',
      after: '\n@\n',
    });
    expect(format.folderSeparators).toEqual({ before: '\n\n', between: '\n\n' });
  });

  it('reads a layout with no separators as using its own single returns, as Scrivener does', async () => {
    const format = await load((model) => {
      delete layouts(model).textSection.separators;
    });
    expect(format.layouts.get('L-TEXT')?.separators).toEqual({ before: '\n', between: '\n' });
  });

  it("reads a title prefix's placeholders once, as parts, and puts only its text in the layout's case", async () => {
    const numbered = { kind: 'placeholder', name: 'n', argument: [], slashes: 0 };
    const heading = (
      await load((model) => {
        layouts(model).heading.titles = { prefix: { case: 'Uppercase', text: 'Part <$n> of ' } };
      })
    ).layouts.get('L-HEADING');
    expect(heading?.titles).toMatchObject({
      prefix: [{ kind: 'text', text: 'PART ' }, numbered, { kind: 'text', text: ' OF ' }],
      typedPrefix: [{ kind: 'text', text: 'Part ' }, numbered, { kind: 'text', text: ' of ' }],
      prefixCase: 'Uppercase',
    });
  });

  it('reads title options, placement, metadata, uppercased words and blank line separators', async () => {
    const heading = (
      await load((model) => {
        Object.assign(layouts(model).heading, {
          titles: {
            prefix: { text: 'Ch ' },
            suffix: { hashesInside: true, text: ' |' },
            mmdHashCount: 0,
            titleCase: 'Uppercase',
            runInHead: true,
          },
          uppercasedFirstWords: 2,
          pagePadding: 3,
        });
      })
    ).layouts.get('L-HEADING');
    expect(heading).toMatchObject({
      titles: {
        prefix: [{ kind: 'text', text: 'Ch ' }],
        suffix: [{ kind: 'text', text: ' |' }],
        prefixInsideHashes: true,
        suffixInsideHashes: false,
        hashCount: 0,
        titleCase: 'Uppercase',
        runIn: true,
      },
      uppercasedWords: 2,
      prefixAfterTitle: false,
    });
    const text = (
      await load((model) => {
        const { textSection } = layouts(model);
        textSection.include = { metadata: true, text: true };
        textSection.prefix!.afterTitle = true;
        textSection.suffix!.afterSubdocs = true;
        textSection.blankLineSeparator = { skipStyles: true, text: '* * *' };
      })
    ).layouts.get('L-TEXT');
    expect(text).toMatchObject({
      includeMetadata: true,
      prefixAfterTitle: true,
      suffixAfterSubdocuments: true,
      blankLineSeparator: '* * *',
      ignoreStyledBlankLines: true,
      titles: {
        prefix: [],
        suffix: [],
        prefixInsideHashes: true,
        suffixInsideHashes: true,
        titleCase: 'Normal',
        runIn: false,
      },
    });
  });

  it('reads how kept annotations and comments are written, the comment template into parts once', async () => {
    const format = await load((model) => {
      model.footnotesAndComments = {
        comments: {
          annotationPrefix: '{>>',
          annotationSuffix: '<<}',
          commentFormat: { use: true, template: '[<$lnk>: <$cmt>]' },
        },
      };
    });
    expect(format).toMatchObject({
      annotationPrefix: '{>>',
      annotationSuffix: '<<}',
      commentFormat: [
        { kind: 'text', text: '[' },
        { kind: 'placeholder', name: 'lnk', argument: [], slashes: 0 },
        { kind: 'text', text: ': ' },
        { kind: 'placeholder', name: 'cmt', argument: [], slashes: 0 },
        { kind: 'text', text: ']' },
      ],
    });
    expect((await load()).commentFormat).toEqual([
      { kind: 'placeholder', name: 'lnk', argument: [], slashes: 0 },
      { kind: 'text', text: ' ' },
      { kind: 'placeholder', name: 'cmt', argument: [], slashes: 0 },
    ]);
  });

  it('reads a metadata value with no key as one with an empty key, its value into parts', async () => {
    const format = await load((model) => void (model.mmd!.metadata = [{ value: 'x <$title>' }]));
    expect(format.metadata).toEqual([
      {
        key: '',
        value: [
          { kind: 'text', text: 'x ' },
          { kind: 'placeholder', name: 'title', argument: [], slashes: 0 },
        ],
      },
    ]);
  });

  it('reads a format with no transformations and no MultiMarkdown style functions', async () => {
    const format = await load((model) => {
      delete model.transformations;
      delete model.styles;
      delete model.mmd;
    });
    expect(format).toMatchObject({ removeSmartPunctuation: false });
    expect([format.blockQuoteStyle, format.codeBlockStyle, format.codeSpanStyle]).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
  });

  it.each([
    [
      (model: Scrformat) => void (model.supportedTypes = ['txt']),
      `${settingLabel('file-types/plain-text')}: format "Fixture Format" compiles to no Markdown file type. Give \`scriv-tools project compile\` a format that compiles to MultiMarkdown or Pandoc, with \`--format\``,
    ],
    [
      (model: Scrformat) => void (model.supportedTypes = ['fdx']),
      'format "Fixture Format" compiles to no Markdown file type',
    ],
    [
      (model: Scrformat) =>
        void (model.transformations!.plainTextConversion = {
          state: 'On',
          conversion: 'Spacing+Indents',
        }),
      `${settingLabel('transformations/spacing-and-indents')}: transformation PlainTextConversion Spacing+Indents. Set Convert to plain text to paragraph spacing with \`scriv-tools format set --paragraph-spacing yes\``,
    ],
    [
      (model: Scrformat) => void (model.transformations!.outlineIndent!.state = 'On'),
      `${settingLabel('transformations/outline-indent')}: transformation OutlineIndent. Turn off Add indent per outline level in the format's Transformations pane`,
    ],
    [
      (model: Scrformat) => void (layouts(model).heading.titles = { titleCase: 'Wavy' }),
      'section layout "Heading" title case Wavy. Set the title case of section layout "Heading" to Normal, Uppercase or Lowercase',
    ],
    [
      (model: Scrformat) => {
        layouts(model).heading.separators = {
          useDefault: false,
          before: { type: 'Weird', text: '' },
          between: { type: 'Single', text: '' },
          afterOverride: { use: false, type: 'Single', text: '' },
        };
      },
      "separator type Weird. Choose another separator in the format's Separators pane",
    ],
  ] satisfies [(model: Scrformat) => void, string][])(
    'stops on an unsupported setting: %#',
    async (change, feature) => {
      await expect(() => load(change)).rejects.toThrow(`Unsupported: ${feature}`);
    },
  );

  it('compiles a format that converts tables to images, or sets a page title style', async () => {
    const plain = await load(() => undefined);
    const other = await load((model) => {
      model.tables = { convertToImages: { convert: true } };
      model.mmd!.pageTitleStyleId = 'F-HEADING';
    });
    expect(other.layouts).toEqual(plain.layouts);
  });

  it.each([
    ['<SectionLayouts>', '<Mystery/><SectionLayouts>', 'a Mystery element in CompileFormat'],
    ['<UsePandocSyntax>', '<Odd/><UsePandocSyntax>', 'a Odd element in MMD'],
    ['<Prefix><![CDATA[# ]]>', '<Odd/><Prefix><![CDATA[# ]]>', 'a Odd element in Style'],
    ['<Replacement>', '<Replacement Mystery="Yes">', 'the Mystery attribute of Replacement'],
  ])('stops on what the format holds that it does not know: %s', async (from, to, feature) => {
    const { dir: project, files } = fixtureFiles({
      items: [],
      format: (model) => void (model.replacements = [{ replace: 'a', with: 'b' }]),
    });
    const file = path.join(project, 'Settings', 'Compile Formats', 'Fixture-Format.scrformat');
    const xml = await readTextAsync(files.promises, file);
    expect(xml).toContain(from);
    await files.writeAll([[file, textBytes(xml.replace(from, to))]]);
    await expect(async () =>
      findFormat(await openInMemory(project, files), 'Fixture Format'),
    ).rejects.toThrow(`Unsupported: compile format "Fixture Format" with ${feature}`);
  });
});

/** The basic project's one format, in memory, and its file. */
function formatInMemory() {
  const { dir, held } = heldFixture('basic.scriv');
  const file = path.join(dir, 'Settings', 'Compile Formats', 'Fixture-MultiMarkdown.scrformat');
  return { files: held(), file };
}

describe('readFormatFile', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reads the bytes of a format once, and its file again once a write gives it new bytes', async () => {
    const { files, file } = formatInMemory();
    // Bytes that no other test reads, as the reads it keeps go by what the bytes hold.
    await files.writeAll([
      [file, new TextEncoder().encode('<CompileFormat Name="Once" ID="ONCE"/>')],
    ]);
    const reads = vi.spyOn(scrformat, 'read');
    const first = await readFormatFile(file, files.promises);
    expect(await readFormatFile(file, files.promises)).toStrictEqual(first);
    expect(reads).toHaveBeenCalledOnce();
    await files.writeAll([
      [file, new TextEncoder().encode('<CompileFormat Name="Mine" ID="MINE"/>')],
    ]);
    expect((await readFormatFile(file, files.promises)).name).toBe('Mine');
    expect(reads).toHaveBeenCalledTimes(2);
  });

  it('reads a format again once as many other formats as it keeps came after its read', async () => {
    const { files, file } = formatInMemory();
    const format = (name: string) =>
      files.writeAll([
        [file, new TextEncoder().encode(`<CompileFormat Name="${name}" ID="${name}"/>`)],
      ]);
    const reads = vi.spyOn(scrformat, 'read');
    await format('First');
    await readFormatFile(file, files.promises);
    for (let at = 0; at < FORMAT_READS_KEPT; at += 1) {
      await format(`Other ${at}`);
      await readFormatFile(file, files.promises);
    }
    await format('First');
    expect((await readFormatFile(file, files.promises)).name).toBe('First');
    // The first read, one for each other format, and the read of the first again.
    expect(reads).toHaveBeenCalledTimes(FORMAT_READS_KEPT + 2);
  });

  it('gives what a read of the file gives', async () => {
    const { files, file } = formatInMemory();
    await readFormatFile(file, files.promises);
    const unsupported = newUnread();
    const model = scrformat.read(
      await readXmlAsync(file, 'CompileFormat', files.promises, { unread: unsupported }),
      unsupported,
    );
    expect(await readFormatFile(file, files.promises)).toStrictEqual({
      name: model.name,
      id: model.id,
      file,
      model,
      unsupported,
      source: await readTextAsync(files.promises, file),
    });
  });

  it("gives each caller a copy of its own, which no other caller's change reaches", async () => {
    const { files, file } = formatInMemory();
    const first = await readFormatFile(file, files.promises);
    const layoutCount = first.model.sectionLayouts.length;
    first.model.name = 'Changed';
    first.model.sectionLayouts.pop();
    first.unsupported.unknown.add('a change');
    const second = await readFormatFile(file, files.promises);
    expect(second.model.name).toBe('Fixture MultiMarkdown');
    expect(second.model.sectionLayouts).toHaveLength(layoutCount);
    expect(second.unsupported.unknown).not.toContain('a change');
  });
});

import { describe, expect, it } from 'vite-plus/test';
import { fixtureProject } from '../../test/fixture.ts';
import type { FixtureOptions } from '../../test/fixture.ts';
import { annotation } from '../../test/rtf-builder.ts';
import { readModel } from '../project/model.ts';
import type { FormatRequest } from './format-request.ts';
import { compileModel } from './compile.ts';
import { FILE_TYPES, fileTypeName } from './file-type.ts';
import type { FileType } from './file-type.ts';
import { newFormat } from './format-manage.ts';
import type { CompileXml } from './compile-xml.ts';
import type { Scrformat } from './scrformat.ts';

/** Two documents with a page break between them. */
const ITEMS = [
  { id: 'A', title: 'A', text: 'one' },
  { id: 'B', title: 'B', text: 'two' },
];

/** The fixture's project, whose format has these file types. */
const project = (types: string[], options: Partial<FixtureOptions> = {}) =>
  fixtureProject({
    items: ITEMS,
    ...options,
    format: (format: Scrformat) => {
      format.supportedTypes = types;
      format.mmd!.usePandocSyntax = false;
      format.mmd!.latexDocumentClass = 'None';
      options.format?.(format);
    },
  });

/** The current file type of the project, and the last format of each type. */
const last =
  (currentFileType: string, lastUsedFormats: Record<string, string>) => (settings: CompileXml) => {
    settings.currentFileType = currentFileType;
    settings.lastUsedFormats = lastUsedFormats;
  };

/** The type that a compile of a project with these types writes Markdown for. */
async function typeOf(types: string[], compile: FixtureOptions['compile'], asked?: FormatRequest) {
  const { format } = await readModel(await project(types, { compile }), asked);
  return format.fileType;
}

/** What a compile gives for a type: its text, and the messages of its warnings. */
async function compiledFor(type: FileType, options: Partial<FixtureOptions> = {}) {
  const said: string[] = [];
  const onWarning = ({ message }: { message: string }) => void said.push(message);
  const model = await readModel(
    await project([type], options),
    { format: 'Fixture Format' },
    onWarning,
  );
  return { text: await compileModel(model, { onWarning }), said };
}

const LATEX: FileType[] = ['mmd-latex', 'mmd-pdf'];
const ASKED = { format: 'Fixture Format' };

/** Puts a page break between the documents of a format. */
function pageBreaks(format: Scrformat): void {
  format.separatorSettings.textSeparators.between.type = 'PageBreak';
}

/** Whether the metadata of a type has Pandoc's syntax, and whether the compile warns of the setting. */
async function blockOf(type: FileType, usePandocSyntax: boolean): Promise<[boolean, boolean]> {
  const { text, said } = await compiledFor(type, {
    format: (format) => void (format.mmd!.usePandocSyntax = usePandocSyntax),
  });
  const warned = said.some((message) => message.startsWith('“Use Pandoc syntax'));
  return [text.startsWith('---\n'), warned];
}

/** The front matter of a type, where the format locks one to LaTeX alone. */
async function frontFor(fileType: FileType) {
  const read = await readModel(
    await project(['mmd', 'mmd-latex', 'mmd-html'], {
      compile: (settings) => {
        settings.formats[0]!.frontAndBackMatter = {
          defaultFront: { add: true, folderId: 'ALL' },
          perFileType: { 'mmd-latex': { front: { add: true, folderId: 'TEX', lock: true } } },
        };
      },
    }),
    { ...ASKED, fileType },
  );
  return read.assignment.frontMatter;
}

describe('the file type of a compile', () => {
  it('names each type as the compile window does', () => {
    expect(FILE_TYPES.map(fileTypeName)).toEqual([
      'MultiMarkdown (.md)',
      'MultiMarkdown > LaTeX (.tex)',
      'MultiMarkdown > Web Page (.html)',
      'MultiMarkdown > OpenOffice (.odt)',
      'MultiMarkdown > Flat XML (.fodt)',
      'MultiMarkdown > PDF',
      'Pandoc > Microsoft Word (.docx)',
      'Pandoc (DocBook)',
      'Pandoc (ePub)',
    ]);
  });

  it('is MultiMarkdown where the format has it, or lists no types, whatever the current type', async () => {
    const latex = last('mmd-latex', { mmd: 'FMT', 'mmd-latex': 'FMT' });
    expect(await typeOf(['mmd', 'mmd-latex'], latex)).toBe('mmd');
    expect(await typeOf([], latex)).toBe('mmd');
  });

  it('is the one Markdown type that the format has', async () => {
    expect(await typeOf(['fdx', 'mmd-pdf'], undefined, ASKED)).toBe('mmd-pdf');
  });

  it('is the current type of the project where the format has several and not MultiMarkdown', async () => {
    expect(await typeOf(LATEX, last('mmd-pdf', {}), ASKED)).toBe('mmd-pdf');
  });

  it('stops where nothing says which of several types it is, and names them', async () => {
    await expect(typeOf(LATEX, last('mmd', {}), ASKED)).rejects.toThrow(
      'The compile format "Fixture Format" has no MultiMarkdown (.md), and nothing says which of its file types to compile for: mmd-latex (MultiMarkdown > LaTeX (.tex)), mmd-pdf (MultiMarkdown > PDF). Give one of them with --file-type.',
    );
  });

  it('is the type that the caller asks for, also for a format that lists no types', async () => {
    const asked = { ...ASKED, fileType: 'mmd-latex' } as const;
    expect(await typeOf(['mmd', 'mmd-latex'], undefined, asked)).toBe('mmd-latex');
    expect(await typeOf([], undefined, asked)).toBe('mmd-latex');
  });

  it('stops on a type that the format does not have, and names those that it has', async () => {
    await expect(
      typeOf(['mmd', 'mmd-html'], undefined, { ...ASKED, fileType: 'pandoc-docx' }),
    ).rejects.toThrow(
      'The compile format "Fixture Format" does not compile to pandoc-docx (Pandoc > Microsoft Word (.docx)). It compiles to: mmd (MultiMarkdown (.md)), mmd-html (MultiMarkdown > Web Page (.html)).',
    );
  });

  it('stops on a format with no type of Markdown', async () => {
    await expect(typeOf(['fdx'], undefined, ASKED)).rejects.toThrow(
      'format "Fixture Format" compiles to no Markdown file type',
    );
    await expect(typeOf(['fdx'], undefined, { ...ASKED, fileType: 'mmd-latex' })).rejects.toThrow(
      'format "Fixture Format" compiles to no Markdown file type',
    );
  });
});

describe('the format of a file type', () => {
  it('is the last one of the type that the caller asks for', async () => {
    const used = last('mmd', { mmd: 'GONE', 'mmd-latex': 'FMT' });
    expect(await typeOf(['mmd', 'mmd-latex'], used, { fileType: 'mmd-latex' })).toBe('mmd-latex');
  });

  it('is the last one of the current type where the project has none for MultiMarkdown', async () => {
    expect(await typeOf(LATEX, last('mmd-pdf', { 'mmd-pdf': 'FMT' }))).toBe('mmd-pdf');
    await expect(typeOf(LATEX, last('pdf', { pdf: 'FMT' }))).rejects.toThrow(
      'Compile format not found: the last used format (none)',
    );
  });

  it('stops where the project holds no last format of the type, and says to give one', async () => {
    await expect(
      typeOf(['mmd', 'mmd-latex'], last('mmd', { mmd: 'FMT' }), { fileType: 'mmd-latex' }),
    ).rejects.toThrow(
      'The project has no last compile format for mmd-latex (MultiMarkdown > LaTeX (.tex)). Give the format with --format.',
    );
  });
});

describe('what a file type changes in the Markdown', () => {
  it.each(FILE_TYPES)('writes the page break of %s', async (type) => {
    const { text } = await compiledFor(type, { format: pageBreaks });
    const wanted = LATEX.includes(type) ? '\n\n`\\newpage`{=latex}\n\n' : '\n\n----\n\n';
    expect(text).toContain(wanted);
  });

  it('writes the syntax of Pandoc for each Pandoc type, and never for another tool of MultiMarkdown', async () => {
    expect(await blockOf('pandoc-docx', false)).toEqual([true, false]);
    expect(await blockOf('mmd', true)).toEqual([true, false]);
    expect(await blockOf('mmd', false)).toEqual([false, false]);
    expect(await blockOf('mmd-html', true)).toEqual([false, true]);
    expect(await blockOf('mmd-html', false)).toEqual([false, false]);
  });

  it.each(FILE_TYPES)('writes HTML annotations where %s takes them', async (type) => {
    const { text, said } = await compiledFor(type, {
      items: [{ id: 'A', title: 'A', text: `a ${annotation('remark')}` }],
      format: (format) => {
        format.footnotesAndComments = {
          ...format.footnotesAndComments,
          comments: { annotationPrefix: '{>>', annotationSuffix: '<<}', convertToHtml: true },
        };
      },
      compile: ({ projectSettings: { options } }) => void (options.removeAnnotations = false),
    });
    const takes = ['mmd', 'mmd-html', 'pandoc-epub'].includes(type);
    expect(text.includes('<span')).toBe(takes);
    expect(said.some((message) => message.startsWith('“Convert annotations to HTML'))).toBe(!takes);
  });
});

/** What a model keeps of elements that it does not read, each with its text. */
const kept = (...children: { name: string; content: string }[]) => ({
  attributes: [],
  children: children.map((child) => ({ ...child, attributes: [] })),
});

describe('what a compile for a file type says', () => {
  it('says nothing of MultiMarkdown (.md)', async () => {
    const options = { format: (format: Scrformat) => void (format.mmd!.latexHeader = 'x') };
    expect((await compiledFor('mmd', options)).said).toEqual([]);
  });

  it('says that it wrote Markdown, and which settings it leaves to the tool that makes the file', async () => {
    expect((await compiledFor('mmd-odt')).said).toEqual([
      'The compile writes Markdown for MultiMarkdown > OpenOffice (.odt). Another tool, such as MultiMarkdown, makes the final file from it.',
    ]);
  });

  it('names only the settings for Pandoc that the project or the format sets', async () => {
    const { ebook } = (await newFormat(await project(['mmd']), 'New')).model;
    const said = async (type: FileType, isSet: boolean) =>
      (
        await compiledFor(type, {
          compile: ({ projectSettings }) => {
            const { options, metadata } = projectSettings;
            options.ebook!.toc.html.generate = isSet;
            if (isSet) {
              options.ebook!.cover.imageDocument.source = 'IMAGE';
              options.kept = kept(
                { name: 'SavePandocSourceFiles', content: 'Yes' },
                { name: 'PandocShiftHeaderLevelsBy', content: '1' },
              );
              projectSettings.kept = kept({ name: 'PandocEpubChapterLevel', content: '2' });
              metadata!.kept = kept({ name: 'Subjects', content: 'Stage magic' });
            } else {
              options.kept = kept(
                { name: 'SavePandocSourceFiles', content: 'No' },
                { name: 'PandocShiftHeaderLevelsBy', content: '0' },
              );
            }
          },
          format: (format) => {
            format.ebook = structuredClone(ebook)!;
            if (isSet) {
              format.ebook.pandocSettings.kept = kept({ name: 'CSS', content: 'p {}' });
            }
          },
        })
      ).said[0]!.split(' makes the final file from it.')[1];
    expect(await said('pandoc-epub', false)).toBe('');
    expect(await said('pandoc-docx', false)).toBe('');
    expect(await said('pandoc-epub', true)).toBe(
      ' The compile leaves these settings to that tool: the cover (Cover tab), the contents page (Table of Contents tab), the properties of the ebook (Metadata tab), Shift headings by (General Options tab), Split chapters at level (General Options tab), Save source files in a folder with exported file (General Options tab), Custom CSS (Pandoc ePub Options).',
    );
    expect(await said('pandoc-docx', true)).toBe(
      ' The compile leaves these settings to that tool: the contents page (Table of Contents tab), Shift headings by (General Options tab), Save source files in a folder with exported file (General Options tab).',
    );
    expect(await said('pandoc-docbook', true)).toBe(
      ' The compile leaves these settings to that tool: Shift headings by (General Options tab), Save source files in a folder with exported file (General Options tab).',
    );
  });

  it.each(LATEX)('names each LaTeX option that %s leaves out', async (type) => {
    const said = async (latexDocumentClass: string) => {
      const compiled = await compiledFor(type, {
        format: (format) =>
          void Object.assign(format.mmd!, {
            latexDocumentClass,
            latexHeader: 'h',
            latexBeginDocument: 'b',
            latexFooter: 'f',
          }),
      });
      return compiled.said.slice(1).map((message) => message.split('”')[0]);
    };
    expect(await said('Memoir')).toEqual(['“LaTeX document class']);
    expect(await said('Custom')).toEqual([
      '“LaTeX document class',
      '“LaTeX Header',
      '“LaTeX Begin Document',
      '“LaTeX Footer',
    ]);
    expect(await said('None')).toEqual([]);
  });

  it('names no LaTeX option of a format with no Markdown settings', async () => {
    const { said } = await compiledFor('mmd-latex', {
      format: (format) => {
        delete format.mmd;
      },
    });
    expect(said).toEqual([expect.stringContaining('The compile writes Markdown for')]);
  });
});

describe('the front matter of a file type', () => {
  it('is the one that the format locks to the type, else the default', async () => {
    expect([
      await frontFor('mmd'),
      await frontFor('mmd-latex'),
      await frontFor('mmd-html'),
    ]).toEqual(['ALL', 'TEX', 'ALL']);
  });
});

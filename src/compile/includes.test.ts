import * as path from 'pathe';
import { describe, expect, it } from 'vite-plus/test';
import { annotation, codeSpan, footnote, link, PARA, table } from '../../test/rtf-builder.ts';
import { compileOn, PICTURE, pictureAt } from '../../test/setting-trial.ts';
import type { Setup } from '../../test/setting-trial.ts';
import type { Scrformat } from './scrformat.ts';
import { field, fixtureFiles, fixtureProject, STYLES } from '../../test/fixture.ts';
import { openInMemory } from '../project/project.ts';
import { readModel } from '../project/model.ts';
import { imagesRead } from './compile.ts';

/** A document beside the Draft folder, called Aside. */
const aside = (text: string): Setup => ({
  topLevel: [{ id: 'ASIDE', title: 'Aside', text, section: 'T-HEADING' }],
});

/** Changes the layout of the trial's document, and not that of Aside. */
const layout = (change: (layout: Scrformat['sectionLayouts'][number]) => void): Setup => ({
  format: ({ sectionLayouts }) => {
    change(sectionLayouts.find(({ name }) => name === 'Text Section')!);
  },
});

/** A layout for the trial's document with this prefix before its title. */
const prefixed = (text: string): Setup =>
  layout((own) => {
    own.titles = { prefix: { text } };
  });

const LINKED = link('scrivlnk://ASIDE', '<$include>');

/** The binder ID of the trial's document. */
const ITEM = 'A';

describe('an include in the text', () => {
  it('fills the placeholders of the document as that document has them', async () => {
    const text = `<$title>: ${LINKED}, <$include:Aside>, <$title>`;
    const setup = { ...aside(`<$title>${footnote('of <$title>')}`), text };
    const compiled = (await compileOn(setup)).text;
    expect(compiled).toContain('First: Aside[^cf1], Aside[^cf2], First');
    expect(compiled).toContain('[^cf1]: of Aside');
  });

  it('fills a placeholder that a replacement writes there as that document has it', async () => {
    const { text } = await compileOn({
      ...aside('NAME'),
      text: 'NAME: <$include:Aside>',
      format: (format) => {
        format.replacements = [{ replace: 'NAME', with: '<$title>', caseSensitive: true }];
      },
    });
    expect(text).toContain('First: Aside');
  });

  it('numbers it by its own level after a replacement changes the text', async () => {
    const { text } = await compileOn({
      ...aside('cat <$ahn>'),
      items: [
        {
          id: 'A',
          title: 'A',
          text: 'one <$ahn>',
          children: [{ id: 'B', title: 'B', text: 'in <$include:Aside>' }],
        },
      ],
      format: (format) => {
        format.replacements = [{ replace: 'cat', with: 'tiger' }];
      },
    });
    expect(text).toContain('one a');
    expect(text).toContain('in tiger b');
  });

  it('numbers each included text after the last one at the level of its document', async () => {
    const { text } = await compileOn({
      topLevel: [{ id: 'ASIDE', title: 'Aside', text: 'in <$ahn>' }],
      items: [
        { id: 'A', title: 'A', text: '<$ahn>' },
        { id: 'B', title: 'B', text: '<$include:Aside> <$include:Aside>' },
        { id: 'C', title: 'C', text: '<$ahn>' },
      ],
    });
    expect(text).toContain('# B\n\nin b in c');
    expect(text).toContain('# C\n\nd');
  });

  it('numbers an included text by its own placeholders, and not by those that it includes', async () => {
    const { text } = await compileOn({
      topLevel: [
        { id: 'OUTER', title: 'Outer', text: '<$hn> with <$include:Inner> <$title>' },
        { id: 'INNER', title: 'Inner', text: '<$ahn> <$title>' },
      ],
      text: '<$include:Outer>',
    });
    expect(text).toContain('1 with a Inner Outer');
  });

  it('takes the place of a link that it is all the text of', async () => {
    const text = `a ${link('https://example.com', '<$include:Aside>')} b`;
    const setup = { ...aside(`one${footnote('note')}${PARA}two`), text };
    expect((await compileOn(setup)).text).toContain('a one[^cf1]\ntwo b');
  });

  it('describes the document that a link in a table cell brings in', async () => {
    const text = table([[{ text: `x ${LINKED}` }, { text: 'b' }]]);
    expect((await compileOn({ ...aside('of <$title>'), text })).text).toContain(
      '| x of Aside | b |',
    );
  });

  it('stays as written in a table cell and in an annotation', async () => {
    const include = '<$include:Aside>';
    const text = `a ${annotation(include)}${PARA}${table([[{ text: include }, { text: 'b' }]])}`;
    const compiled = (await compileOn({ ...aside('brought in'), text })).text;
    expect(compiled).toContain(`a ${include}`);
    expect(compiled).toContain(`| ${include} | b |`);
  });

  it('keeps the table at the end of a document apart from the text after it', async () => {
    const setup = {
      ...aside(`one${PARA}${table([[{ text: 'x' }, { text: 'y' }]])}`),
      text: `a ${LINKED} b`,
    };
    const { text } = await compileOn(setup);
    expect(text).toContain('a one\n\n|');
    expect(text).toMatch(/\| x \| y \|\n[^b]*\n b/);
  });

  it('joins the text before it to the first cell of a table, and leaves out the rest of the row', async () => {
    const rows = table([
      [{ text: 'x <$title>' }, { text: 'gone' }],
      [{ text: 'y' }, { text: 'z <$title>' }],
    ]);
    const { text } = await compileOn({ ...aside(rows), text: `a ${LINKED}` });
    expect(text).toContain('a x Aside\n\n|');
    expect(text).toContain('| y | z Aside |');
    expect(text).not.toContain('gone');
  });

  it('warns of the rest of a row that it leaves out, with both documents', async () => {
    const rows = table([[{ text: 'x' }, { text: `gone${footnote('note')}` }]]);
    const { warnings } = await compileOn({ ...aside(rows), text: `a ${LINKED}` });
    expect(warnings).toEqual([
      expect.objectContaining({
        item: ITEM,
        message: expect.stringContaining('in the include of "Aside", in "First".'),
      }),
    ]);
  });

  it('names a document with no title in the warning by its text', async () => {
    const setup = {
      topLevel: [{ id: 'ASIDE', text: table([[{ text: 'x' }, { text: 'gone' }]]) }],
      text: `a ${LINKED}`,
    };
    const { warnings } = await compileOn(setup);
    expect(warnings[0]!.message).toContain('in the include of "x"');
  });

  it('warns with the name of a file whose first line includes the table', async () => {
    const { warnings } = await compileOn({
      ...aside(table([[{ text: 'x' }, { text: 'gone' }]])),
      files: { 'aside.txt': '<$include:Aside>' },
      text: 'a <$include:Fixture.scriv/aside.txt>',
    });
    expect(warnings[0]!.message).toContain('in the include of "Fixture.scriv/aside.txt"');
  });

  it('warns of nothing where the rest of the row is empty', async () => {
    const rows = table([
      [{ text: 'x' }, { text: ' ' }],
      [{ text: 'y' }, { text: 'z' }],
    ]);
    expect((await compileOn({ ...aside(rows), text: `a ${LINKED}` })).warnings).toEqual([]);
  });

  it.each([
    ['a style', `<$Scr_Ps::0>${LINKED}<!$Scr_Ps::0>`],
    ['spaces', ` ${LINKED}`],
    ['an include of a document with no text', `<$include:Empty>${LINKED}`],
  ])('keeps the whole row where only %s is before it', async (_, text) => {
    const rows = table([[{ text: 'x' }, { text: 'kept' }]]);
    const compiled = await compileOn({
      topLevel: [
        { id: 'ASIDE', title: 'Aside', text: rows },
        { id: 'EMPTY', title: 'Empty', text: '' },
      ],
      item: { styles: [STYLES.blockQuote] },
      text,
    });
    expect(compiled.text).toMatch(/^\| x \| kept \|$/m);
    expect(compiled.warnings).toEqual([]);
  });

  it('brings in a table with no text before it as it is', async () => {
    const setup = { ...aside(table([[{ text: 'x' }, { text: 'y' }]])), text: `${LINKED} b` };
    const { text } = await compileOn(setup);
    expect(text).toContain('| x | y |');
    expect(text).toMatch(/\n b$/);
  });
});

describe('an include in a layout, or by a name that another placeholder gives', () => {
  it('brings in the section of a document, with its heading, which describes that document', async () => {
    const setup = { ...aside('from <$title>'), ...prefixed('<$include:Aside>: '), text: 'one' };
    expect((await compileOn(setup)).text).toContain('# # Aside\n\nfrom Aside: First\n\none');
  });

  it('brings one in before the title, after it and after the text, with the notes in that order', async () => {
    const parts = layout((own) => {
      own.titles = { prefix: { text: '<$include:Aside> ' }, suffix: { text: ' <$include:Aside>' } };
      own.prefix = { document: field('<$include:Aside>') };
      own.suffix = { document: field(' <$include:Aside>') };
    });
    const setup = {
      ...aside(`x${footnote('of <$title>')}`),
      ...parts,
      text: `one${footnote('own')}`,
    };
    const { text } = await compileOn(setup);
    expect(text.match(/\[\^cf\d\](?!:)/g)).toEqual([1, 2, 3, 4, 5].map((at) => `[^cf${at}]`));
    expect(text).toContain('one[^cf4] # Aside');
    expect(text).toContain('[^cf4]: own');
    expect(text).toContain('[^cf5]: of Aside');
  });

  it('counts the notes of a prefix after the title behind those of the title', async () => {
    const parts = layout((own) => {
      own.titles = { prefix: { text: '<$include:Aside> ' } };
      own.prefix = { afterTitle: true, document: field('<$include:Aside>\\\n') };
    });
    const { text } = await compileOn({
      ...aside(`x${footnote('note')}`),
      ...parts,
      text: `one${footnote('own')}`,
    });
    expect(text.match(/\[\^cf\d\](?!:)/g)).toEqual(['[^cf1]', '[^cf2]', '[^cf3]']);
  });

  it('labels each copy of a heading, and a link goes to the document itself', async () => {
    const { text } = await compileOn({
      items: [
        { id: 'ASIDE', title: 'Aside', text: 'x', section: 'T-HEADING' },
        { id: 'A', title: 'A', text: 'one' },
        { id: 'B', title: 'B', text: `two, see ${link('scrivlnk://ASIDE', 'that')}` },
      ],
      ...prefixed('<$include:Aside> '),
      compile: ({ projectSettings: { options } }) => void (options.convertLinksToMmd = true),
    });
    expect(text).toContain('# Aside\n\nx');
    expect(text).toContain('see [that][Aside]');
    expect(text).toContain('# # Aside [ref1]\n\nx A');
    expect(text).toContain('# # Aside [ref2]\n\nx B');
  });

  it('gives no label to a copy whose layout writes no title', async () => {
    const { text } = await compileOn({
      ...aside('x'),
      format: ({ sectionLayouts: [heading, own] }) => {
        heading!.include = { text: true };
        own!.titles = { prefix: { text: '<$include:Aside> ' } };
      },
      text: 'one',
    });
    expect(text).toContain('# x First\n\none');
  });

  it('gives no label to a copy with a prefix before its hashes', async () => {
    const { text } = await compileOn({
      ...aside('x'),
      format: ({ sectionLayouts: [heading, own] }) => {
        heading!.titles = { prefix: { text: 'Above\n', hashesInside: true } };
        own!.titles = { prefix: { text: '<$include:Aside> ' } };
      },
      compile: ({ projectSettings: { options } }) => void (options.convertLinksToMmd = true),
      text: 'one',
    });
    expect(text).toContain('Above\n# Aside\n\nx First');
  });

  it('uses the layout that the folder of the document gives it', async () => {
    const { text } = await compileOn({
      topLevel: [
        {
          id: 'NOTES',
          title: 'Notes',
          type: 'Folder',
          childSection: 'T-HEADING',
          children: [{ id: 'ASIDE', title: 'Aside', text: 'x' }],
        },
      ],
      ...prefixed('<$include:Aside> '),
      text: 'one',
    });
    expect(text).toContain('# Aside\n\nx First\n\none');
  });

  it('uses the layout of the document that it brings in, with what that one includes', async () => {
    const { text } = await compileOn({
      topLevel: [
        { id: 'ASIDE', title: 'Aside', text: 'x', section: 'T-HEADING' },
        { id: 'INNER', title: 'Inner', text: 'in', section: 'T-THIRD' },
      ],
      scrivx: ({ sectionTypes }) => {
        sectionTypes.definitions.push({ id: 'T-THIRD', name: 'Third' });
      },
      format: ({ sectionLayouts: [heading, own] }) => {
        heading!.titles = { prefix: { text: '<$include:Inner> ' } };
        own!.titles = { prefix: { text: '<$include:Aside> ' } };
      },
      text: 'one',
    });
    expect(text).toContain('in Aside\n\nx First\n\none');
  });

  it('leaves an include in the text whose name another placeholder gives, with the name in it', async () => {
    const setup = { ...aside('brought in'), item: { synopsis: 'Aside' } };
    expect((await compileOn({ ...setup, text: 'a <$include:<$synopsis>> b' })).text).toContain(
      'a <$include:Aside> b',
    );
  });

  it('stays as written in a title and in the metadata, and is told', async () => {
    const { text, leftAsWritten } = await compileOn({
      ...aside('brought in'),
      item: { title: '<$include:Aside>' },
      format: (format) => void (format.mmd!.metadata = [{ key: 'K', value: '<$include:Aside>' }]),
    });
    expect(text).toContain('K: <$include:Aside>');
    expect(text).not.toContain('brought in');
    expect(leftAsWritten).toEqual(['<$include:Aside>', '<$include:Aside>']);
  });

  it('stops on a document or a file that includes itself', async () => {
    await expect(compileOn({ ...prefixed('<$include:First>'), text: 'one' })).rejects.toThrow(
      'a document that includes itself',
    );
    const files = { 'a.txt': '<$include:Fixture.scriv/a.txt>' };
    const setup = { files, ...prefixed('<$include:Fixture.scriv/a.txt>'), text: 'one' };
    await expect(compileOn(setup)).rejects.toThrow('a document that includes itself');
  });

  it('stops in a suffix placed after the subdocuments', async () => {
    const late = layout((own) => {
      own.suffix = { afterSubdocs: true, document: field('<$include:Aside>') };
    });
    await expect(compileOn({ ...aside('x'), ...late, text: 'one' })).rejects.toThrow(
      'an include in the suffix that section layout "Text Section" places after the subdocuments',
    );
  });

  it('stops where the layout of the document has a suffix after the subdocuments', async () => {
    const setup: Setup = {
      ...aside('x'),
      format: ({ sectionLayouts }) => {
        for (const own of sectionLayouts) {
          if (own.name === 'Text Section') {
            own.titles = { prefix: { text: '<$include:Aside>' } };
          } else {
            own.suffix = { afterSubdocs: true, document: field('gone words') };
          }
        }
      },
      text: 'one',
    };
    await expect(compileOn(setup)).rejects.toThrow(
      /an include of "Aside", whose section layout ".+" places its suffix after the subdocuments/,
    );
  });

  it('brings in the text of a file, with the section of a document that the file includes', async () => {
    const files = { 'a.txt': 'far\n<$include:Aside>' };
    const setup = { files, ...aside('x'), ...prefixed('<$include:Fixture.scriv/a.txt> ') };
    const { text } = await compileOn({ ...setup, text: 'one' });
    expect(text).toContain('# far\n# Aside\n\nx First\n\none');
  });

  it('stays as written in a layout where nothing has its name, and is told', async () => {
    const setup = { ...prefixed('<$include:gone.txt> <$include:PIC> '), text: 'one' };
    const { text, leftAsWritten, warnings } = await compileOn({
      ...setup,
      topLevel: [{ title: 'PIC', type: 'PDF', file: { extension: 'pdf', content: 'x' } }],
    });
    expect(text).toContain('# <$include:gone.txt> <$include:PIC> First');
    expect(leftAsWritten).toEqual(['<$include:gone.txt>', '<$include:PIC>']);
    expect(warnings.filter(({ missingText }) => missingText)).toHaveLength(1);
  });

  it.each(['<$img:gone.png>', String.raw`\{$SCRImageLink[]=gone.png\}`])(
    'names the included document for its missing image %s',
    async (image) => {
      const setup = { ...prefixed('<$include:Aside>'), text: 'one' };
      const { warnings } = await compileOn({ ...aside(image), ...setup });
      expect(warnings).toEqual([
        expect.objectContaining({
          item: 'ASIDE',
          message: expect.stringContaining('The compile found no image "gone.png"'),
        }),
      ]);
    },
  );
});

describe('an include in an annotation', () => {
  it('puts the text of the document in its place', async () => {
    const setup = { ...aside('brought in'), text: `a ${annotation(`see ${LINKED}`)}` };
    expect((await compileOn(setup)).text).toContain('see brought in');
  });

  it('fills the placeholders of the document as that document has them', async () => {
    const setup = { ...aside('of <$title>'), text: `a ${annotation(`see ${LINKED} in <$title>`)}` };
    expect((await compileOn(setup)).text).toContain('see of Aside in First');
  });

  it('numbers the included text by the place of the include', async () => {
    const text = `<$n> ${annotation(`see ${LINKED}`)} <$n>`;
    expect((await compileOn({ ...aside('item <$n>'), text })).text).toContain('1 see item 2 3');
  });

  it('keeps an image of the document, with its definition and its file', async () => {
    const setup = { ...aside(`see ${pictureAt(8)}`), text: `a ${annotation(LINKED)}` };
    const { text } = await compileOn(setup);
    const label = /see !\[\]\[(.+?)\]/.exec(text)?.[1];
    expect(label).toBeDefined();
    expect(text).toContain(`[${label}]: ${label}.png`);
  });

  it('is in the character style around it, with the text after it', async () => {
    const setup = {
      ...aside('in it'),
      item: { styles: [STYLES.codeSpan] },
      text: codeSpan(0, `a ${annotation(`see ${LINKED} so`)} b`),
    };
    expect((await compileOn(setup)).text).toContain('`a see in it so b`');
  });

  it('writes the space at the end of an annotation after the backtick of its code span', async () => {
    const setup = {
      ...aside('in it'),
      item: { styles: [STYLES.codeSpan] },
      text: `${codeSpan(0, `a ${annotation(`${LINKED} so `)}`)}b`,
    };
    expect((await compileOn(setup)).text).toContain('`a in it so` b');
  });

  it('describes the linked document by a placeholder in the document that it includes', async () => {
    const own = `at ${link('scrivlnk://OTHER', '<$title>')}`;
    const { text } = await compileOn({
      topLevel: [
        { id: 'ASIDE', title: 'Aside', text: own },
        { id: 'OTHER', title: 'Other', text: 'x' },
      ],
      text: `a ${annotation(LINKED)}`,
    });
    expect(text).toContain('a at Other');
  });

  it("goes to the linked document by a link of the annotation's own", async () => {
    const own = `to ${link('scrivlnk://B', 'it')} of ${link('scrivlnk://B', '<$title>')}`;
    const { text } = await compileOn({
      items: [
        { id: 'A', title: 'First', text: `a ${annotation(own)}` },
        { id: 'B', title: 'Second', text: 'x' },
      ],
      compile: ({ projectSettings: { options } }) => {
        options.convertLinksToMmd = true;
        options.removeHyperlinks = false;
      },
    });
    expect(text).toContain('a to [it][Second] of Second\n');
  });

  it('leaves nothing of an annotation in a style that deletes its text', async () => {
    const setup = {
      ...aside('in it'),
      item: { styles: [STYLES.codeSpan] },
      format: ({ styles }: Scrformat) => {
        for (const style of styles!) {
          style.deleteText = true;
        }
      },
      text: `one ${codeSpan(0, annotation(`see ${LINKED}`))}two`,
    };
    expect((await compileOn(setup)).text).not.toContain('see');
  });

  it.each([
    ['an annotation', annotation(LINKED)],
    ['a footnote', footnote(LINKED)],
    ['a table cell', table([[{ text: LINKED }, { text: 'b' }]])],
  ])('stops on a document with text and then a table, in %s', async (_, text) => {
    const rows = table([[{ text: 'lost' }, { text: 'words' }]]);
    const setup = { ...aside(`one${PARA}${rows}`), text: `a ${PARA}${text}` };
    await expect(compileOn(setup)).rejects.toThrow('that includes');
  });

  it('stops on more than one paragraph', async () => {
    const setup = { ...aside(`one${PARA}two`), text: `a ${annotation(LINKED)}` };
    await expect(compileOn(setup)).rejects.toThrow('an annotation that includes more than one');
  });

  it('stops on a document with a footnote', async () => {
    const setup = { ...aside(`one${footnote('note')}`), text: `a ${annotation(LINKED)}` };
    await expect(compileOn(setup)).rejects.toThrow('includes a document with a footnote');
  });
});

/** The warning of an included text file that is not there, as written and as looked for. */
const gone = (written: string, file: string, item: string, title: string) => ({
  message: `The compile found no text file "${written}", named in "${title}", so the include stays as written. Add the file, or correct its path.`,
  item,
  missingText: { path: written, file },
});

describe('an include of a file on the disk', () => {
  it('puts the text of the file in a footnote', async () => {
    const files = { 'aside.txt': 'from a file' };
    const text = `one${footnote('see <$include:Fixture.scriv/aside.txt>')}`;
    expect((await compileOn({ files, text })).text).toContain('[^cf1]: see from a file');
  });

  const RTF = String.raw`{\rtf1\ansi one {\b bold} <$title> \{\\Scrv_fn=note\\end_Scrv_fn\}\par two {\field{\*\fldinst{HYPERLINK "https://example.com"}}{\fldrslt linked}}}`;

  it('takes in the lines of a plain text file, with their placeholders filled', async () => {
    const setup: Setup = {
      files: { 'aside.txt': 'one of <$title>\n\ntwo' },
      text: 'a <$include:Fixture.scriv/aside.txt> b',
    };
    expect((await compileOn(setup)).text).toContain('a one of First\n\ntwo b');
  });

  it('takes in the text alone of an RTF file', async () => {
    const setup: Setup = {
      files: { 'aside.rtf': RTF },
      text: '<$include:Fixture.scriv/aside.rtf>',
    };
    const { text } = await compileOn(setup);
    expect(text).toMatch(/one bold First.*\ntwo linked/);
    expect(text).not.toContain('note');
  });

  const NOTED = '\\{\\\\Scrv_fn=note\\\\end_Scrv_fn\\}';
  const REMARKED =
    '\\{\\\\Scrv_annot \\\\color=\\{\\\\R=1\\\\G=0\\\\B=0\\}\\\\text=note\\\\end_Scrv_annot\\}';

  it.each([
    ['a footnote', NOTED],
    [
      'a footnote in a link',
      `{\\field{\\*\\fldinst{HYPERLINK "https://example.com"}}{\\fldrslt ${NOTED}}}`,
    ],
    ['an annotation', REMARKED],
    ['a footnote of another word processor', '{\\footnote note}'],
    ['a comment of another word processor', '{\\*\\annotation note}'],
    ['a footnote in a group', '{\\b x{\\footnote note}}'],
    ['an embedded image', PICTURE],
    ['a linked image', '\\{$SCRImageLink[]=chart.png\\}'],
  ])('warns with the name of an RTF file that holds %s', async (_, held) => {
    const files = { 'aside.rtf': `{\\rtf1\\ansi one ${held}}` };
    const { warnings } = await compileOn({ files, text: '<$include:Fixture.scriv/aside.rtf>' });
    expect(warnings).toEqual([
      expect.objectContaining({
        item: ITEM,
        message: expect.stringContaining('in the file "Fixture.scriv/aside.rtf", in "First".'),
      }),
    ]);
  });

  it('warns of a footnote in an RTF file that a layout includes, with the section', async () => {
    const files = { 'aside.rtf': `{\\rtf1\\ansi one ${NOTED}}` };
    const setup = { files, ...prefixed('<$include:Fixture.scriv/aside.rtf> '), text: 'one' };
    const { warnings } = await compileOn(setup);
    expect(warnings).toEqual([
      expect.objectContaining({
        item: ITEM,
        message: expect.stringContaining('in the file "Fixture.scriv/aside.rtf", in "First".'),
      }),
    ]);
  });

  it('warns of nothing for an RTF file with text alone', async () => {
    const files = { 'aside.rtf': '{\\rtf1\\ansi one {\\b two}}' };
    const { warnings } = await compileOn({ files, text: '<$include:Fixture.scriv/aside.rtf>' });
    expect(warnings).toEqual([]);
  });

  it('takes a file into the prefix of a layout', async () => {
    const setup: Setup = {
      files: { 'aside.txt': 'Part' },
      ...prefixed('<$include:Fixture.scriv/aside.txt> '),
      text: 'one',
    };
    expect((await compileOn(setup)).text).toContain('# Part First');
  });

  it('leaves a link to a file as it is', async () => {
    const setup: Setup = {
      files: { 'aside.txt': 'brought in' },
      text: link('file:///Fixture.scriv/aside.txt', '<$include>'),
    };
    const { text, leftAsWritten } = await compileOn(setup);
    expect(text).toMatch(/<\$include>$/);
    expect(leftAsWritten).toEqual(['<$include>']);
  });

  it('leaves as written a file that is not there, a folder and a file of another kind', async () => {
    const text = `<$include:/made/up/gone.txt> <$include:Fixture.scriv/a.md> ${link('https://example.com', '<$include>')}`;
    const { leftAsWritten } = await compileOn({ files: { 'a.md': 'x' }, text });
    expect(leftAsWritten).toEqual([
      '<$include:/made/up/gone.txt>',
      '<$include:Fixture.scriv/a.md>',
      '<$include>',
    ]);
  });

  it('leaves as written an address that is no file, and warns of nothing', async () => {
    const text = '<$include:https://example.com/aside.txt>';
    const { leftAsWritten, warnings } = await compileOn({ text });
    expect(leftAsWritten).toEqual([text]);
    expect(warnings).toEqual([]);
  });

  it('warns of a file that is not there, with the item whose text names it', async () => {
    const text = `<$include:/made/up/gone.txt> <$include:/made/up/gone.txt> ${LINKED}`;
    const { warnings } = await compileOn({ ...aside('<$include:/made/up/aside.txt>'), text });
    const missing = warnings.filter((warning) => warning.missingText !== undefined);
    expect(missing).toEqual([
      gone('/made/up/gone.txt', '/made/up/gone.txt', ITEM, 'First'),
      gone('/made/up/aside.txt', '/made/up/aside.txt', 'ASIDE', 'Aside'),
    ]);
  });

  it('warns of a file in a layout that is not there, with the item of the section', async () => {
    const { warnings } = await compileOn({
      ...prefixed('<$include:/made/up/gone.txt> '),
      text: 'one',
    });
    const missing = warnings.filter((warning) => warning.missingText);
    expect(missing.map(({ item }) => item)).toContain(ITEM);
    expect(missing.every(({ missingText }) => missingText!.file === '/made/up/gone.txt')).toBe(
      true,
    );
  });

  it('names the files that a file inside the project includes', async () => {
    const { dir, files } = fixtureFiles({
      items: [{ id: 'A', title: 'A', text: 'one' }],
      format: prefixed('<$include:Fixture.scriv/aside.txt>').format,
    });
    const nested = new TextEncoder().encode('<$include:/made/up/deep.txt>');
    await files.writeAll([[path.join(dir, 'aside.txt'), nested]]);
    const project = await openInMemory(dir, files);
    expect(await imagesRead(await readModel(project))).toEqual(['/made/up/deep.txt']);
  });

  it('names the file among those that the compile reads outside the project', async () => {
    const text = '<$include:/made/up/aside.txt> <$include:/made/up/an aside.txt>';
    const model = await readModel(await fixtureProject({ items: [{ id: 'A', title: 'A', text }] }));
    expect(await imagesRead(model)).toEqual(['/made/up/aside.txt', '/made/up/an aside.txt']);
  });
});

describe('the size of an image placeholder', () => {
  const picture: Setup = {
    topLevel: [
      { id: 'PIC', type: 'Other', title: 'Pic', file: { extension: 'png', content: 'bytes' } },
    ],
  };
  const compiled = async (text: string) => (await compileOn({ ...picture, text })).text;

  it('goes in the definition of the image, without the width in an ebook', async () => {
    const text = await compiled('<$img:Pic;w=400;h=200;ebook=50%>');
    expect(text).toContain('![][Pic]');
    expect(text).toMatch(/\[Pic\]: \S+\.png width=400px height=200px/);
    expect(await compiled('<$img:Pic;ebook=50%>')).toContain('![Pic.png](Pic.png)');
  });

  it('gives no text to a placeholder that holds an image as its argument', async () => {
    expect(await compiled('a<$custom:<$img:Pic>>b')).toContain('\n\nab');
  });

  it.each([
    'w=wide;h=200',
    'wide',
    // A percent of what is unknown: only an ebook takes one.
    'w=50%',
    'h=50%',
    'w=50%;h=200',
    'w=400;h=50%',
    // An image that nobody sees.
    'w=0',
    'h=0',
    'w=400;h=00',
  ])('stops on %s', async (size) => {
    await expect(compiled(`<$img:Pic;${size}>`)).rejects.toThrow(
      `the size of <$img:Pic;${size}> in "First" (A). Give the width and the height in whole points above 0, such as ;w=400;h=200`,
    );
  });

  it('writes one image in two sizes, and in its own', async () => {
    const text = await compiled('<$img:Pic> <$img:Pic;w=4;h=2> <$img:Pic;w=8;h=4>');
    expect(text).toContain('![Pic.png](Pic.png) ![][Pic] ![][Pic-1]');
    expect(text).toMatch(
      /\[Pic\]: Pic\.png width=4px height=2px\n\n\[Pic-1\]: Pic\.png width=8px height=4px$/,
    );
  });
});

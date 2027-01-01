import { describe, expect, it } from 'vite-plus/test';
import { compile, include, LINKS, linkTo } from '../../test/compile-project.ts';
import { field, fixtureProject } from '../../test/fixture.ts';
import { formatOf, opened } from '../../test/format-design-project.ts';
import {
  BULLETS,
  changed,
  converting,
  ITEMS,
  NUMBERS,
  own,
  ownStyle,
  prefixed,
  suffixed,
  TABLE,
  written,
} from '../../test/layout-text.ts';
import { roundTrip } from '../../test/round-trip.ts';
import { annotation, footnote, link, PARA, PLAIN } from '../../test/rtf-builder.ts';
import { inParagraphStyle, inStyle, PICTURE, pictureAt } from '../../test/setting-trial.ts';
import { layoutPatterns, usedLayouts } from '../markdown/classify-layouts.ts';
import { layoutFit } from '../markdown/layout-fit.ts';
import { readModel } from '../project/model.ts';
import { newUnread } from '../xml/xml-codec.ts';
import { parseXml } from '../xml/xml.ts';
import { writeFormat } from './compile-format.ts';
import { readFormatDesign } from './format-design.ts';
import type { FormatDesign, LayoutDesign } from './format-design.ts';
import { setFormatDesign } from './format-edit.ts';
import { duplicateLayoutDesign } from './new-layout-design.ts';
import { scrformat } from './scrformat.ts';

/** A project and its format, whose text layout has a prefix with a style and a list. */
async function held() {
  const { project } = await opened();
  const found = await formatOf(project);
  const document = own(`${inStyle('red')}${PARA}${BULLETS}${PLAIN}`, ['F-MARKED']);
  found.model.sectionLayouts[1]!.prefix = { document };
  return { project, found };
}

/** A design with a change to its text layout. */
const textLayout = (design: FormatDesign, change: Partial<LayoutDesign>) => ({
  ...design,
  layouts: design.layouts.map((layout) =>
    layout.id === 'L-TEXT' ? { ...layout, ...change } : layout,
  ),
});

describe('a section prefix', () => {
  it('keeps the markers of its lists, with an empty line after them', async () => {
    expect(await written(prefixed(`See:${PARA}${BULLETS}${PLAIN}`))).toBe(
      'See:\n\n* red\n    * blue\n\n# Alpha\n\nOne\n\nSee:\n\n* red\n    * blue\n\n# Beta\n\nTwo',
    );
    expect(await written(prefixed(`${NUMBERS}${PLAIN}${PARA}`))).toContain(
      '1. red\n2. blue\n\n# Alpha\n\nOne',
    );
  });

  it('keeps the cells of its tables, whose placeholders the compile fills', async () => {
    expect(await written(prefixed(`${TABLE}${PLAIN}`))).toContain(
      '| a | b |\n| :----- | :----- |\n| Alpha | d |\n\n# Alpha\n\nOne',
    );
  });

  it('keeps its links, as the compile converts links', async () => {
    const web = prefixed(`${link('https://example.com', 'here')} <$title>${PARA}`);
    expect(await written(web)).toContain('here Alpha\n# Alpha');
    expect(await written(web, { compile: LINKS })).toContain(
      '[here](https://example.com) Alpha\n# Alpha',
    );
    expect(await written(prefixed(`${linkTo('B', 'on')}${PARA}`), { compile: LINKS })).toContain(
      '[on](#beta)\n# Alpha',
    );
  });

  it('brings in the text of the document that its link includes', async () => {
    const items = [...ITEMS, { id: 'C', title: 'Gamma', text: 'brought in', include: false }];
    const format = prefixed(`${include('C')}${PARA}`);
    expect(await compile({ items, format })).toContain('brought in\n# Alpha');
  });

  it('keeps its picture, with a label of its own in each section where it has a size', async () => {
    expect(await written(prefixed(`${PICTURE}${PARA}`))).toContain(
      '![shot.png](shot.png)\n# Alpha',
    );
    const output = await written(prefixed(`${pictureAt(8)}${PARA}`));
    expect(output).toContain('![][shot]\n# Alpha');
    expect(output).toContain('![][shot-1]\n# Beta');
    expect(output).toContain(
      '[shot]: shot.png {width=8 height=8}\n\n[shot-1]: shot.png {width=8 height=8}',
    );
  });

  it('says which linked image is not there', async () => {
    const image = String.raw`\{$SCRImageLink[w:10;h:10]=gone.png\}`;
    expect(await written(prefixed(`${image}${PARA}`))).toContain('MISSING_IMAGE:gone.png');
  });

  it('takes the options of its styles, but not the text that they write', async () => {
    expect(await written(ownStyle({}))).toContain('red blue\n# Alpha');
    expect(await written(ownStyle({ deleteText: true }))).toContain(' blue\n# Alpha');
    expect(await written(prefixed(`${inStyle('red')}${PARA}`, ['F-GONE']))).toContain(
      'red\n# Alpha',
    );
  });

  it('writes no marks for the bold that a style gives its runs', async () => {
    const format = changed((layout, { styles }) => {
      const rtf = `${inStyle('red')} or ${inStyle('blue')}${PARA}`;
      layout.prefix = { document: own(rtf, ['F-BOLD']) };
      styles!.push({ name: 'Bold', id: 'F-BOLD', type: 'Char', format: field(String.raw`{\b x}`) });
    });
    expect(await written(format)).toContain('red or blue\n# Alpha');
    expect(await written(format, { compile: converting })).toContain('red or blue\n# Alpha');
  });

  it('is plain text with the conversion of rich text on, a list with its marks as Scrivener shows them', async () => {
    const rtf = String.raw`a {\b loud}${PARA}{\i b}${PARA}${BULLETS}${PLAIN}`;
    expect(await written(prefixed(rtf), { compile: converting })).toContain(
      'a loud\nb\n\t-\tred\n\t-\tblue\n# Alpha',
    );
  });

  it('keeps its list where the compile converts none, as text in no list', async () => {
    const compiled = await written(prefixed(`${BULLETS}${PLAIN}`), {
      compile: (settings) =>
        void (settings.projectSettings.options.convertTablesAndListsToMmd = false),
    });
    expect(compiled).toContain('\t-\tred\n');
  });

  it.each([
    ['footnote', footnote('note'), 'prefix'],
    ['annotation', annotation('remark'), 'prefix'],
    ['comment', link('scrivcmt://X', 'word'), 'prefix'],
    ['style with no ID', inStyle('red'), 'prefix-style'],
  ])('stops on a %s', async (kind, rtf) => {
    await expect(written(prefixed(`${rtf}${PARA}`))).rejects.toThrow(
      `a section layout prefix or suffix with a ${kind}.`,
    );
  });
});

describe('a section suffix', () => {
  it('keeps its lists and tables, with an empty line before them', async () => {
    expect(await written(suffixed(`${PARA}${BULLETS}${PLAIN}`))).toContain(
      '# Alpha\n\nOne\n\n* red\n    * blue\n',
    );
    expect(await written(suffixed(`${PARA}${PARA}${TABLE}`))).toContain(
      'One\n\n| a | b |\n| :----- | :----- |\n| Alpha | d |',
    );
  });

  it('takes a paragraph style, with none of its own text', async () => {
    expect(await written(suffixed(`${PARA}${inParagraphStyle('end')}`, ['F-MARKED']))).toContain(
      'One\nend',
    );
  });

  it('runs a list with no paragraph break before it into the text, but where it is alone', async () => {
    expect(await written(suffixed(`${BULLETS}${PLAIN}`))).toContain('One\t-\tred\n\n    * blue\n');
    const alone = changed((layout) => {
      layout.include = {};
      layout.suffix = { document: own(`${BULLETS}${PLAIN}`) };
    });
    expect(await written(alone)).toContain('* red\n    * blue\n');
  });

  it('stops on a table with no paragraph break before it, and on a list after the subdocuments', async () => {
    await expect(written(suffixed(TABLE))).rejects.toThrow(
      'a table at the start of the suffix of section layout "Text Section", with no paragraph break before it',
    );
    const late = changed((layout) => {
      layout.suffix = { afterSubdocs: true, document: own(`${BULLETS}${PLAIN}`) };
    });
    await expect(written(late)).rejects.toThrow(
      'a list at the start of the suffix of section layout "Text Section", with no paragraph break before it',
    );
  });

  it('keeps its links and lists after the subdocuments', async () => {
    const format = changed((layout) => {
      layout.suffix = {
        afterSubdocs: true,
        document: own(`${PARA}${linkTo('B', 'on')}${PARA}${BULLETS}${PLAIN}`),
      };
    });
    expect(await written(format, { compile: LINKS })).toContain(
      'One\n[on](#beta)\n\n* red\n    * blue\n',
    );
  });
});

describe('two suffixes after the same subdocument', () => {
  it('are set apart where the inner one ends in a list', async () => {
    const format = changed((layout) => {
      layout.suffix = { afterSubdocs: true, document: own(`${PARA}${BULLETS}${PLAIN}`) };
    });
    const items = [{ ...ITEMS[0]!, children: [ITEMS[1]!] }];
    expect(await compile({ items, format })).toBe(
      '# Alpha\n\nOne\n\n## Beta\n\nTwo\n\n* red\n    * blue\n\n\n* red\n    * blue\n',
    );
  });
});

describe('a change to a file with a list, a table and a link of the layout', () => {
  const around = changed((layout) => {
    layout.prefix = { document: own(`${BULLETS}${PLAIN}`) };
    layout.suffix = {
      document: own(`${PARA}${TABLE}${PLAIN}${link('https://example.com', 'here')}`),
    };
  });
  const fixture = { format: around, compile: LINKS };

  it('comes back to the document, and leaves the layout as it is', async () => {
    const trip = await roundTrip({
      a: { text: 'One two' },
      fixture,
      change: ['One two', 'One six'],
    });
    expect(trip.text).toEqual(['One six']);
    expect(trip.reasons).toEqual([undefined]);
    expect(trip.again).toBe(trip.file);
  });

  it.each([
    ['a list', '* red', '* green'],
    ['a table', '| a | b |', '| c | b |'],
    ['a link', '[here]', '[there]'],
  ])('has a reason where it is in %s of the layout', async (_what, was, put) => {
    const trip = await roundTrip({ fixture, change: [was, put] });
    expect(trip.text).toEqual(['One']);
    expect(trip.reasons.flat().filter(Boolean)).not.toEqual([]);
  });
});

describe('the section type of a file', () => {
  it('is one whose layout writes the list that the file has', async () => {
    const project = await fixtureProject({ items: ITEMS, format: prefixed(`${BULLETS}${PLAIN}`) });
    const model = await readModel(project);
    const used = await usedLayouts(model, new Set());
    const patterns = layoutPatterns(used, model.format);
    const listed = layoutFit(patterns, '* red\n    * blue\n\n# Alpha\n\nOne').sectionTypes;
    const plain = layoutFit(patterns, '# Alpha\n\nOne').sectionTypes;
    expect(listed.filter((type) => !plain.includes(type))).toHaveLength(1);
  });
});

describe('a format with a style and a list in the text of a layout', () => {
  it('keeps the IDs of its styles in the file', async () => {
    const { found } = await held();
    const file = writeFormat(found);
    expect(file).toContain('[STYLES]F-MARKED[/STYLES]{\\rtf1');
    const again = scrformat.read(parseXml(file, scrformat.name)!, newUnread());
    expect(again.sectionLayouts[1]!.prefix!.document.styleIds).toEqual(['F-MARKED']);
  });

  it('keeps its list where a design changes only its place', async () => {
    const { project, found } = await held();
    const design = readFormatDesign(found);
    const { document } = structuredClone(found.model.sectionLayouts[1]!.prefix!);
    await setFormatDesign(project, found, textLayout(design, { prefixAfterTitle: true }));
    expect(found.model.sectionLayouts[1]!.prefix).toEqual({ afterTitle: true, document });
    expect(document.styleIds).toEqual(['F-MARKED']);
  });

  it('refuses a new text, which would lose them', async () => {
    const { project, found } = await held();
    const design = readFormatDesign(found);
    await expect(
      setFormatDesign(project, found, textLayout(design, { prefix: 'new' })),
    ).rejects.toThrow(
      'The section prefix of the layout "Text Section" has a list, a table, a link',
    );
  });

  it('keeps them in a copy of the layout, and in a copy of that one', async () => {
    const { project, found } = await held();
    const design = readFormatDesign(found);
    const copy = duplicateLayoutDesign(design.layouts[1]!);
    const again = { ...duplicateLayoutDesign(copy), prefixAfterTitle: true };
    await setFormatDesign(project, found, { ...design, layouts: [...design.layouts, copy, again] });
    const [, source, first, second] = found.model.sectionLayouts;
    expect(first).toEqual({ ...source, id: copy.id, name: 'Text Section copy' });
    expect(second!.prefix).toEqual({ ...source!.prefix, afterTitle: true });
  });

  it('refuses a new text in a copy, and makes one of a layout that is not there', async () => {
    const { project, found } = await held();
    const design = readFormatDesign(found);
    const copy = { ...duplicateLayoutDesign(design.layouts[1]!), prefix: 'new' };
    const withCopy = (copyOf: string) => ({
      ...design,
      layouts: [...design.layouts, { ...copy, copyOf }],
    });
    await expect(setFormatDesign(project, found, withCopy(copy.copyOf!))).rejects.toThrow(
      'which a new text would lose',
    );
    await setFormatDesign(project, found, withCopy(copy.id));
    expect(readFormatDesign(found).layouts.at(-1)!.prefix).toBe('new');
  });
});

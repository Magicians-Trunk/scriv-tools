import { describe, expect, it, vi } from 'vite-plus/test';
import type { ItemSpec } from '../../test/binder-items.ts';
import { layouts, named, withTargetFile } from '../../test/compile-project.ts';
import { ingestTrip, taking } from '../../test/layout-ingest.ts';
import { fixtureProject } from '../../test/fixture.ts';
import type { FixtureOptions } from '../../test/fixture.ts';
import { roundTrip } from '../../test/round-trip.ts';
import { BULLET, LIST, listItem, PARA } from '../../test/rtf-builder.ts';
import { separatedBy } from '../../test/separator-text.ts';
import { readDocumentText } from '../document/document.ts';
import { readModel } from '../project/model.ts';
import { compileModel } from './compile.ts';
import { compileFiles } from './compile-files.ts';
import type { CompileWarning } from './compile-contents.ts';
import { leftFor } from './separator-images.ts';
import type { SectionLayoutModel } from './scrformat-layouts.ts';
import type { Scrformat } from './scrformat.ts';
import type { UnsureCause } from '../markdown/unsure-places.ts';

/** The settings of a layout that writes no titles. */
type Untitled = Partial<SectionLayoutModel>;

const TEXTS: ItemSpec[] = [
  { id: 'A', title: 'Alpha', text: 'One' },
  { id: 'B', title: 'Beta', text: 'Two' },
  { id: 'C', title: 'Gamma', text: 'Three' },
];

/** A text that ends in a list, whose last line has no paragraph break. */
const UNENDED = `one${PARA}${LIST}${listItem(1, 0, BULLET, 'last')}`.slice(0, -PARA.length);

/** A format whose texts have a suffix after their subdocuments, before a custom separator. */
const runOnBefore = (typed: string) => (format: Scrformat) => {
  separatedBy(typed)(format);
  const { textSection } = layouts(format);
  textSection.suffix = { afterSubdocs: true, document: readDocumentText('the end') };
};

/** The compile of some items, and what it warns of. */
async function compiled(
  format: (format: Scrformat) => void,
  items = TEXTS,
  scrivx?: FixtureOptions['scrivx'],
) {
  const onWarning = vi.fn<(warning: CompileWarning) => void>();
  const text = await compileModel(
    await readModel(await fixtureProject({ items, format, scrivx })),
    {
      onWarning,
    },
  );
  return { text, warnings: onWarning.mock.calls.flat().map(({ message }) => message) };
}

describe('a placeholder in a custom separator', () => {
  it.each(['format', 'layout'] as const)(
    'tells of the section after it, in a separator of the %s',
    async (of) => {
      expect(await compiled(separatedBy('* <$title> <$n> *', of))).toEqual({
        text: '# Alpha\n\nOne\n* Beta 1 *\n# Beta\n\nTwo\n* Gamma 2 *\n# Gamma\n\nThree',
        warnings: [],
      });
    },
  );

  it('counts before the text of the section after it', async () => {
    const items = TEXTS.map((item) => ({ ...item, text: '<$n>' }));
    const { text } = await compiled(separatedBy('* <$n> *'), items);
    expect(text).toBe('# Alpha\n\n1\n* 2 *\n# Beta\n\n3\n* 4 *\n# Gamma\n\n5');
  });

  it('is filled in beside an image tag', async () => {
    const shot: ItemSpec = {
      id: 'shot',
      title: 'shot',
      type: 'Other',
      include: false,
      file: { extension: 'png', content: 'shot' },
    };
    const { text } = await compiled(separatedBy('<$img:shot> <$title>'), [...TEXTS, shot]);
    expect(text).toContain('One\n![shot.png](shot.png) Beta\n# Beta');
  });

  it.each([
    ['one that the compile leaves as written', '<$p>'],
    ['one with a backslash before it', String.raw`\<$title>`],
  ])('stays as typed where it is %s, with a warning', async (_, tag) => {
    const { text, warnings } = await compiled(separatedBy(`* ${tag} <$title> *`));
    expect(text).toContain(`One\n* ${tag} Beta *\n# Beta`);
    expect(warnings).toHaveLength(1);
  });

  it('stays as typed where the compile cannot write its value, with a warning', async () => {
    const items = TEXTS.map((item) => ({ ...item, custom: { due: '2026-10-05 15:02:00.00000' } }));
    const due = { id: 'due', type: 'Date', title: 'Due', dateType: 'Lunar' } as const;
    const { text, warnings } = await compiled(
      separatedBy('* <$custom:Due> <$title> *'),
      items,
      ({ customFields }) => void customFields.push(due),
    );
    expect(text).toContain('One\n* <$custom:Due> Beta *\n# Beta');
    expect(warnings).toEqual([expect.stringContaining('the Date field "Due"')]);
  });

  it('gives an error of another kind to the caller', () => {
    expect(() => leftFor(new Error('gone'))).toThrow('gone');
  });

  it('tells of the section after a separator that goes after a section', async () => {
    const { text, warnings } = await compiled((format) => {
      separatedBy('***')(format);
      format.separatorSettings.textSeparators.afterOverride = {
        use: true,
        type: 'Custom',
        text: '* <$title> *',
      };
    });
    expect(text).toContain('One\n* Beta *\n# Beta');
    expect(warnings).toEqual([]);
  });
});

/** A file taken in, with the cause of each question. */
async function taken(between: string, file: string, options: Untitled = {}) {
  const asked: UnsureCause[] = [];
  const format = (model: Scrformat) => {
    separatedBy(between)(model);
    Object.assign(layouts(model).textSection, options);
  };
  const { items } = await ingestTrip(format, file, undefined, undefined, [], taking(asked));
  return { items, asked };
}

describe('a custom separator after a suffix run on into a list', () => {
  it.each([
    ['* * *', []],
    ['***', ['“***”']],
    ['* <$title> *', ['“* <$title> *”']],
  ])(
    'has an empty line before %s, and warns of a text that no sample shows',
    async (typed, names) => {
      const { text, warnings } = await compiled(runOnBefore(typed), [
        { ...TEXTS[0]!, text: UNENDED },
        TEXTS[1]!,
      ]);
      expect(text).toContain(`lastthe end\n\n${typed.replace('<$title>', 'Beta')}\n# Beta`);
      expect(warnings).toHaveLength(names.length);
      for (const name of names) {
        expect(warnings.join()).toContain(name);
      }
    },
  );
});

describe('a separator of its own kind after a suffix run on into a list', () => {
  it.each([
    ['a page break', 'PageBreak', '\n\n----\n\n'],
    ['a single return before a heading', 'Single', '\n\n'],
  ])('stays as it is: %s', async (_, type, written) => {
    const { text, warnings } = await compiled(
      (format) => {
        runOnBefore('')(format);
        const { textSeparators } = format.separatorSettings;
        textSeparators.before.type = type;
        textSeparators.between.type = type;
      },
      [{ ...TEXTS[0]!, text: UNENDED }, TEXTS[1]!],
    );
    expect(text).toContain(`lastthe end${written}# Beta`);
    expect(warnings).toEqual([]);
  });
});

describe('a custom separator after a suffix run on into a list, in a compile to many files', () => {
  it('warns of the text in each file, and of none between items that go in no file', async () => {
    const onWarning = vi.fn<(warning: CompileWarning) => void>();
    const items = [
      named('A', 'a.md', UNENDED),
      named('B', 'a.md', 'Two'),
      named('C', undefined, UNENDED),
      named('D', undefined, 'Four'),
    ];
    const format = runOnBefore('***');
    const project = await fixtureProject({ items, format, scrivx: withTargetFile });
    const { files } = await compileFiles(await readModel(project), 'targetfile', { onWarning });
    expect(files.map(({ name }) => name)).toEqual(['a.md']);
    expect(files[0]!.text).toContain('lastthe end\n\n***\n');
    expect(onWarning.mock.calls.flat().map(({ message }) => message)).toEqual([
      expect.stringMatching(/ It is in “\*\*\*”, in "B"\.$/),
    ]);
  });
});

describe('the way back of a separator with placeholders', () => {
  it('brings in the items without it, and compiles to the same file', async () => {
    const trip = await ingestTrip(separatedBy('* <$title> <$n> *'), TEXTS);
    expect(trip.file).toContain('One\n* Beta 1 *\n# Beta');
    expect(trip.again).toBe(trip.file);
    expect(trip.items).toEqual([
      ['Alpha', 'One'],
      ['Beta', 'Two'],
      ['Gamma', 'Three'],
    ]);
  });

  it('brings in the items without one that goes after a section', async () => {
    const trip = await ingestTrip((format) => {
      separatedBy('***')(format);
      format.separatorSettings.textSeparators.afterOverride = {
        use: true,
        type: 'Custom',
        text: '* <$title> *',
      };
    }, TEXTS);
    expect(trip.file).toContain('One\n* Beta *\n# Beta');
    expect(trip.again).toBe(trip.file);
    expect(trip.items).toEqual([
      ['Alpha', 'One'],
      ['Beta', 'Two'],
      ['Gamma', 'Three'],
    ]);
  });

  it.each([
    ['***', '***'],
    ['* <$title> *', '* Beta *'],
  ])('brings in the items without %s after a suffix run on into a list', async (typed, written) => {
    const items = TEXTS.map((item) => ({ ...item, text: UNENDED }));
    const trip = await ingestTrip(runOnBefore(typed), items);
    expect(trip.file).toContain(`lastthe end\n\n${written}\n# Beta`);
    expect(trip.again).toBe(trip.file);
  });

  it('finds the title of one in a title that holds a character reference', async () => {
    const items = [TEXTS[0]!, { id: 'B', title: 'Salt &amp; Pepper', text: 'Two' }];
    const trip = await ingestTrip(separatedBy('* <$title> *'), items);
    expect(trip.file).toContain('One\n* Salt &amp; Pepper *\n# Salt &amp; Pepper');
    expect(trip.again).toBe(trip.file);
    expect(trip.items).toEqual([
      ['Alpha', 'One'],
      ['Salt &amp; Pepper', 'Two'],
    ]);
  });

  it('finds no separator that is a placeholder alone, since it reads as text', async () => {
    const trip = await ingestTrip(separatedBy('<$title>'), TEXTS);
    expect(trip.items).toEqual([
      ['Alpha', 'One', 'Beta', 'Beta', '', 'Two', 'Gamma', 'Gamma', '', 'Three'],
    ]);
  });

  it('brings an edit back into the text beside it', async () => {
    const trip = await roundTrip({
      fixture: { format: separatedBy('* <$title> *') },
      change: ['One', 'One more'],
    });
    expect([trip.text, trip.beta]).toEqual([['One more'], ['Bee text']]);
    expect(trip.again).toBe(trip.file);
  });

  it.each([
    ['* <$title> *', '* mine *'],
    ['* <$title> *', '* 1 *'],
    ['<$title>:', 'Note the following:'],
    ['* <$n> *', '* mine *'],
    ['* <$n> *', '* 7 *'],
    ['* <$r> *', '* mine *'],
    ['* <$projecttitle> *', '* mine *'],
  ])('keeps a line of the text that looks like %s: %s', async (between, line) => {
    const { items } = await taken(between, `# Alpha\n\nOne\n\n${line}\nmore\n`);
    expect(items).toHaveLength(1);
    expect(items[0]!.join('\n')).toContain(line.replace(/^\* /, ''));
  });

  it('keeps such a line where the layout writes no titles', async () => {
    const file = 'One\nNote the following:\nmore';
    const { items, asked } = await taken('<$title>:', file, { include: { text: true } });
    expect([items, asked]).toEqual([[['a', 'One', 'Note the following:', 'more']], []]);
  });

  it('asks of a count that goes on, with no heading after it', async () => {
    const { items, asked } = await taken('* <$n> *', '# Alpha\n\nOne\n* 1 *\nmore');
    expect([items, asked]).toEqual([
      [
        ['Alpha', 'One'],
        ['', 'more'],
      ],
      ['separator'],
    ]);
  });

  it.each([
    ['a count that does not go on', '* <$n> *', '* 4 *'],
    ['another placeholder', '* <$projecttitle> *', '* Words *'],
    ['a count with a name', '* <$n:part> *', '* 1 *'],
    ['a count that is none, beside the title', '* <$title> <$n> *', '* Beta x *'],
  ])('asks of %s, with a heading after it', async (_, between, line) => {
    const { items, asked } = await taken(between, `# Alpha\n\nOne\n${line}\n# Beta\n\nTwo`);
    expect([items, asked]).toEqual([
      [
        ['Alpha', 'One'],
        ['Beta', 'Two'],
      ],
      ['separator'],
    ]);
  });

  it.each(['r', 'R', 'l', 'L'])('reads the count of <$%s>', async (form) => {
    const trip = await ingestTrip(separatedBy(`* <$${form}> *`), TEXTS);
    expect(trip.items).toHaveLength(3);
    expect(trip.again).toBe(trip.file);
  });

  it('asks of a separator with no title, before a section with none', async () => {
    const { asked } = await taken('* <$title> *', 'One\n*  *\nmore', { include: { text: true } });
    expect(asked).toEqual(['separator']);
  });

  it('finds the separator that starts on the last line of a line like it', async () => {
    const { items } = await taken('<$title>:', '# Alpha\n\nOne\nNote:\nBeta:\n# Beta\n\nTwo');
    expect(items).toEqual([
      ['Alpha', 'One', 'Note:'],
      ['Beta', 'Two'],
    ]);
  });

  it.each(['* <$title> *', '<$title>:', '<$title>'])(
    'takes a renamed heading after %s, and the next compile writes the separator',
    async (between) => {
      const trip = await roundTrip({
        fixture: { format: separatedBy(between) },
        change: ['# Beta', '# Better'],
      });
      expect(trip.titles).toEqual(['Alpha', 'Better']);
      expect(trip.again).toBe(trip.file.replace('Beta', 'Better'));
    },
  );

  it.each([
    ['[ <$title> ]', '[ Beta ]', '[ Better ]'],
    ['* <$title> *', '* Beta *', '* Better *'],
    ['<$title>', 'Beta', 'Better'],
  ])('takes a heading renamed with its separator %s', async (between, was, now) => {
    const trip = await roundTrip({
      fixture: { format: separatedBy(between) },
      change: [`${was}\n# Beta`, `${now}\n# Better`],
    });
    expect([trip.text, trip.beta]).toEqual([['One'], ['Bee text']]);
    expect(trip.titles).toEqual(['Alpha', 'Better']);
    expect(trip.again).toBe(trip.file);
  });

  it('takes a separator that changed alone as a fixed one: its line is text, and the report says why', async () => {
    const trip = await roundTrip({
      fixture: { format: separatedBy('[ <$title> ]') },
      change: ['[ Beta ]', '[ Bet ]'],
    });
    expect([trip.reasons, trip.text, trip.titles]).toEqual([
      [undefined, ['separator']],
      ['One', '[ Bet ]'],
      ['Alpha', 'Beta'],
    ]);
  });

  it.each([
    ['<$title>', 'Beta'],
    ['<$n>', '1'],
  ])('takes a new paragraph that reads as the separator %s', async (between, words) => {
    const trip = await roundTrip({
      fixture: { format: separatedBy(between) },
      change: ['One', `One\n\n${words}\n\nmore`],
    });
    expect(trip.text.filter((line) => line !== '')).toEqual(['One', words, 'more']);
    expect(trip.beta).toEqual(['Bee text']);
    expect(trip.again).toBe(trip.file);
  });

  it('takes a line of code for no separator', async () => {
    const trip = await roundTrip({
      fixture: { format: separatedBy('[ <$title> ]') },
      change: ['One', 'One\n\n```\n[ Beta ]\n```\n'],
    });
    const changed = trip.report.changes.map(({ part, item }) => [part, item]);
    expect([changed, trip.titles, trip.beta]).toEqual([
      [['text', 'A']],
      ['Alpha', 'Beta'],
      ['Bee text'],
    ]);
  });

  it('takes one beside a renamed heading too', async () => {
    const trip = await roundTrip({
      fixture: { format: separatedBy('<$title>') },
      change: ['One\nBeta\n# Beta', 'One\n\nBeta\n\nmore\nBeta\n# Better'],
    });
    expect(trip.text.filter((line) => line !== '')).toEqual(['One', 'Beta', 'more']);
    expect(trip.titles).toEqual(['Alpha', 'Better']);
  });
});

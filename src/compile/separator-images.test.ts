import { describe, expect, it, vi } from 'vite-plus/test';
import type { ItemSpec } from '../../test/binder-items.ts';
import { ingestTrip } from '../../test/layout-ingest.ts';
import { fixtureProject } from '../../test/fixture.ts';
import { roundTrip } from '../../test/round-trip.ts';
import { separatedBy } from '../../test/separator-text.ts';
import { inOrder, off as without, orderedAs } from '../../test/compile-orders.ts';
import { separatorsBack } from '../markdown/separator-texts.ts';
import { readModel } from '../project/model.ts';
import { stepText } from './compile-evaluate.ts';
import { compileFiles } from './compile-files.ts';
import { runSteps } from './compile-steps.ts';
import { compileModel, compileWithImages, prepareCompile } from './compile.ts';
import type { CompileWarning } from './compile-contents.ts';
import { settingLabel } from './register/setting-stop.ts';
import type { Scrformat } from './scrformat.ts';

/** A picture in the binder, which the compile leaves out as a document. */
const picture = (title: string, id = title): ItemSpec => ({
  id,
  title,
  type: 'Other',
  include: false,
  file: { extension: 'png', content: id },
});

const TEXTS: ItemSpec[] = [
  { id: 'A', title: 'Alpha', text: 'One', custom: { targetfile: 'a.md' } },
  { id: 'B', title: 'Beta', text: 'Two', custom: { targetfile: 'a.md' } },
  { id: 'C', title: 'Gamma', text: 'Three', custom: { targetfile: 'c.md' } },
];

/** The compile with a custom separator between texts, and what it warns of. */
async function compiled(
  separator: string,
  items: ItemSpec[] = [...TEXTS, picture('shot')],
  also?: (format: Scrformat) => void,
) {
  const onWarning = vi.fn<(warning: CompileWarning) => void>();
  const format = (made: Scrformat) => {
    separatedBy(separator)(made);
    also?.(made);
  };
  const model = await readModel(await fixtureProject({ items, format }));
  const { text, images } = await compileWithImages(model, { onWarning });
  return { text, files: images.map(({ file }) => file), warnings: onWarning.mock.calls.flat() };
}

/** The warning of a separator's placeholder that stays, for this reason. */
const leaves = (reason: string) =>
  `${settingLabel('separators/placeholders')}: The compile leaves the placeholder as it is in the separator, since it cannot fill it in. It is in ${reason}, in "Beta" and "Gamma".`;

describe('an image tag in a custom separator', () => {
  it('writes the image and its file, with no warning', async () => {
    expect(await compiled('<$img:shot>')).toEqual({
      text: '# Alpha\n\nOne\n![shot.png](shot.png)\n# Beta\n\nTwo\n![shot.png](shot.png)\n# Gamma\n\nThree',
      files: ['shot.png'],
      warnings: [],
    });
  });

  it('gives the image its size, in the separator of a layout too', async () => {
    const items = [...TEXTS, picture('shot')];
    const format = separatedBy('* <$IMG:shot;w=40;h=20> *', 'layout');
    expect(await compileModel(await readModel(await fixtureProject({ items, format })))).toBe(
      '# Alpha\n\nOne\n* ![][shot] *\n# Beta\n\nTwo\n* ![][shot-1] *\n# Gamma\n\nThree\n\n[shot]: shot.png {width=40 height=20}\n\n[shot-1]: shot.png {width=40 height=20}',
    );
  });

  it.each([
    [
      'of an image that is not there',
      '<$img:none>',
      '<$img:none>, which names no image that the compile finds',
    ],
    [
      'with a width alone, for a file that gives no size',
      '<$img:shot;w=40>',
      'the other side of <$img:shot;w=40>, whose image file gives no size',
    ],
    [
      'that holds a placeholder',
      '<$img:<$projecttitle>>',
      '<$img:<$projecttitle>>, which holds another placeholder',
    ],
    ['with a backslash before it', String.raw`\<$img:shot>`, String.raw`\<$img:shot>`],
    ['beside no placeholder that the compile fills in', '<$p>', '<$p>'],
  ])('stays as typed %s, and the compile warns', async (_what, separator, reason) => {
    const { text, files, warnings } = await compiled(separator);
    expect(text).toContain(`One\n${separator}\n# Beta`);
    expect(files).toEqual([]);
    expect(warnings.map(({ message }) => message)).toEqual([leaves(reason)]);
  });

  it('stops the compile where another image has its name', async () => {
    const items: ItemSpec[] = [
      { ...TEXTS[0]!, text: '<$img:shot>' },
      TEXTS[1]!,
      picture('shot'),
      picture('SHOT'),
    ];
    await expect(compiled('<$img:SHOT>', items)).rejects.toThrow(
      'two different images named SHOT.png in "Beta" (B)',
    );
  });

  it('has a size of its own, whatever size the text gives the image', async () => {
    const items = [{ ...TEXTS[0]!, text: '<$img:shot>' }, ...TEXTS.slice(1), picture('shot')];
    const { text, warnings } = await compiled('<$img:shot;w=40;h=20>', items);
    expect(text).toContain('![shot.png](shot.png)\n![][shot]\n# Beta');
    expect(warnings).toEqual([]);
  });

  it.each(['folderSeparators', 'textSeparators'] as const)(
    'is written, whatever size an unused separator of the %s gives the image',
    async (which) => {
      const other = { type: 'Custom', text: '<$img:shot;w=10;h=10>' };
      const { text, warnings } = await compiled(
        '<$img:shot;w=40;h=20>',
        undefined,
        (format) => void (format.separatorSettings[which].before = other),
      );
      expect(text).toContain('One\n![][shot]\n# Beta');
      expect(text).toContain('[shot]: shot.png {width=40 height=20}');
      expect(warnings).toEqual([]);
    },
  );

  it('is in the separator after a section too, beside a separator with none', async () => {
    const model = await readModel(
      await fixtureProject({
        items: [
          { id: 'P', type: 'Folder', title: 'Part' },
          { id: 'Q', type: 'Folder', title: 'Quarter' },
          ...TEXTS.slice(0, 2),
          picture('shot'),
        ],
        format: (format) => {
          separatedBy('***')(format);
          const { textSeparators } = format.separatorSettings;
          textSeparators.afterOverride = { use: true, type: 'Custom', text: '<$img:shot>' };
          textSeparators.before = { type: 'Custom', text: '***' };
        },
      }),
    );
    const text = await compileModel(model);
    expect(text).toContain('\n***\n# Alpha\n\nOne\n![shot.png](shot.png)\n# Beta');
  });

  it('is as typed, with a warning, where the placeholders step is off', async () => {
    const items = [...TEXTS, picture('shot')];
    const project = await fixtureProject({ items, format: separatedBy('<$img:shot>') });
    const model = await readModel(project);
    const steps = without('late-placeholders')(await orderedAs(model));
    const onWarning = vi.fn<(warning: CompileWarning) => void>();
    const runs = await runSteps(inOrder(model, steps), { onWarning });
    expect(await stepText(runs.at(-1)!.state)).toContain('One\n<$img:shot>\n# Beta');
    expect(onWarning.mock.calls.flat().map(({ setting }) => setting?.id)).toContain(
      'separators/placeholders',
    );
  });

  it('is what the way back reads, and as typed where the placeholders step is off', async () => {
    const items = [...TEXTS, picture('shot')];
    const model = await readModel(
      await fixtureProject({ items, format: separatedBy('<$img:shot>') }),
    );
    const used = [{ layout: undefined }];
    const on = await separatorsBack(model, ['late-placeholders'], used);
    expect(on.separators).toContain('\n![shot.png](shot.png)\n');
    const off = await separatorsBack(model, [], used);
    expect(off.separators).toContain('\n<$img:shot>\n');
    expect(off.separatorDefinitions).toEqual([]);
  });

  it('is in the files whose sections it stands between, and no other', async () => {
    const items = [...TEXTS, picture('shot')];
    const model = await readModel(
      await fixtureProject({ items, format: separatedBy('<$img:shot>') }),
    );
    const { files } = await compileFiles(model, 'targetfile');
    expect(files.map(({ text, images }) => [text, images.map(({ file }) => file)])).toEqual([
      ['# Alpha\n\nOne\n![shot.png](shot.png)\n# Beta\n\nTwo', ['shot.png']],
      ['# Gamma\n\nThree', []],
    ]);
  });

  it('passes on an error of the files that hold the image', async () => {
    const model = await readModel(
      await fixtureProject({ items: TEXTS, format: separatedBy('<$img:art/shot.png>') }),
    );
    const { promises } = model.project.files;
    const failed = new Error('The disk went away');
    const reads = {
      stat: async () => await Promise.reject(failed),
      readFile: promises.readFile.bind(promises),
    };
    await expect(
      prepareCompile({ ...model, imageSource: { folder: '/', home: undefined, reads } }),
    ).rejects.toThrow(failed);
  });
});

describe('text beside an image in a separator', () => {
  const fixture = { format: separatedBy('<$img:shot>') };

  it('comes back to its own item, on either side', async () => {
    const more = [picture('shot')];
    const first = await roundTrip({ fixture, more, change: ['One', 'One more'] });
    expect([first.text, first.beta]).toEqual([['One more'], ['Bee text']]);
    expect(first.again).toBe(first.file);
    const second = await roundTrip({ fixture, more, change: ['Bee text', 'Bee said'] });
    expect([second.text, second.beta]).toEqual([['One'], ['Bee said']]);
    expect(second.again).toBe(second.file);
  });

  it.each([
    ['<$img:shot>', '![shot.png](shot.png)', '![shot.png](shot.png)'],
    ['<$img:shot;w=40;h=20>', '![][shot]', '![][shot-1]'],
  ])(
    'comes in as items with no picture, and compiles to the same file: %s',
    async (tag, one, two) => {
      const trip = await ingestTrip(
        separatedBy(tag),
        [
          { id: 'A', title: 'Alpha', text: 'One' },
          { id: 'B', title: 'Beta', text: 'Two' },
          { id: 'C', title: 'Gamma', text: 'Three' },
        ],
        undefined,
        undefined,
        [picture('shot')],
      );
      expect(trip.file).toContain(`One\n${one}\n# Beta\n\nTwo\n${two}\n# Gamma`);
      expect(trip.again).toBe(trip.file);
      expect(trip.items).toEqual([
        ['Alpha', 'One'],
        ['Beta', 'Two'],
        ['Gamma', 'Three'],
      ]);
    },
  );
});

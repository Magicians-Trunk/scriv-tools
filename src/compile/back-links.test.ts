import { describe, expect, it } from 'vite-plus/test';
import { compile, layouts } from '../../test/compile-project.ts';
import { BULLETS } from '../../test/layout-text.ts';
import { link } from '../../test/rtf-builder.ts';
import { bare, roundTrip } from '../../test/round-trip.ts';
import { AS_IS_LAYOUT } from './compile-settings.ts';
import { field } from '../../test/fixture.ts';
import type { FixtureOptions } from '../../test/fixture.ts';
import type { CompileXml } from './compile-xml.ts';
import type { ProjectOptions } from './project-options.ts';
import type { Scrformat } from './scrformat.ts';

const LINK = '[Open in Scrivener](x-scrivener-item:///memory/Fixture.scriv?id=A)';

/** Compile settings that lead each section back to its item. */
const leading =
  (ids = false, convertLinksToMmd = true): NonNullable<FixtureOptions['compile']> =>
  ({ projectSettings: { options } }) =>
    void Object.assign(options, {
      convertLinksToMmd,
      links: { insertBackLinks: true, plainTextBackLinks: ids },
    } satisfies Partial<ProjectOptions>);

const ITEMS = [{ id: 'A', title: 'Alpha', text: 'One' }];

/** The bare layouts, with other hashes or none on the titles. */
const hashed = (mmdHashCount: number) => (format: Scrformat) => {
  bare(format);
  layouts(format).textSection.titles = { mmdHashCount };
};

/** The bare layouts, with a prefix after the titles. */
function prefixed(format: Scrformat) {
  bare(format);
  layouts(format).textSection.prefix = { afterTitle: true, document: field('Before') };
}

/** The same settings, where no section type has a layout of the format's. */
function asIsLeading(settings: CompileXml) {
  leading()(settings);
  for (const choice of settings.formats.flatMap(({ sectionLayouts }) => sectionLayouts)) {
    choice.layoutId = AS_IS_LAYOUT;
  }
}

describe('links back to Scrivener', () => {
  it('stand between the title and the text of a section', async () => {
    expect(await compile({ items: ITEMS, format: bare, compile: leading() })).toBe(
      `# Alpha\n\n${LINK}\n\nOne`,
    );
    expect(await compile({ items: ITEMS, format: hashed(0), compile: leading(true) })).toBe(
      'Alpha\n\n<ID:A>\nOne',
    );
  });

  it('start a section with no title, and end one with no text', async () => {
    const untitled = [{ id: 'A', title: '', text: 'One' }];
    expect(await compile({ items: untitled, format: bare, compile: leading() })).toBe(
      `${LINK}\n\nOne`,
    );
    const empty = [{ id: 'A', title: 'Alpha', text: '' }];
    expect(await compile({ items: empty, format: bare, compile: leading() })).toBe(
      `# Alpha\n\n${LINK}`,
    );
  });

  it('start the text of an item with no layout', async () => {
    const compiled = await compile({ items: ITEMS, format: bare, compile: asIsLeading });
    expect(compiled).toBe(`${LINK}\n\nOne`);
  });

  it('are set apart from a list that starts the text', async () => {
    const compiled = await compile({
      items: [{ id: 'A', title: 'Alpha', text: BULLETS }],
      format: bare,
      compile: leading(true),
    });
    expect(compiled).toBe('# Alpha\n\n<ID:A>\n\n* red\n    * blue\n');
  });

  it('stop where no sample shows them', async () => {
    await expect(
      compile({ items: ITEMS, format: bare, compile: leading(false, false) }),
    ).rejects.toThrow('links back to Scrivener with no conversion of links');
    await expect(compile({ items: ITEMS, format: prefixed, compile: leading() })).rejects.toThrow(
      'which places its prefix after the title',
    );
  });

  it('start the text of each document that an include brings in', async () => {
    const items = [
      {
        id: 'A',
        title: 'Alpha',
        text: `Included: <$include:Beta> and ${link('scrivlnk://C', '<$include>')}`,
      },
      { id: 'B', title: 'Beta', text: 'One' },
      { id: 'C', title: 'Gamma', text: 'Two' },
    ];
    const back = LINK.replace('id=A', 'id=B');
    const linked = LINK.replace('id=A', 'id=C');
    expect(await compile({ items, format: bare, compile: leading() })).toContain(
      `Included: ${back}\n\nOne and ${linked}\n\nTwo\n\n# Beta`,
    );
    expect(await compile({ items, format: bare, compile: leading(true) })).toContain(
      'Included: <ID:B>\nOne and <ID:C>\nTwo\n\n# Beta',
    );
  });

  it('stay out of the text that an uncompile takes back', async () => {
    const trip = await roundTrip({
      a: { text: 'One' },
      fixture: { format: bare, compile: leading() },
      change: ['One', 'Uno'],
    });
    expect(trip.again).toBe(trip.file);
    expect(trip.text).toEqual(['Uno']);
  });
});

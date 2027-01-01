/** A warning of a setting that writes no text names each part that has it. */
import { describe, expect, it } from 'vite-plus/test';
import { compileProject, layouts } from '../../test/compile-project.ts';
import { field, fixtureProject } from '../../test/fixture.ts';
import { spaced } from '../../test/round-trip.ts';
import type { CompileXml } from './compile-xml.ts';
import type { Scrformat } from './scrformat.ts';

const SPACED = { document: field(String.raw`\pard\sa240 x`) };

/** Compile settings that write each document's ID after its title. */
function withIds({ projectSettings: { options } }: CompileXml) {
  options.links = { insertBackLinks: true, plainTextBackLinks: true };
}

/** The places that the warning of one setting names, or nothing where the compile gives none. */
async function placesOf(
  setting: string,
  format: (format: Scrformat) => void,
  compile: (settings: CompileXml) => void = () => undefined,
): Promise<string | undefined> {
  const found: string[] = [];
  const project = await fixtureProject({
    items: [{ id: 'A', title: 'Alpha', text: 'One', synopsis: 'Gist', notes: 'Note' }],
    format,
    compile,
  });
  await compileProject(project, {
    onWarning: ({ message, setting: warned }) => {
      if (warned?.id === setting) {
        found.push(message);
      }
    },
  });
  expect(found.length).toBeLessThanOrEqual(1);
  return /It is in (.*)$/.exec(found[0] ?? '')?.[1];
}

/** A layout with every part, and these samples. */
const parted =
  (samples: object, sides: object = {}) =>
  (format: Scrformat) => {
    spaced(format);
    format.formattingOptions = { notesBeforeText: false, includeSubtitles: true };
    Object.assign(layouts(format).textSection, {
      name: 'Text',
      include: { titles: true, synopses: true, notes: true, text: true },
      titles: { mmdHashCount: 0, prefix: { text: 'Nr ' } },
      formatting: { override: true, ...samples },
      ...sides,
    });
  };

describe('the places that a warning names', () => {
  it('are a title that runs into the text, with paragraph spacing', async () => {
    const format = parted({ title: SPACED }, { titles: { runInHead: true } });
    expect(await placesOf('section-layouts/part-spacing', format)).toBe(
      'the title of the section layout "Text", in "Alpha".',
    );
  });

  it('are a title prefix with other paragraph spacing than its title', async () => {
    const format = parted({ titlePrefix: SPACED });
    expect(await placesOf('section-layouts/part-spacing', format)).toBe(
      'the title prefix of the section layout "Text", in "Alpha".',
    );
  });

  it.each<[string, object, object]>([
    ['a title on a line of its own, and its prefix', { title: SPACED, titlePrefix: SPACED }, {}],
    ['the subtitles', { subtitles: SPACED }, {}],
    ['a prefix and a suffix that run in', {}, { prefix: SPACED, suffix: SPACED }],
  ])('are none for %s, whose empty lines the compile writes', async (_, samples, sides) => {
    expect(await placesOf('section-layouts/part-spacing', parted(samples, sides))).toBeUndefined();
  });

  it.each<[string, object, object, string | undefined]>([
    ['a title', { titles: { mmdHashCount: 2 } }, {}, 'the section layout "Text", in "Alpha".'],
    [
      'a title with a prefix after it',
      { prefix: { document: field('Pre'), afterTitle: true }, include: { titles: true } },
      {},
      'the section layout "Text", in "Alpha".',
    ],
    ['a title that nothing follows', { include: { titles: true } }, {}, undefined],
    ['a title that is no heading', { titles: { mmdHashCount: 0 } }, {}, undefined],
    ['a title that runs into the text', { titles: { runInHead: true } }, {}, undefined],
    ['a title with no space', {}, { title: { document: field('x') } }, undefined],
  ])('of a title with space and no document ID after it, for %s', async (_, sides, own, places) => {
    const settings = { titles: { mmdHashCount: 2 }, ...sides };
    const format = parted({ title: SPACED, ...own }, settings);
    expect(await placesOf('section-layouts/title-spacing-no-link', format)).toBe(places);
  });

  it('are none for a title with space before a document ID', async () => {
    const format = parted({ title: SPACED }, { titles: { mmdHashCount: 2 } });
    expect(
      await placesOf('section-layouts/title-spacing-no-link', format, withIds),
    ).toBeUndefined();
  });

  it('are a section prefix after the title and a section suffix after the subdocuments', async () => {
    const format = parted(
      {},
      { prefix: { ...SPACED, afterTitle: true }, suffix: { ...SPACED, afterSubdocs: true } },
    );
    expect(await placesOf('section-layouts/part-spacing', format)).toBe(
      'the section prefix of the section layout "Text" and the section suffix of the section layout "Text", in "Alpha".',
    );
  });
});

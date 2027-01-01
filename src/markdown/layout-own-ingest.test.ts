import { describe, expect, it } from 'vite-plus/test';
import type { CompileXml } from '../compile/compile-xml.ts';
import type { Scrformat } from '../compile/scrformat.ts';
import { layouts, LINKS, linkTo } from '../../test/compile-project.ts';
import type { UnsureCause } from './unsure-places.ts';
import { ingestTrip, taking } from '../../test/layout-ingest.ts';
import {
  afterSubdocuments,
  BULLETS,
  changed,
  converting,
  KINDS,
  LISTED,
  own,
  PLACES,
  prefixed,
  suffixed,
  untitled,
} from '../../test/layout-text.ts';
import { LIST, listItem, PARA } from '../../test/rtf-builder.ts';
import { PICTURE, pictureAt } from '../../test/setting-trial.ts';

/** The same list, as the end of an item's text. */
const ENDS_LISTED = BULLETS.slice(0, -PARA.length);
const OWN_LIST = `${LIST}${listItem(1, 0, '-', 'own').slice(0, -PARA.length)}`;

const afterTitle = (rtf: string) =>
  changed((layout) => void (layout.prefix = { afterTitle: true, document: own(rtf) }));

/** Document links as Markdown links, and rich text as Markdown. */
function linkedAndRich(settings: CompileXml) {
  LINKS(settings);
  converting(settings);
}

/** Two layouts that write the same, this picture among it. */
const alikePictures = (picture: string) => (format: Scrformat) => {
  prefixed(`${picture}${PARA}`)(format);
  const { heading, textSection } = layouts(format);
  Object.assign(heading, { ...textSection, id: heading.id, name: heading.name });
};

const alpha = (text: string) => [{ id: 'A', title: 'Alpha', text }];

describe('a file whose layout holds more than text', () => {
  it.each(PLACES.flatMap((place) => KINDS.map((kind) => ({ ...place, ...kind }))))(
    'comes in without $kind of $place',
    async ({ format, ...kind }) => {
      const trip = await ingestTrip(format(kind), alpha('One'), LINKS);
      expect(trip.items).toEqual([['Alpha', 'One']]);
      // The project that takes the file in has no item that the layout's own link goes to.
      const again = trip.file.replace('[on](#alpha)', 'on');
      expect(trip.again).toBe(again);
    },
  );

  it('keeps a picture that the item names too, and leaves out its definition', async () => {
    const trip = await ingestTrip(prefixed(`${PICTURE}${PARA}`), alpha(`a ${PICTURE} b`));
    expect(trip.again).toBe(trip.file);
    expect(trip.items).toEqual([['Alpha', 'a ![shot.png](shot.png) b']]);
  });

  it('keeps the label of the item, and leaves out that of the layout for the same picture', async () => {
    const shown = pictureAt(8);
    const trip = await ingestTrip(prefixed(`${shown}${PARA}`), alpha(`a ${shown} b`));
    expect(trip.file).toContain('![][shot]\n# Alpha\n\na ![][shot-1] b');
    expect(trip.items[0]![1]).toContain('a ![][shot-1] b');
    expect(trip.items[0]![1]).not.toContain('[shot]: ');
  });

  it('comes in without a picture that the compile gives a name', async () => {
    const unnamed = pictureAt(8).replace(/\{\\\*\n?\\nisusfilename shot\}/u, '');
    const trip = await ingestTrip(prefixed(`${unnamed}${PARA}`), alpha('One'));
    expect(trip.file).toMatch(/^!\[\]\[(?<name>.+)\]\n# Alpha\n\nOne\n\n\[\k<name>\]: /u);
    expect(trip.items).toEqual([['Alpha', 'One']]);
    expect(trip.again).toBe(trip.file);
    const { items } = await ingestTrip(prefixed(`${unnamed}${PARA}`), alpha(`a ${unnamed} b`));
    expect(items.flat().join('\n')).toContain(']: ');
  });

  it('comes in without a picture in its place that the compile gives a name', async () => {
    const unnamed = PICTURE.replace(/\{\\\*\n?\\nisusfilename shot\}/u, '');
    const trip = await ingestTrip(prefixed(`${unnamed}${PARA}`), alpha('One'));
    expect(trip.file).toMatch(/^!\[(?<file>[^\]]+)\]\(\k<file>\)\n# Alpha\n\nOne/u);
    expect(trip.items).toEqual([['Alpha', 'One']]);
    expect(trip.again).toBe(trip.file);
  });

  it.each([
    ['at its own size', PICTURE],
    ['with a definition', pictureAt(8)],
  ])('comes in without a picture that two layouts give a file, %s', async (_what, picture) => {
    const [item] = alpha('One');
    const trip = await ingestTrip(alikePictures(picture), [{ ...item!, section: 'T-HEADING' }]);
    expect(trip.sections[0]!.sectionType).toMatchObject({ by: 'layouts-alike' });
    expect(trip.items).toEqual([['Alpha', 'One']]);
    expect(trip.again).toBe(trip.file);
  });

  it('comes in without a picture inside a link', async () => {
    const format = prefixed(`${linkTo('A', `on ${PICTURE}`)}${PARA}`);
    const trip = await ingestTrip(format, alpha('One'), LINKS);
    expect(trip.file).toBe('[on ![shot.png](shot.png)](#alpha)\n# Alpha\n\nOne');
    expect(trip.items).toEqual([['Alpha', 'One']]);
  });

  it('comes in without a link in bold, and one with bold in it', async () => {
    const to = linkTo('A', 'on');
    for (const rtf of [
      `{\\b see ${to} now}`,
      `{\\b ${to}}`,
      linkTo('A', String.raw`on {\b loud}`),
    ]) {
      const { items } = await ingestTrip(prefixed(`${rtf}${PARA}`), alpha('One'), linkedAndRich);
      expect(items).toEqual([['Alpha', 'One']]);
    }
  });

  it('keeps a definition that no layout of the file gives', async () => {
    const trip = await ingestTrip(prefixed(`${PICTURE}${PARA}`), 'text\n\n[shot]: shot.png');
    expect(trip.items.flat().join('\n')).toContain('[shot]: shot.png');
  });
});

/** A layout that writes the text alone, after this prefix. */
const untitledAfter = (rtf: string) =>
  untitled((layout) => void (layout.prefix = { document: own(rtf) }));

describe('an item whose text a layout starts', () => {
  it('has the wrapped lines of its own text joined, and not those of the layout', async () => {
    const written = '# Alpha\n\nSee a\nb';
    const trip = await ingestTrip(afterTitle('See '), written, converting);
    expect(trip.items).toEqual([['Alpha', 'a b']]);
  });
});

describe('an item whose text is like the text of its layout', () => {
  it.each<[string, (format: Scrformat) => void, string, UnsureCause?]>([
    [
      'a list, and the same list after the subdocuments',
      afterSubdocuments(`${PARA}${LISTED}`),
      ENDS_LISTED,
    ],
    [
      'a word, and the same word after the subdocuments',
      afterSubdocuments(`${PARA}end`),
      `x${PARA}end`,
    ],
    ['a list, and the same list in the suffix', suffixed(`${PARA}${LISTED}`), ENDS_LISTED],
    ['a list, and the same list in the prefix', prefixed(LISTED), ENDS_LISTED, 'layout'],
    ['a list after a title, and the same list', afterTitle(LISTED), ENDS_LISTED, 'layout'],
    ['a list after a title, and another list', afterTitle(LISTED), OWN_LIST],
    ['a list after no title, and the same list', untitledAfter(LISTED), ENDS_LISTED, 'layout'],
    [
      'a word after no title, and the same word',
      untitledAfter(`x${PARA}${PARA}`),
      `x${PARA}${PARA}more`,
    ],
    [
      'a word after a title, and the same word',
      afterTitle(`x${PARA}${PARA}`),
      `x${PARA}${PARA}more`,
    ],
  ])('comes in with no text lost: %s', async (_what, format, text, cause) => {
    const asked: UnsureCause[] = [];
    const trip = await ingestTrip(format, alpha(text), undefined, undefined, [], taking(asked));
    expect(asked).toEqual(cause === undefined ? [] : [cause]);
    expect(trip.again).toBe(trip.file);
    const [, ...paragraphs] = trip.items[0]!;
    const isWhole = trip.items.length === 1 && paragraphs.some((each) => each !== '');
    expect(isWhole || trip.sections.some(({ ambiguous }) => ambiguous)).toBe(true);
  });

  it('keeps the words of a child that ends as the suffix of its parent does', async () => {
    const custom = { targetfile: 'a.md' };
    const children = [{ id: 'B', title: 'Beta', text: `y${PARA}end`, custom }];
    const trip = await ingestTrip(afterSubdocuments(`${PARA}end`), [
      { ...alpha('x')[0]!, children },
    ]);
    expect(trip.file).toBe('# Alpha\n\nx\n\n## Beta\n\ny\nend\nend\nend');
    expect(trip.items).toEqual([
      ['Alpha', 'x'],
      ['Beta', 'y', 'end'],
    ]);
    expect(trip.again).toBe(trip.file);
  });

  it('comes in whole from a file that lacks the suffix', async () => {
    const { items } = await ingestTrip(
      afterSubdocuments(`${PARA}end`),
      '# Alpha\n\nx\n\n## Beta\n\ny\nend',
    );
    expect(items).toEqual([
      ['Alpha', 'x'],
      ['Beta', 'y'],
    ]);
  });

  it('keeps two sections apart where the file has a line break too many', async () => {
    const { items } = await ingestTrip(untitledAfter(`x${PARA}`), 'x\nOne\n\nx\nTwo\n');
    expect(items.map(([, text]) => text)).toEqual(['One', 'Two']);
  });
});

import { describe, expect, it } from 'vite-plus/test';
import { noted, roundTrip, spaced } from '../../test/round-trip.ts';
import type { Trip } from '../../test/round-trip.ts';
import { footnote, link, PARA } from '../../test/rtf-builder.ts';

/** A text with the words `here` and `there` linked to a footnote each, in two paragraphs. */
const TEXT = `See the old ${link('scrivcmt://C1', 'here')} now and then${footnote('inline')} we go${PARA}${PARA}Look ${link('scrivcmt://C2', 'there')} too`;

const a = {
  text: TEXT,
  comment: [
    { id: 'C1', text: 'First words', footnote: true },
    { id: 'C2', text: 'Second words', footnote: true },
  ],
};
const fixture = { compile: noted };
const BOTH = ['here: First words', 'there: Second words'];

/** A text without the labels of its footnotes, which the compile counts again. */
const unnumbered = (text: string) =>
  text.replaceAll(/\[\^(?:cf\d+|x)\]/g, '[^cf]').replaceAll(/\[\^fn\d+\]/g, '[^fn]');

/** A change that takes the first linked footnote out, and puts in an inline one with this label. */
const swapped = (label: string): Trip['change'] => [
  /here\[\^fn1\][^]*/,
  (found) =>
    found
      .replace('[^fn1] now', ` now[^${label}]`)
      .replace('\n\n[^fn1]: First words', '')
      .concat(`\n\n[^${label}]: new`),
];

describe('a linked footnote', () => {
  it.each<[string, Trip['change'], [string[], string[]]]>([
    ['a word after it changed', ['now and then', 'now and later'], [BOTH, []]],
    ['the word right after it changed', ['[^fn1] now', '[^fn1] soon'], [BOTH, []]],
    ['a mark came right after it', ['here[^fn1]', 'here[^fn1]!'], [BOTH, []]],
    ['a word before it changed', ['the old', 'the new'], [BOTH, []]],
    ['the words that link changed', ['here[^fn1]', 'right here[^fn1]'], [BOTH, []]],
    [
      'other words link in their place',
      ['here[^fn1]', 'place[^fn1]'],
      [['place: First words', 'there: Second words'], []],
    ],
    [
      'the words that link went and the marker stayed',
      ['old here[^fn1]', 'old[^fn1]'],
      [['old: First words', 'there: Second words'], []],
    ],
    [
      'an inline footnote beside it went',
      [
        /\[\^cf1\]( we[^]*)\n\n\[\^cf1\]: inline/,
        (found) => found.replace('[^cf1]', '').replace('\n\n[^cf1]: inline', ''),
      ],
      [BOTH, []],
    ],
    ['an inline footnote beside it moved', ['then[^cf1] we', 'then we[^cf1]'], [BOTH, []]],
    [
      'an inline footnote came beside it',
      [/now[^]*/, (found) => `${found.replace('now', 'now[^x]')}\n\n[^x]: new`],
      [BOTH, []],
    ],
    [
      'its marker moved in the paragraph',
      ['here[^fn1] now and', 'here now and[^fn1]'],
      [['and: First words', 'there: Second words'], []],
    ],
    [
      'its marker moved past punctuation',
      ['here[^fn1] now and then', 'here now, and.[^fn1] then'],
      [['and.: First words', 'there: Second words'], []],
    ],
    [
      'its marker moved to another paragraph',
      [
        /here\[\^fn1\]([^]*)Look/,
        (found) => found.replace('[^fn1]', '').replace('Look', 'Look[^fn1]'),
      ],
      [['Look: First words', 'there: Second words'], []],
    ],
    [
      'its marker moved to another item',
      [
        /here\[\^fn1\]([^]*)Bee/,
        (found) => found.replace('[^fn1]', '').replace('Bee', 'Bee[^fn1]'),
      ],
      [['there: Second words'], ['Bee: First words']],
    ],
  ])('stays linked where %s', async (_, change, linked) => {
    const trip = await roundTrip({ a, fixture, change });
    expect(trip.linked).toEqual(linked);
    expect(unnumbered(trip.again).split('\n\n').toSorted()).toEqual(
      unnumbered(trip.file).split('\n\n').toSorted(),
    );
    expect(trip.reasons.flat()).toEqual(trip.reasons.map(() => undefined));
  });

  it.each([
    ['a word came inside them', 'one new two[^fn1]', 'one new two'],
    ['the last went', 'one[^fn1]', 'one'],
    ['the last changed', 'one nine[^fn1]', 'one nine'],
    ['a word came after them', 'one two six[^fn1]', 'six'],
    ['the marker moved inside them', 'one[^fn1] two', 'one'],
  ])('keeps the link of several words, some of them bold, where %s', async (_, put, words) => {
    const trip = await roundTrip({
      a: { ...a, text: `Sun ${link('scrivcmt://C1', 'one {\\b two}')}` },
      fixture,
      change: ['one two[^fn1]', put],
    });
    expect(trip.again).toBe(trip.file);
    expect(trip.linked[0]![0]).toBe(`${words}: First words`);
  });

  it('stays linked beside a marker that the text holds as typed', async () => {
    const trip = await roundTrip({
      a: { ...a, text: `One[^x] ${TEXT}` },
      fixture,
      change: ['now and then', 'now and later'],
    });
    expect(trip.again).toBe(trip.file);
    expect(trip.linked).toEqual([BOTH, []]);
  });

  it('stays linked beside another one in its paragraph, where each moves', async () => {
    const two = `${link('scrivcmt://C1', 'One')} two ${link('scrivcmt://C2', 'six')} ten`;
    const trip = await roundTrip({
      a: { ...a, text: two },
      fixture,
      change: ['One[^fn1] two six[^fn2] ten', 'One two[^fn1] six ten[^fn2]'],
    });
    const beside = await roundTrip({
      a: { ...a, text: two },
      fixture,
      change: ['One[^fn1] two six[^fn2] ten', 'One two six[^fn1][^fn2] ten'],
    });
    expect(trip.again).toBe(trip.file);
    expect(trip.linked).toEqual([['two: First words', 'ten: Second words'], []]);
    expect(beside.linked).toEqual([['One: First words', 'six: Second words'], []]);
    expect(beside.reasons).toEqual([['refused']]);
  });

  it('goes with its comment where its marker and its definition went', async () => {
    const one = await roundTrip({
      a,
      fixture,
      change: [
        /\[\^fn1\] now[^]*/,
        (found) => found.replaceAll(/\n\n\[\^fn1\]: First words|\[\^fn1\]/g, ''),
      ],
    });
    const paragraph = await roundTrip({
      a,
      fixture,
      change: [
        /\n\nLook[^]*/,
        (found) =>
          found.replace('\n\nLook there[^fn2] too', '').replace('\n\n[^fn2]: Second words', ''),
      ],
    });
    expect(one.again).toContain('See the old here now');
    expect(one.linked).toEqual([['there: Second words'], []]);
    expect(paragraph.again).toBe(paragraph.file);
    expect(paragraph.linked).toEqual([['here: First words'], []]);
  });

  it.each(['cf9', 'x'])('is no new inline footnote %s that came as it went', async (label) => {
    const inline = await roundTrip({ a, fixture, change: swapped(label) });
    expect(inline.linked).toEqual([['there: Second words'], []]);
    expect(inline.text[0]).toBe('See the old here now{new} and then{inline} we go');
  });

  it('stays in no item twice where its marker takes the place of another one', async () => {
    const trip = await roundTrip({
      a,
      more: [{ id: 'C', title: 'Gamma', text: `Sea${footnote('gone')} text` }],
      fixture,
      change: [
        /here\[\^fn1\][^]*/,
        (found) =>
          found
            .replace('[^fn1]', '')
            .replace('\n\n[^cf2]: gone', '')
            .replace('Sea[^cf2] text', 'Sea text[^fn1]\n\n> # no place'),
      ],
    });
    expect(trip.linked).toEqual([BOTH, []]);
    expect(trip.reasons.flat()).toContain('footnote-half');
    expect(trip.again).toContain('Sea[^cf2] text');
  });

  it('moves into a definition that the text holds as typed, as an inline one does', async () => {
    const trip = await roundTrip({
      a: { ...a, text: `${TEXT}${PARA}${PARA}One[^x]${PARA}${PARA}[^x]: typed words` },
      fixture,
      change: [
        /here\[\^fn1\][^]*/,
        (found) => found.replace('[^fn1]', '').replace('typed words', 'typed words[^fn1]'),
      ],
    });
    const inline = await roundTrip({
      a: { text: `One[^x]${PARA}${PARA}[^x]: typed words` },
      more: [{ id: 'C', title: 'Gamma', text: `Sea${footnote('note')} text` }],
      fixture,
      change: [
        /typed words[^]*/,
        (found) =>
          found
            .replace('[^cf1]', '')
            .replace('typed words', 'typed words[^n]')
            .replace('[^cf1]:', '[^n]:'),
      ],
    });
    for (const { again, file } of [trip, inline]) {
      expect(unnumbered(again).split('\n\n').toSorted()).toEqual(
        unnumbered(file.replaceAll('[^n]', '[^cf1]')).split('\n\n').toSorted(),
      );
    }
    expect(trip.linked[0]).toEqual(['words: First words', 'there: Second words']);
  });

  it('is no new inline footnote in its place, where it moved to another item', async () => {
    const trip = await roundTrip({
      a,
      fixture,
      change: [
        /here\[\^fn1\][^]*/,
        (found) => `${found.replace('[^fn1]', '[^x]').replace('Bee', 'Bee[^fn1]')}\n\n[^x]: new`,
      ],
    });
    expect(trip.linked).toEqual([['there: Second words'], ['Bee: First words']]);
    expect(trip.text[0]).toBe('See the old here{new} now and then{inline} we go');
  });

  it('keeps its words where the line above starts with the same one, and changed', async () => {
    const trip = await roundTrip({
      a: {
        text: `One old${PARA}${link('scrivcmt://C1', 'One two')} six`,
        comment: { id: 'C1', text: 'First words', footnote: true },
      },
      fixture: { ...fixture, format: spaced },
      change: ['One old', 'One new'],
    });
    expect(trip.text).toEqual(['One new', 'One two six']);
    expect(trip.linked[0]).toEqual(['One two: First words']);
    expect(trip.reasons).toEqual([undefined]);
  });

  it('goes, and an inline one that says the same and stands beside other words stays', async () => {
    const trip = await roundTrip({
      a: {
        ...a,
        text: `Sun${PARA}${link('scrivcmt://C1', 'One')} two${PARA}six${footnote('First words')} ten`,
      },
      fixture: { ...fixture, format: spaced },
      change: [
        /One\[\^fn1\] two\n[^]*/,
        (found) =>
          found
            .replace('One[^fn1] two\n', '')
            .replace('\n\n[^fn1]: First words', '')
            .replaceAll('[^cf1]', '[^x]'),
      ],
    });
    expect(trip.text).toEqual(['Sun', 'six{First words} ten']);
  });

  it('takes the words that changed as its marker moved', async () => {
    const trip = await roundTrip({
      a,
      fixture,
      change: [
        /here\[\^fn1\][^]*/,
        (found) =>
          found
            .replace('[^fn1]', '')
            .replace('Bee', 'Bee[^fn1]')
            .replace('First words', 'First text'),
      ],
    });
    const counted = await roundTrip({
      a,
      fixture,
      change: [
        /here\[\^fn1\][^]*/,
        (found) =>
          found
            .replace('[^fn1]', '')
            .replace('[^fn2]', '[^fn1]')
            .replace('Bee', 'Bee[^fn2]')
            .replace('[^fn1]: First words', '[^fn2]: Other text')
            .replace('[^fn2]: Second words', '[^fn1]: Second words'),
      ],
    });
    expect(trip.linked).toEqual([['there: Second words'], ['Bee: First text']]);
    expect(counted.linked).toEqual([['there: Second words'], ['Bee: Other text']]);
  });

  it('follows its marker into a new document, and stays in the one that its paragraph makes', async () => {
    const came = await roundTrip({
      a,
      fixture,
      change: [
        /here\[\^fn1\][^]*/,
        (found) => found.replace('[^fn1]', '').replace('# Beta', '# New\n\nWords[^fn1]\n\n# Beta'),
      ],
    });
    const split = await roundTrip({ a, fixture, change: ['\n\nLook', '\n\n# New\n\nLook'] });
    expect(came.titles).toEqual(['Alpha', 'New', 'Beta']);
    expect(came.again).toContain('Words[^fn2]');
    expect(came.again).toContain('[^fn2]: First words');
    expect(came.linked[0]).toEqual(['there: Second words']);
    expect(split.again).toBe(split.file);
    expect(split.linked[0]).toEqual(['here: First words']);
  });

  it.each([
    ['at the start of a paragraph', ['See the old here[^fn1]', '[^fn1]See the old here']],
    [
      'right after an inline footnote',
      [
        /here\[\^fn1\] now and then\[\^cf1\]/,
        (found: string) => `${found.replace('[^fn1]', '')}[^fn1]`,
      ],
    ],
  ] as [string, Trip['change']][])(
    'is refused with a marker %s, and says why',
    async (_, change) => {
      const trip = await roundTrip({ a, fixture, change });
      expect(trip.linked).toEqual([BOTH, []]);
      expect(trip.report.changes[0]!.reasons![0]).toBe(
        'A linked footnote needs words right before its marker that link to nothing else (the manual, 18.3.1 Creating Linked Notes). Put the marker after such words.',
      );
    },
  );

  it('is refused on words that link to something else', async () => {
    const trip = await roundTrip({
      a: { ...a, text: `${TEXT} on ${link('https://example.com', 'a site')}` },
      fixture,
      change: [/there\[\^fn2\](.*)/, (found) => `${found.replace('[^fn2]', '')}[^fn2]`],
    });
    const typed = await roundTrip({
      a,
      fixture,
      change: ['there[^fn2] too', 'there too [a site](https://example.com)[^fn2]'],
    });
    for (const { linked, report } of [trip, typed]) {
      expect(linked).toEqual([BOTH, []]);
      expect(report.changes[0]!.reasons![0]).toContain('link to nothing else');
    }
  });
});

/** A change that moves the marker of `label` to Beta, with a change there that has no place. */
const moves =
  (label: string, put: string) =>
  (found: string): string =>
    found.replace(`[^${label}]`, '').replace('Bee text', put.replace('*', `[^${label}]`));

describe('a footnote that moves between two items', () => {
  it.each(['fn1', 'cf1'])(
    'moves in neither where the other item refuses it, as %s',
    async (label) => {
      const trip = await roundTrip({
        a,
        fixture,
        change: [/here[^]*/, moves(label, 'Bee* text\n\n> # no place')],
      });
      expect(trip.linked).toEqual([BOTH, []]);
      expect(trip.reasons.flat()).toContain('footnote-half');
      expect(trip.again).toContain('here[^fn1] now and then[^cf1]');
      expect(trip.again).toContain('Bee text');
    },
  );

  it('moves in neither where the item that it leaves refuses it', async () => {
    const trip = await roundTrip({
      a,
      fixture,
      change: [/Look[^]*/, (found) => `> # no place\n\n${moves('fn2', 'Bee* text')(found)}`],
    });
    expect(trip.linked).toEqual([BOTH, []]);
    expect(trip.reasons.flat()).toContain('footnote-half');
  });

  it('goes into no new document where the item that it leaves refuses it', async () => {
    const trip = await roundTrip({
      a,
      fixture,
      change: [
        /Look[^]*/,
        (found) =>
          `> # no place\n\n${found.replace('[^fn2]', '').replace('# Beta', '# New\n\nWords[^fn2]\n\n# Beta')}`,
      ],
    });
    expect(trip.titles).toEqual(['Alpha', 'Beta']);
    expect(trip.linked).toEqual([BOTH, []]);
    expect(trip.reasons.flat()).toContain('footnote-half');
  });

  it('is no other one with its number, which goes though the new one is refused', async () => {
    const trip = await roundTrip({
      a,
      fixture,
      change: [
        /then\[\^cf1\][^]*/,
        (found) => moves('cf1', 'Bee* text\n\n> # no place')(found).replace('inline', 'other'),
      ],
    });
    expect(trip.text[0]).toBe('See the old here now and then we go');
    expect(trip.reasons.flat()).not.toContain('footnote-half');
  });

  it('comes to the other item where the one that it leaves has a new title or is another', async () => {
    const trip = await roundTrip({
      a,
      fixture,
      change: [/Alpha[^]*/, (found) => moves('fn1', 'Bee* text')(found.replace('Alpha', 'Gamma'))],
    });
    expect(trip.linked[1]).toEqual(['Bee: First words']);
    expect(trip.reasons.flat()).not.toContain('footnote-half');
    expect(trip.reasons.flat()).toContain('renamed-or-new');
  });

  it('comes to the other item where the one that it leaves has a fix to pick', async () => {
    const trip = await roundTrip({
      a,
      fixture,
      change: [/# Alpha[^]*/, () => '# Beta\n\nBee[^fn1] text\n\n[^fn1]: First words'],
    });
    expect(trip.linked[1]).toEqual(['Bee: First words']);
    expect(trip.reasons.flat()).toContain('section-gone');
  });
});

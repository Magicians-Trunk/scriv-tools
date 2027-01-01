import { describe, expect, it } from 'vite-plus/test';
import { linkTo, LINKS, multiMarkdown } from '../../test/compile-project.ts';
import { PARA } from '../../test/rtf-builder.ts';
import { bare, roundTrip } from '../../test/round-trip.ts';
import type { Trip } from '../../test/round-trip.ts';

/** The round trip of a project whose headings go by name. */
const renamed = (trip: Trip) =>
  roundTrip({ fixture: { format: multiMarkdown(bare), compile: LINKS }, ...trip });

/** What a person does with a link to the heading: gives it the new name, or leaves it. */
const FOLLOWS = ['[ref1]', '[Smith]'] as const;
const KEPT = ['', ''] as const;

/** The change of a heading that has no label. */
const FIRST = /^# Same$/m;

describe('the new name of a typed heading that repeats another', () => {
  const typed = {
    a: { title: '', text: '# Same\\\none' },
    b: { title: '', text: '# Same\\\ntwo' },
  };

  it.each(['# Other', '# Other [ref1]'])('goes in the text without the label: %s', async (now) => {
    const trip = await renamed({ ...typed, change: ['# Same [ref1]', now] });
    expect(trip.reasons).toEqual([undefined]);
    expect(trip.beta).toEqual(['Other', 'two']);
    expect(trip.again).toBe('# Same\none\n\n# Other\ntwo');
  });

  it('takes the label off the one after it', async () => {
    const trip = await renamed({ ...typed, change: [FIRST, () => '# Other'] });
    expect(trip.reasons).toEqual([undefined]);
    expect(trip.again).toBe('# Other\none\n\n# Same\ntwo');
  });
});

describe('the new name of a title that repeats another', () => {
  const a = { title: 'Same', text: 'one' };
  const b = { title: 'Same', text: 'two' };
  const more = [{ id: 'C', title: 'Same', text: 'three' }];

  it.each(['# Other', '# Other [ref1]'])('goes in the title: %s', async (now) => {
    const trip = await renamed({ a, b, more, change: ['# Same [ref1]', now] });
    expect(trip.reasons).toEqual([undefined]);
    expect(trip.titles).toEqual(['Same', 'Other', 'Same']);
    expect(trip.again).toBe('# Same\n\none\n\n# Other\n\ntwo\n\n# Same [ref1]\n\nthree');
  });

  it('goes in the title of the first one, which has no label', async () => {
    const trip = await renamed({ a, b, more, change: [FIRST, () => '# Other'] });
    expect(trip.titles).toEqual(['Other', 'Same', 'Same']);
    expect(trip.again).toBe('# Other\n\none\n\n# Same\n\ntwo\n\n# Same [ref1]\n\nthree');
  });

  it('goes in beside a change of the text', async () => {
    const change = ['# Same [ref1]\n\ntwo', '# Other [ref1]\n\ntwo more'] as const;
    const trip = await renamed({ a, b, change });
    expect([trip.titles, trip.beta]).toEqual([['Same', 'Other'], ['two more']]);
  });

  it('can be the name of another heading, which gives it a label', async () => {
    const trip = await renamed({ a, b: { ...b, title: 'Beta' }, change: ['# Beta', '# Same'] });
    expect(trip.titles).toEqual(['Same', 'Same']);
    expect(trip.again).toBe('# Same\n\none\n\n# Same [ref1]\n\ntwo');
  });

  it('goes in where the heading ends the file', async () => {
    const trip = await renamed({ a, b: { ...b, text: '' }, change: ['# Same [ref1]', '# Other'] });
    expect(trip.titles).toEqual(['Same', 'Other']);
  });

  it('goes in beside a typed heading of another level and a new item', async () => {
    const parted = { title: 'Same', text: '## Part\\\none' };
    const change = ['# Same [ref1]\n\ntwo', '# Other\n\ntwo\n\n# New\n\nmore'] as const;
    const trip = await renamed({ a: parted, b, change });
    expect(trip.titles).toEqual(['Same', 'Other', 'New']);
    expect(trip.again).toBe('# Same\n\n## Part\none\n\n# Other\n\ntwo\n\n# New\n\nmore');
  });

  it('is no change where only the label went', async () => {
    const trip = await renamed({ a, b, change: ['# Same [ref1]', '# Same'] });
    expect(trip.reasons).toEqual([]);
    expect(trip.again).toBe(trip.compiled);
  });

  it('leaves a label that the compile did not write in the title', async () => {
    const trip = await renamed({ a, b, change: ['# Same [ref1]', '# Other [ref7]'] });
    expect(trip.titles).toEqual(['Same', 'Other [ref7]']);
  });
});

describe('a link to a heading that has a new name', () => {
  const a = { title: 'Same', text: `${linkTo('B', 'to B')} ${linkTo('A', 'to A')}` };
  const b = { title: 'Same', text: 'two' };

  it('follows the names and the labels', async () => {
    const trip = await renamed({ a, b, change: [FIRST, () => '# Other'] });
    expect(trip.compiled).toBe('# Same\n\n[to B][ref1] [to A][Same]\n\n# Same [ref1]\n\ntwo');
    expect(trip.reasons).toEqual([undefined]);
    expect(trip.again).toBe('# Other\n\n[to B][Same] [to A][Other]\n\n# Same\n\ntwo');
  });

  it.each([
    ['a definition of the text', '[see][Smith]\n\n[Smith]: https://example.com/smith', KEPT],
    ['code', '`[see][Smith]`', FOLLOWS],
    ['a block of code', '```\n[see][Smith]\n```', FOLLOWS],
    ['words that were there before', '[see][Smith]', KEPT],
  ])('leaves the new name as it is in %s', async (_, typed, [name, put]) => {
    const trip = await renamed({
      a,
      b,
      more: [{ id: 'C', title: 'Notes', text: typed.replaceAll('\n', PARA) }],
      change: [
        /\[ref1\][^]*# Same \[ref1\]/,
        (found) => found.replace(name, put).replace('Same [ref1]', 'Smith'),
      ],
    });
    expect(trip.compiled).toContain(typed);
    expect(trip.reasons).toEqual([undefined]);
    expect(trip.titles).toEqual(['Same', 'Smith', 'Notes']);
    expect(trip.again).toContain(typed);
  });

  it('can have the new name in the file already', async () => {
    const trip = await renamed({
      a,
      b: { ...b, title: 'Beta' },
      change: [/\[Beta\]([^]*)# Beta/, () => '[Gamma] [to A][Same]\n\n# Gamma'],
    });
    expect(trip.reasons).toEqual([undefined]);
    expect(trip.titles).toEqual(['Same', 'Gamma']);
    expect(trip.again).toBe(trip.file);
  });
});

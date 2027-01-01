import { describe, expect, it } from 'vite-plus/test';
import { noted, roundTrip } from '../../test/round-trip.ts';
import { footnote, link, PARA } from '../../test/rtf-builder.ts';

const fixture = { compile: noted };

/** A compiled file with the paragraph `moved` taken out of item A and put after item B's text. */
const toBeta = (moved: string) => (found: string) =>
  found.replace(`\n\n${moved}`, '').replace('Bee text', `Bee text\n\n${moved}`);

describe('a paragraph typed like one with a placeholder', () => {
  it('takes no placeholder of a paragraph that stands, in another item', async () => {
    const trip = await roundTrip({
      a: { text: 'Fig <$projecttitle> of it' },
      fixture,
      change: ['Bee text', 'Bee text\n\nFig Fixture of it too'],
    });
    expect(trip.text).toEqual(['Fig <$projecttitle> of it']);
    expect(trip.beta).toEqual(['Bee text', '', 'Fig Fixture of it too']);
    expect(trip.reasons).toEqual([undefined]);
  });

  it.each([
    ['the number that it prints', 'Fig 1 of it too'],
    ['another number', 'Fig 7 of it too'],
  ])('maps back in another item, with %s', async (_name, typed) => {
    const trip = await roundTrip({
      a: { text: 'Fig <$n> of it' },
      fixture,
      change: ['Bee text', `Bee text\n\n${typed}`],
    });
    expect(trip.text).toEqual(['Fig <$n> of it']);
    expect(trip.beta).toEqual(['Bee text', '', typed]);
    expect(trip.reasons).toEqual([undefined]);
  });

  it('maps back beside it, in its item', async () => {
    const trip = await roundTrip({
      a: { text: 'Fig <$n> of it' },
      fixture,
      change: ['Fig 1 of it', 'Fig 1 of it\n\nFig 1 of it too'],
    });
    expect(trip.text).toEqual(['Fig <$n> of it', '', 'Fig 1 of it too']);
    expect(trip.reasons).toEqual([undefined]);
  });
});

describe('a paragraph with a placeholder that moves to another item', () => {
  it('maps back in both items, where the placeholder prints the same there', async () => {
    const trip = await roundTrip({
      a: { text: `One here${PARA}${PARA}Fig <$n> of it` },
      fixture,
      change: [/\n\nFig 1 of it[^]*/, toBeta('Fig 1 of it')],
    });
    expect(trip.text).toEqual(['One here']);
    expect(trip.beta).toEqual(['Bee text', '', 'Fig <$n> of it']);
    expect(trip.reasons).toEqual([undefined, undefined]);
    expect(trip.again).toBe(trip.file);
  });

  it('maps back in both items, where it moves up from a later item past one that changes', async () => {
    const trip = await roundTrip({
      a: { text: 'One here' },
      more: [{ id: 'C', title: 'Gamma', text: `Cee${PARA}${PARA}Fig <$n> of it` }],
      fixture,
      change: [
        /One here[^]*/,
        (found) =>
          found
            .replace('\n\nFig 1 of it', '')
            .replace('One here', 'One here\n\nFig 1 of it')
            .replace('Bee text', 'Bee words'),
      ],
    });
    expect(trip.text).toEqual(['One here', '', 'Fig <$n> of it']);
    expect(trip.beta).toEqual(['Bee words']);
    expect(trip.reasons).toEqual([undefined, undefined, undefined]);
    expect(trip.again).toBe(trip.file);
  });

  it('is refused in both items, where the placeholder prints otherwise there', async () => {
    const trip = await roundTrip({
      a: { text: `One here${PARA}${PARA}Fig <$title> of it` },
      fixture,
      change: [/\n\nFig Alpha of it[^]*/, toBeta('Fig Alpha of it')],
    });
    expect(trip.text).toEqual(['One here', '', 'Fig <$title> of it']);
    expect(trip.beta).toEqual(['Bee text']);
    expect(trip.reasons.map((reasons) => reasons?.[0])).toEqual([
      'placeholder-words',
      'placeholder-words',
    ]);
  });

  it('is refused in the item that takes it, where the item that gives it is refused', async () => {
    const trip = await roundTrip({
      a: { text: `One${footnote('a note')} here${PARA}${PARA}Fig <$n> of it` },
      more: [{ id: 'C', title: 'Gamma', text: 'Cee <$n>' }],
      fixture,
      change: [
        /One\[\^cf1\][^]*/,
        (found) =>
          toBeta('Fig 1 of it')(found)
            .replace('One[^cf1] here', 'One here')
            .replace('Cee 2', 'Cee 9[^cf1]'),
      ],
    });
    expect(trip.text).toEqual(['One{a note} here', '', 'Fig <$n> of it']);
    expect(trip.beta).toEqual(['Bee text']);
    expect(trip.reasons[2]).toEqual(['placeholder-words', 'paragraph-half']);
  });

  it('is refused in the item that takes it, where the other is refused for another reason', async () => {
    const trip = await roundTrip({
      a: { text: `One${footnote('a note')} here${PARA}${PARA}Fig <$n> of it` },
      more: [{ id: 'C', title: 'Gamma', text: 'Cee text' }],
      fixture,
      change: [
        /One\[\^cf1\][^]*/,
        (found) =>
          toBeta('Fig 1 of it')(found)
            .replace('One[^cf1] here', 'One here')
            .replace('Cee text', 'Cee text[^cf1]\n\n<div>x</div>'),
      ],
    });
    expect(trip.text).toEqual(['One{a note} here', '', 'Fig <$n> of it']);
    expect(trip.beta).toEqual(['Bee text']);
    expect(trip.reasons[2]).toEqual(['paragraph-half']);
  });
});

describe('a linked footnote with a placeholder that moves to another item', () => {
  it('is refused in both items for the placeholder, where it prints otherwise there', async () => {
    const trip = await roundTrip({
      a: {
        text: `See ${link('scrivcmt://C1', 'here')} now`,
        comment: { id: 'C1', text: 'Page <$title> of it', footnote: true },
      },
      fixture,
      change: [
        /See here\[\^fn1\][^]*/,
        (found) => found.replace('here[^fn1]', 'here').replace('Bee text', 'Bee text[^fn1]'),
      ],
    });
    expect(trip.text).toEqual(['See here now']);
    expect(trip.linked).toEqual([['here: Page <$title> of it'], []]);
    expect(trip.reasons).toEqual(
      Array.from({ length: 4 }, () => ['placeholder-words', 'footnote-half']),
    );
  });
});

/** Item B, with a plain paragraph last. */
const plain = { text: `Bee${PARA}${PARA}Plain words here` };

/** A compiled file with A's last paragraph, `moved`, and B's last one trading places. */
const swapped = (moved: string) => (found: string) =>
  found
    .replace(moved, '\u0000')
    .replace('Plain words here', moved)
    .replace('\u0000', 'Plain words here');

describe('a paragraph with a placeholder that trades places with one of another item', () => {
  it.each([
    ['<$n>', 'Fig <$n> of it', 'Fig 1 of it'],
    ['<$projecttitle>', 'Fig <$projecttitle> of it', 'Fig Fixture of it'],
  ])('keeps %s in the item that takes it', async (_name, text, printed) => {
    const trip = await roundTrip({
      a: { text: `One here${PARA}${PARA}${text}` },
      b: plain,
      fixture,
      change: [/One here[^]*/, swapped(printed)],
    });
    expect(trip.text).toEqual(['One here', '', 'Plain words here']);
    expect(trip.beta).toEqual(['Bee', '', text]);
    expect(trip.reasons).toEqual([undefined, undefined]);
    expect(trip.again).toBe(trip.file);
  });

  it('keeps <$n> in the item that takes it, with a footnote', async () => {
    const trip = await roundTrip({
      a: { text: `One here${PARA}${PARA}Fig <$n> of${footnote('nn')} it` },
      b: plain,
      fixture,
      change: [/One here[^]*/, swapped('Fig 1 of[^cf1] it')],
    });
    expect(trip.text).toEqual(['One here', '', 'Plain words here']);
    expect(trip.beta).toEqual(['Bee', '', 'Fig <$n> of{nn} it']);
    expect(trip.again).toBe(trip.file);
  });

  it('is refused in both items, where the placeholder prints otherwise there', async () => {
    const trip = await roundTrip({
      a: { text: `One here${PARA}${PARA}Fig <$title> of it` },
      b: plain,
      fixture,
      change: [/One here[^]*/, swapped('Fig Alpha of it')],
    });
    expect(trip.text).toEqual(['One here', '', 'Fig <$title> of it']);
    expect(trip.beta).toEqual(['Bee', '', 'Plain words here']);
    expect(trip.reasons.map((reasons) => reasons?.[0])).toEqual([
      'placeholder-words',
      'placeholder-words',
    ]);
  });
});

describe('two paragraphs with placeholders that become one', () => {
  it('are refused, since the second placeholder cannot be told', async () => {
    const trip = await roundTrip({
      a: { text: `Page <$projecttitle> one${PARA}${PARA}Fig <$projecttitle> two` },
      fixture,
      change: ['Fixture one\n\nFig', 'Fixture one\nFig'],
    });
    expect(trip.text).toEqual(['Page <$projecttitle> one', '', 'Fig <$projecttitle> two']);
    expect(trip.reasons).toEqual([['placeholder-words'], ['placeholder-words']]);
  });
});

describe('a move of a paragraph with a placeholder, where the other item has its own reasons', () => {
  it('gives the item that gives it the reason of the move, and the other its own', async () => {
    const trip = await roundTrip({
      a: { text: `One here${PARA}${PARA}Fig <$n> of it` },
      fixture,
      change: [
        /\n\nFig 1 of it[^]*/,
        (found) =>
          toBeta('Fig 1 of it')(found).replace(/Fig 1 of it$/, 'Fig 1 of it\n\n```\ncode\n```'),
      ],
    });
    expect(trip.text).toEqual(['One here', '', 'Fig <$n> of it']);
    expect(trip.beta).toEqual(['Bee text']);
    expect(trip.reasons[0]).toEqual(['paragraph-half']);
    expect(trip.reasons.slice(1).flat()).not.toContain('placeholder-words');
    expect(trip.reasons.slice(1).flat()).toContain('compiles-otherwise');
  });
});

/** Paragraphs of an item, with an empty one between each two. */
const paragraphs = (...texts: string[]) => texts.join(`${PARA}${PARA}`);

describe('a paragraph with a placeholder edited in place, where a paragraph it reads like went', () => {
  it('keeps its own placeholder, where the one that went was of another item', async () => {
    const trip = await roundTrip({
      a: { text: paragraphs('One here', 'Fig <$n> one two') },
      b: { text: paragraphs('Bee', 'Fig <$n> alpha beta gamma delta') },
      fixture,
      change: [
        /Fig 1 one two[^]*/,
        (found) =>
          found
            .replace('Fig 1 one two', 'Fig 1 alpha beta gamma delta')
            .replace('\n\nFig 2 alpha beta gamma delta', ''),
      ],
    });
    expect(trip.text).toEqual(['One here', '', 'Fig <$n> alpha beta gamma delta']);
    expect(trip.beta).toEqual(['Bee']);
    expect(trip.reasons).toEqual([undefined, undefined]);
  });

  it('stays plain, where it held no placeholder', async () => {
    const trip = await roundTrip({
      a: { text: paragraphs('One here', 'Beta one two') },
      b: { text: paragraphs('Bee', '<$title> alpha beta gamma delta') },
      fixture,
      change: [
        /Beta one two[^]*/,
        (found) =>
          found
            .replace(/\n\nBeta alpha beta gamma delta$/, '')
            .replace('Beta one two', 'Beta alpha beta gamma delta'),
      ],
    });
    expect(trip.text).toEqual(['One here', '', 'Beta alpha beta gamma delta']);
    expect(trip.beta).toEqual(['Bee']);
    expect(trip.reasons).toEqual([undefined, undefined]);
  });
});

describe('a paragraph with a placeholder that moves to another item with other words', () => {
  it('is refused in both items, where the placeholder words come with a word beside them', async () => {
    const trip = await roundTrip({
      a: { text: paragraphs('One here', 'Fig <$n> of the cat', 'Last para here') },
      fixture,
      change: [
        /\n\nFig 1 of the cat[^]*/,
        (found) =>
          found
            .replace('\n\nFig 1 of the cat', '')
            .replace('Bee text', 'Bee text\n\nFig 1 swims across a very wide river today'),
      ],
    });
    expect(trip.text).toEqual(['One here', '', 'Fig <$n> of the cat', '', 'Last para here']);
    expect(trip.beta).toEqual(['Bee text']);
    expect(trip.reasons).toEqual([['placeholder-words'], ['placeholder-words']]);
  });

  it('maps back as a deletion and new words, where the placeholder words come alone', async () => {
    const trip = await roundTrip({
      a: { text: paragraphs('One here', 'Fig <$n> of the cat') },
      fixture,
      change: [
        /\n\nFig 1 of the cat[^]*/,
        (found) =>
          found
            .replace('\n\nFig 1 of the cat', '')
            .replace('Bee text', 'Bee text\n\nAt 1 a fish swims'),
      ],
    });
    expect(trip.text).toEqual(['One here']);
    expect(trip.beta).toEqual(['Bee text', '', 'At 1 a fish swims']);
    expect(trip.reasons).toEqual([undefined, undefined]);
  });
});

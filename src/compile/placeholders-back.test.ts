import { describe, expect, it } from 'vite-plus/test';
import { noted, roundTrip } from '../../test/round-trip.ts';
import { footnote, link, PARA } from '../../test/rtf-builder.ts';

const fixture = { compile: noted };

/** A comment that words of the text link to, as a footnote. */
const comment = { id: 'C1', text: 'Linked', footnote: true };

/** A compiled file with the footnote of item A's first paragraph moved to item B. */
const toBeta = (found: string) =>
  found.replace('One[^cf1] two', 'One two').replace('Bee text', 'Bee text[^cf1]');

/** Words that link to the comment. */
const linked = (words: string) => link('scrivcmt://C1', words);

describe('a placeholder of an item', () => {
  it('stays where an inline footnote moves in its paragraph', async () => {
    const trip = await roundTrip({
      a: { text: `Fig <$n> one${footnote('a note')} two three` },
      fixture,
      change: ['one[^cf1] two', 'one two[^cf1]'],
    });
    expect(trip.text).toEqual(['Fig <$n> one two{a note} three']);
    expect(trip.reasons).toEqual([undefined]);
  });

  it('stays where a new footnote comes right after its words', async () => {
    const trip = await roundTrip({
      a: { text: 'Fig <$n> one two' },
      fixture,
      change: [/Fig 1 one[^]*/, (found) => `${found.replace('Fig 1', 'Fig 1[^x]')}\n\n[^x]: hi`],
    });
    expect(trip.text).toEqual(['Fig <$n>{hi} one two']);
  });

  it('stays where a linked footnote goes', async () => {
    const trip = await roundTrip({
      a: { text: `Fig <$n> one ${linked('here')} two`, comment },
      fixture,
      change: [
        /here\[\^fn1\][^]*/,
        (found) => found.replace('[^fn1]', '').replace(/\n\n\[\^fn1\].*/, ''),
      ],
    });
    expect(trip.text).toEqual(['Fig <$n> one here two']);
    expect(trip.comments).toEqual([]);
  });

  it('stays in the words that a linked footnote links to, where its marker moves on', async () => {
    const trip = await roundTrip({
      a: { text: `Fig ${linked('no <$n>')} two`, comment },
      fixture,
      change: ['1[^fn1] two', '1 two[^fn1]'],
    });
    expect(trip.text).toEqual(['Fig no <$n> two']);
    expect(trip.linked[0]).toEqual(['two: Linked']);
  });

  it('takes the link of a linked footnote whose marker moves onto its words', async () => {
    const trip = await roundTrip({
      a: { text: `See ${linked('here')} now <$title> end`, comment },
      fixture,
      change: ['here[^fn1] now Alpha end', 'here now Alpha[^fn1] end'],
    });
    expect(trip.text).toEqual(['See here now <$title> end']);
    expect(trip.linked[0]).toEqual(['<$title>: Linked']);
  });

  it('stays in the text of a footnote that moves', async () => {
    const trip = await roundTrip({
      a: { text: `One${footnote('Page <$title> of it')} two three` },
      fixture,
      change: ['One[^cf1] two', 'One two[^cf1]'],
    });
    expect(trip.text).toEqual(['One two{Page <$title> of it} three']);
  });

  it('stays in the text of a footnote whose other words change as it moves', async () => {
    const trip = await roundTrip({
      a: { text: `One${footnote('Page <$title> of it')} two three` },
      fixture,
      change: [
        /One\[\^cf1\][^]*/,
        (found) => found.replace('One[^cf1] two', 'One two[^cf1]').replace('Alpha of', 'Alpha in'),
      ],
    });
    expect(trip.text).toEqual(['One two{Page <$title> in it} three']);
  });

  it('stays in a paragraph that moves in its item, whose other words change', async () => {
    const trip = await roundTrip({
      a: { text: `One here${PARA}${PARA}Page <$n> of it all` },
      fixture,
      change: ['One here\n\nPage 1 of it all', 'Page 1 of it there\n\nOne here'],
    });
    expect(trip.text).toEqual(['Page <$n> of it there', '', 'One here']);
  });

  it('stays in a paragraph that moves to another item', async () => {
    const trip = await roundTrip({
      a: { text: `One here${PARA}${PARA}Page <$projecttitle> of it` },
      fixture,
      change: [
        /\n\nPage Fixture of it[^]*/,
        (found) =>
          found
            .replace('\n\nPage Fixture of it', '')
            .replace('Bee text', 'Bee text\n\nPage Fixture of it'),
      ],
    });
    expect(trip.text).toEqual(['One here']);
    expect(trip.beta).toEqual(['Bee text', '', 'Page <$projecttitle> of it']);
  });

  it('stays where the compile writes it as it is, as one it does not know', async () => {
    const trip = await roundTrip({
      a: { text: `Fig <$nosuch> one${footnote('a note')} two` },
      fixture,
      change: ['one[^cf1] two', 'one two[^cf1]'],
    });
    expect(trip.text).toEqual(['Fig <$nosuch> one two{a note}']);
  });

  it('stays escaped, as the compile writes it', async () => {
    const trip = await roundTrip({
      a: { text: `Fig \\\\<$n> one${footnote('a note')} two` },
      fixture,
      change: ['one[^cf1] two', 'one two[^cf1]'],
    });
    expect(trip.file).toContain('Fig <$n> one two[^cf1]');
    expect(trip.text).toEqual(['Fig \\<$n> one two{a note}']);
  });

  it('stays in the text of a footnote that moves to another item, whose other words change', async () => {
    const trip = await roundTrip({
      a: { text: `One${footnote('Page <$projecttitle> of it')} two` },
      fixture,
      change: [/One\[\^cf1\][^]*/, (found) => toBeta(found).replace('Fixture of', 'Fixture in')],
    });
    expect(trip.text).toEqual(['One two']);
    expect(trip.beta).toEqual(['Bee text{Page <$projecttitle> in it}']);
  });

  it.each([
    ['reads as HTML', '<div> Fig <$n>'],
    ['holds the text of a marker', 'Fig <$n> see [^x] here'],
  ])('stays where another paragraph of the item %s', async (_name, other) => {
    const trip = await roundTrip({
      a: { text: `${other}${PARA}${PARA}One${footnote('a note')} two` },
      fixture,
      change: ['One[^cf1] two', 'One two[^cf1]'],
    });
    expect(trip.text).toEqual([other, '', 'One two{a note}']);
    expect(trip.reasons).toEqual([undefined]);
  });
});

describe('a word glued to the words of a placeholder', () => {
  it('changes on its own, and keeps the placeholder', async () => {
    const trip = await roundTrip({
      a: { text: 'The <$n>th page.' },
      change: ['The 1th page.', 'The 1st page.'],
    });
    expect(trip.reasons).toEqual([undefined]);
    expect(trip.text).toEqual(['The <$n>st page.']);
    expect(trip.beta).toEqual(['Bee text']);
    expect(trip.again).toBe(trip.file);
  });

  it.each([
    ['takes in the words too', 'The 2nd page.'],
    ['puts a digit after them', 'The 10th page.'],
    ['puts a digit before them', 'The 21th page.'],
    ['puts the same digit beside them', 'The 11th page.'],
  ])('is refused where the change %s', async (_name, now) => {
    const trip = await roundTrip({
      a: { text: 'The <$n>th page.' },
      change: ['The 1th page.', now],
    });
    expect(trip.reasons).toEqual([['placeholder-words']]);
    expect(trip.text).toEqual(['The <$n>th page.']);
  });
});

describe('a word that holds two placeholders', () => {
  it('is refused, since where each value ends cannot be told', async () => {
    const trip = await roundTrip({
      a: { text: 'Page <$n>.<$n>th here.' },
      change: ['Page 1.2th here.', 'Page 1.2st here.'],
    });
    expect(trip.reasons).toEqual([['placeholder-words']]);
    expect(trip.text).toEqual(['Page <$n>.<$n>th here.']);
  });
});

describe('a change to the words of a placeholder', () => {
  it.each([
    ['with a footnote that moves', 'Fig 1 one[^cf1] two', 'Fig 2 one two[^cf1]'],
    ['that takes them out as a footnote moves', 'Fig 1 one[^cf1] two', 'Fig one two[^cf1]'],
  ])('is refused, %s', async (_name, was, now) => {
    const trip = await roundTrip({
      a: { text: `Fig <$n> one${footnote('a note')} two` },
      fixture,
      change: [was, now],
    });
    expect(trip.text).toEqual(['Fig <$n> one{a note} two']);
    expect(trip.reasons).toEqual([['placeholder-words']]);
  });

  it('is refused where a new footnote comes inside them', async () => {
    const trip = await roundTrip({
      a: { title: 'my title', text: `See${footnote('a note')} now <$title> end` },
      fixture,
      change: [
        /See\[\^cf1\][^]*/,
        (found) => `${found.replace('my title', 'my[^x] title')}\n\n[^x]: hi`,
      ],
    });
    expect(trip.text).toEqual(['See{a note} now <$title> end']);
    expect(trip.reasons).toEqual([['placeholder-words'], ['placeholder-words']]);
  });

  it('is refused where a linked footnote moves inside them', async () => {
    const trip = await roundTrip({
      a: { title: 'my title', text: `See ${linked('here')} now <$title> end`, comment },
      fixture,
      change: ['here[^fn1] now my title end', 'here now my[^fn1] title end'],
    });
    expect(trip.text).toEqual(['See here now <$title> end']);
    expect(trip.reasons).toEqual([['placeholder-words']]);
    expect(trip.report.changes[0]!.reasons).toEqual([
      expect.stringContaining('A placeholder writes these words, and the change touches them'),
    ]);
  });

  it('is refused in the text of a footnote that moves, though with no reason of its own', async () => {
    const trip = await roundTrip({
      a: { text: `One${footnote('Page <$title> of it')} two three` },
      fixture,
      change: [
        /One\[\^cf1\][^]*/,
        (found) => found.replace('One[^cf1] two', 'One two[^cf1]').replace('Alpha of', 'Beta of'),
      ],
    });
    expect(trip.text).toEqual(['One{Page <$title> of it} two three']);
    expect(trip.reasons.flat()).toContain('compiles-otherwise');
  });

  it('is refused in both items, in the text of a footnote that moves to the other', async () => {
    const trip = await roundTrip({
      a: { text: `One${footnote('Page <$projecttitle> of it')} two` },
      fixture,
      change: [/One\[\^cf1\][^]*/, (found) => toBeta(found).replace('Fixture of', 'Other of')],
    });
    expect(trip.text).toEqual(['One{Page <$projecttitle> of it} two']);
    expect(trip.beta).toEqual(['Bee text']);
    expect(trip.reasons).toEqual(
      Array.from({ length: 4 }, () => ['placeholder-words', 'footnote-half']),
    );
  });

  it('is refused where two placeholders print as one word in a footnote that moves', async () => {
    const trip = await roundTrip({
      a: { text: `One${footnote('Fig <$n><$n> here')} two three` },
      fixture,
      change: ['One[^cf1] two', 'One two[^cf1]'],
    });
    expect(trip.text).toEqual(['One{Fig <$n><$n> here} two three']);
    expect(trip.reasons).toEqual([['placeholder-words']]);
  });

  it('is refused where two placeholders print as one word, and a footnote moves', async () => {
    const trip = await roundTrip({
      a: { text: `Fig <$n><$n> one${footnote('a note')} two` },
      fixture,
      change: ['one[^cf1] two', 'one two[^cf1]'],
    });
    expect(trip.text).toEqual(['Fig <$n><$n> one{a note} two']);
    expect(trip.reasons).toEqual([['placeholder-words']]);
  });
});

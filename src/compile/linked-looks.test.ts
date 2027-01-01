import { describe, expect, it } from 'vite-plus/test';
import { again, taken } from '../../test/ingest-again.ts';
import { bare, roundTrip } from '../../test/round-trip.ts';
import { annotation, link as field } from '../../test/rtf-builder.ts';
import type { CompileXml } from './compile-xml.ts';

const ADDRESS = 'https://example.com';
const HELD = `See ${field(ADDRESS, 'a {\\b big} page')} now`;

/** Compile settings that write links, and bold and italics between their marks. */
function marked(settings: CompileXml): void {
  settings.projectSettings.options.convertLinksToMmd = true;
  settings.projectSettings.options.convertRichTextToMmd = { convert: true };
}

/** Compile settings that keep annotations. */
function keepsAnnotations({ projectSettings }: CompileXml): void {
  projectSettings.options.removeAnnotations = false;
}

/** A round trip of item A with this text, in which the file's text changes to another. */
const edited = (a: string, was: string, now: string) =>
  roundTrip({ a: { text: a }, fixture: { format: bare, compile: marked }, change: [was, now] });

describe('a link with a look on some of its words', () => {
  it.each([
    ['a word beside it', 'See [', 'Read ['],
    ['a word after it', 'now', 'then'],
    ['its plain words', ' page]', ' site]'],
    ['its bold words', '**big**', '**small**'],
    ['its bold words, and a plain word beside them', 'a **big**', 'one **small**'],
    ['the words on both sides of its start', 'See [a **big**', 'Read **it** [one **big**'],
    [
      'the words on both sides of its end',
      'big** page](https://example.com) now',
      'big** site](https://example.com) or *then*',
    ],
    ['bold that goes', '**big**', 'big'],
    ['italics in the place of bold', '**big**', '*big*'],
    ['italics beside bold', ' page]', ' *page*]'],
    ['bold and italics on one word', '**big**', '***big***'],
    ['bold on each of its words', '[a **big** page]', '[**a big page**]'],
    ['bold on a part of a word', '**big**', '**b**ig'],
    ['words in it that come in bold', ' page]', ' page **more**]'],
    ['a plain word that parts it in two', '**big** page', `**big**](${ADDRESS}) or [page`],
    ['its end, which leaves it', ' page](https://example.com)', '](https://example.com) page'],
    ['a new paragraph with such a link', ' now', ` now\n\nGo [to *the* **last**](${ADDRESS}).`],
  ])('takes in %s', async (_, was, now) => {
    const back = await edited(HELD, was, now);
    expect(back.reasons.flat().filter(Boolean)).toEqual([]);
    expect(back.again).toBe(back.file);
  });

  it('takes in bold on some of the words of a plain link', async () => {
    const back = await edited(`See ${field(ADDRESS, 'a big page')} now`, 'big', '**big**');
    expect(back.reasons.flat().filter(Boolean)).toEqual([]);
    expect(back.again).toBe(back.file);
  });
});

/** A round trip of a link to `a big page`, in a compile that converts no links. */
const written = (was: string, now: string) =>
  roundTrip({
    a: { text: `See ${field(ADDRESS, 'a big page')} now` },
    fixture: { format: bare },
    change: [was, now],
  });

describe('the words of a link that the compile writes as text alone', () => {
  it('stay in the link beside an annotation that the compile keeps', async () => {
    const back = await roundTrip({
      a: { text: `See ${annotation('a note')} and ${field(ADDRESS, 'a big page')} now` },
      fixture: { format: bare, compile: keepsAnnotations },
      change: ['big', 'small'],
    });
    expect(back.reasons.flat().filter(Boolean)).toEqual([]);
    expect(back.links).toEqual(['a small page']);
  });

  it.each([
    ['its middle word', 'big', 'small', ['a small page']],
    ['its first word', 'a big', 'the big', ['the big page']],
    ['its last word', 'page', 'site', ['a big site']],
    ['all of its words, which takes the link out', 'a big page', 'that', []],
    ['a word that comes in it', 'big page', 'big new page', ['a big new page']],
    ['none of them, which takes the link out', ' a big page', '', []],
  ])('stay in one link, where the file changes %s', async (_, was, now, links) => {
    const back = await written(was, now);
    expect(back.reasons.flat().filter(Boolean)).toEqual([]);
    expect(back.again).toBe(back.file);
    expect(back.links).toEqual(links);
  });
});

describe.each([
  ['converts links', true],
  ['converts no links', false],
])('an ingest by rules of a link with styled words, where the compile %s', (_, links) => {
  const PAGE = `See [the **big** page](${ADDRESS}) now.\n`;

  /** A second ingest of `now`, after a first of `was`, and a third of the same. */
  async function second(was: string, now: string) {
    const project = await taken({ 'a.md': was }, (made) => {
      made.compileSettings!.projectSettings.options.convertLinksToMmd = links;
    });
    const same = await again(project);
    expect(same).toMatchObject({ leftOut: [], changedItems: 0 });
    const result = await again(project, { 'a.md': now });
    return { result, settled: await again(project) };
  }

  it.each([
    ['a word beside it', PAGE, 'See', 'Read'],
    ['its bold word', PAGE, '**big**', '**small**'],
    ['its plain word', PAGE, 'page', 'site'],
    ['italics in the place of bold', PAGE, '**big**', '*big*'],
    ['code in the place of bold', PAGE, '**big**', '`big`'],
    ['bold on a word of a plain link', PAGE.replaceAll('**', ''), 'big', '**big**'],
    ['a mix', PAGE, 'the **big** page', 'the *very* **big** `page` now'],
    ['a new paragraph', 'One.\n', 'One.\n', `One.\n\n${PAGE.replace('page', '`page` *x*')}`],
  ])('takes in %s', async (__, was, from, to) => {
    const now = was.replace(from, to);
    const { result, settled } = await second(was, now);
    expect(result).toMatchObject({ leftOut: [], changedItems: 1 });
    const words = now.replaceAll(/\[([^\]]*)\]\([^)]*\)/g, '$1');
    expect(result.files['a.md']).toBe(links ? now : words);
    expect(settled).toMatchObject({ leftOut: [], changedItems: 0 });
  });
});

describe('an ingest by rules of a look on words that stay', () => {
  it.each([
    ['bold on a plain word', 'See the page now.\n', 'the', '**the**'],
    ['italics on a plain word', 'See the page now.\n', 'the', '*the*'],
    ['a character style of the format', 'See the page now.\n', 'the', '<kbd>the</kbd>'],
    ['italics in the place of bold', 'See **the** page now.\n', '**the**', '*the*'],
    ['bold in the place of italics', 'See *the* page now.\n', '*the*', '**the**'],
    ['no bold', 'See **the** page now.\n', '**the**', 'the'],
  ])('takes in %s', async (_, was, from, to) => {
    const project = await taken({ 'a.md': was });
    const now = was.replace(from, to);
    const result = await again(project, { 'a.md': now });
    expect(result).toMatchObject({ leftOut: [], changedItems: 1, files: { 'a.md': now } });
    expect(await again(project)).toMatchObject({ leftOut: [], changedItems: 0 });
  });
});

describe('an ingest by rules of bold that goes on across the edge of a link', () => {
  it.each([
    [
      'before it',
      'See **so [the page](https://a.test)** now.\n',
      'See **so** [**the page**](https://a.test) now.\n',
    ],
    [
      'after it',
      'See **[the page](https://a.test) big** now.\n',
      'See [**the page**](https://a.test) **big** now.\n',
    ],
    [
      'on both sides of it',
      'See **so [the page](https://a.test) big** now.\n',
      'See **so** [**the page**](https://a.test) **big** now.\n',
    ],
  ])('compiles to Markdown that reads as the file, %s', async (_, was, compiledAs) => {
    const project = await taken({ 'a.md': was }, (made) => {
      made.compileSettings!.projectSettings.options.convertLinksToMmd = true;
    });
    const unchanged = await again(project, { 'a.md': was });
    expect(unchanged).toMatchObject({
      leftOut: [],
      changedItems: 0,
      files: { 'a.md': compiledAs },
    });
    const result = await again(project, { 'a.md': was.replace('page', 'site') });
    expect(result).toMatchObject({
      leftOut: [],
      changedItems: 1,
      files: { 'a.md': compiledAs.replace('page', 'site') },
    });
  });
});

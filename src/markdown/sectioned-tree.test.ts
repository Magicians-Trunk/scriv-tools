import { fromMarkdown } from 'mdast-util-from-markdown';
import { describe, expect, it } from 'vite-plus/test';
import { randomMarkdown } from '../../test/random-markdown.ts';
import { numbers } from '../../test/seeded-binders.ts';
import { gfmFootnote } from 'micromark-extension-gfm-footnote';
import { gfmFootnoteFromMarkdown } from 'mdast-util-gfm-footnote';
import { resolvedReferences } from './link-references.ts';
import { inRun } from './run-reads.ts';
import { SECTIONED_FROM, sectionedTree } from './sectioned-tree.ts';
import type { MarkdownRead } from './sectioned-tree.ts';

/** Reads Markdown, and keeps how many characters each read took in. */
function counting() {
  const lengths: number[] = [];
  const way: MarkdownRead = {
    name: `counting ${Math.random()}`,
    read: (markdown) => {
      lengths.push(markdown.length);
      return whole(markdown);
    },
  };
  return { way, lengths, read: () => lengths.reduce((sum, each) => sum + each, 0) };
}

/** One read of a whole text. */
const whole = (markdown: string) =>
  fromMarkdown(markdown, {
    extensions: [gfmFootnote()],
    mdastExtensions: [gfmFootnoteFromMarkdown(), resolvedReferences],
  });

/** What changes how the text after it reads, or what a reference in the text is. */
const PIECES = [
  '```\n',
  '~~~\n',
  '> ',
  '- ',
  '    ',
  '\n\n',
  '# ',
  '<div>\n',
  '<!-- ',
  '[^n0]: z\n',
  '[w1x]: q "t"\n',
  '[[w1x][]^n0]',
  '[^n1]',
  '10. ',
  '\\',
  '> [q\n> r]: z\n\n[q r]\n',
  '  - > ```\n',
  ' [^n\u00A01] [the\u00A0page] ',
  '\n\n[^n\u00A01]: z\n',
  '\n\n[the\u00A0page]: q\n',
  ' [\u7B2C\u3000\u4E00][] [\u202Fp] ',
  '\n\n[\u7B2C\u3000\u4E00]: q\n\n[\u202FP]: r\n',
  ' [Stra\u00DFe] [\u0130x] [^ a] ',
  '\n\n[STRASSE]: q\n\n[i\u0307X]: r\n\n[^ A]: s\n',
  '- ~~~\n\n[^n1]:note[\n',
];

/** Each space that a label can hold, and that Markdown takes for a letter of it. */
const SPACES = ['\u00A0', '\u202F', '\u3000', '\u2003', '\u2028', '\uFEFF', '\u000B', '\u000C'];

/** A long made-up text, with some of the pieces put in at any place. */
function longText(seed: number): string {
  const next = numbers(seed);
  let text = '';
  for (let at = 0; text.length < SECTIONED_FROM; at += 1) {
    const part = randomMarkdown(seed * 1000 + at).replaceAll('\r', '');
    text += `${part.replace('\uFEFF', '')}${['\n\n', '\n', '\n\n\n'][next(3)]}`;
  }
  for (let times = next(4); times > 0; times -= 1) {
    const at = next(text.length);
    text = `${text.slice(0, at)}${PIECES[next(PIECES.length)]}${text.slice(at)}`;
  }
  return text;
}

/** Sections, each a heading and a paragraph. */
const sections = (count: number, first = 0) =>
  Array.from(
    { length: count },
    (_, at) => `# Title ${first + at}\n\nWords ${first + at} ${'and more '.repeat(20)}end.\n\n`,
  ).join('');

describe('sectionedTree', () => {
  it.each([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])(
    'gives the tree that one read of the whole text gives, seed %i',
    (seed) => {
      const text = longText(seed);
      expect(JSON.stringify(sectionedTree(text, counting().way))).toBe(JSON.stringify(whole(text)));
    },
  );

  it('resolves a reference by a definition in another section, and by the last of two', () => {
    const text = `[one] and [two]\n\n${sections(90)}[one]: a.md "A"\n[two]: b.md\n\n# Last\n\n[one]: c.md\n`;
    expect(sectionedTree(text, counting().way)).toEqual(whole(text));
  });

  it.each(SPACES)('resolves a label that holds the space %j', (space) => {
    for (const label of [
      `the${space}page`,
      `${space}page`,
      `page${space}`,
      `^the${space}note`,
      space,
    ]) {
      const text = `See [${label}] and [w][${label}] here\n\n${sections(90)}[${label}]: a.md\n`;
      expect(sectionedTree(text, counting().way)).toEqual(whole(text));
    }
  });

  it('resolves a label by its words, in any case and with any of Markdown’s own spaces', () => {
    for (const [refers, defines] of [
      ['Stra\u00DFe', 'STRASSE'],
      ['\u1E9E', 'ss'],
      ['\u0130x', 'i\u0307X'],
      ['\u039F\u0394\u039F\u03A3 a', '\u03BF\u03B4\u03BF\u03C2 A'],
      ['the \t page', ' The\nPage '],
      ['^ a', '^ A'],
      ['>b c', '>B C'],
    ]) {
      const text = `See [${refers}] here\n\n${sections(90)}[${defines}]: a.md\n`;
      const tree = sectionedTree(text, counting().way);
      expect(tree).toEqual(whole(text));
      expect(JSON.stringify(tree.children[0])).toContain('a.md');
    }
  });

  it('resolves a label whose capitals are longer than a label can be', () => {
    const label = '\u00DF'.repeat(600);
    const text = `See [${label}] here\n\n${sections(90)}[${label}]: a.md\n`;
    expect(sectionedTree(text, counting().way)).toEqual(whole(text));
  });

  it('ends a list as the whole text does, where code in it is open before a footnote', () => {
    for (const block of ['- ~~~', '1. ```js', '> ~~~', '[^n0]: ~~~', '- a\n\n  ~~~\n  code']) {
      const text = `${sections(90)}${block}\n\n[^n1]:note[\n\n${sections(5)}`;
      expect(sectionedTree(text, counting().way)).toEqual(whole(text));
    }
  });

  it('takes no mark of the text for one of its own, where a footnote follows it', () => {
    const notes = Array.from({ length: 40 }, (_, at) => `Mark[^\uE000] ${at}\n\n[^n${at}]: note`);
    const text = `${sections(90)}${notes.join('\n\n')}\n`;
    expect(sectionedTree(text, counting().way)).toEqual(whole(text));
  });

  it('reads again with the definitions there are, where code holds what looks like one', () => {
    const text = `[one] here\n\n${sections(90)}\`\`\`\n[one]: a.md\n\`\`\`\n`;
    const { way } = counting();
    expect(sectionedTree(text, way)).toEqual(whole(text));
  });

  it('reads a text whole that is short, that has other line ends, or that starts with a mark', () => {
    const long = sections(100);
    for (const text of ['# One\n', long.replaceAll('\n', '\r\n'), `\uFEFF${long}`]) {
      const { way, lengths } = counting();
      expect(sectionedTree(text, way)).toEqual(whole(text));
      expect(lengths).toEqual([text.length]);
    }
  });

  it('reads in a run only the section that changed of a text that it read', async () => {
    const { way, read } = counting();
    const text = sections(400);
    const changed = text.replace('Words 200 ', 'Other words ');
    await inRun(async () => {
      sectionedTree(text, way);
      const first = read();
      for (let at = 0; at < 6; at += 1) {
        sectionedTree(sections(100, 1000 * (at + 1)), way);
      }
      const before = read();
      expect(sectionedTree(changed, way)).toEqual(whole(changed));
      expect(read() - before).toBeLessThan(400);
      expect(first).toBeGreaterThan(0);
    });
  });

  it('gives a tree that the caller can change', () => {
    const { way } = counting();
    const text = sections(100);
    sectionedTree(text, way).children[0]!.position!.start.offset = 7;
    expect(sectionedTree(text, way)).toEqual(whole(text));
  });

  it('reads a text a few times at the most, where a fence never ends', () => {
    const { way, read } = counting();
    const text = `\`\`\`\n${sections(400)}`;
    expect(sectionedTree(text, way)).toEqual(whole(text));
    expect(read()).toBeLessThan(text.length * 4);
  });

  it('holds no section after the run, and none where no run goes on', async () => {
    const { way, read } = counting();
    const text = sections(100);
    await inRun(async () => sectionedTree(text, way));
    const first = read();
    sectionedTree(text, way);
    expect(read()).toBe(2 * first);
    sectionedTree(text, way);
    expect(read()).toBe(3 * first);
  });
});

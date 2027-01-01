import { describe, expect, it } from 'vite-plus/test';
import { link, PARA } from '../../test/rtf-builder.ts';
import { compileOn } from '../../test/setting-trial.ts';
import type { Setup } from '../../test/setting-trial.ts';
import type { Scrformat } from './scrformat.ts';
import { readDocumentText } from '../document/document.ts';

/** A format whose counts take in all the text, as the compile writes it. */
function counting(format: Scrformat) {
  format.statistics = {
    excludeFrontMatter: true,
    excludeBackMatter: true,
    countAllText: true,
    countMainText: true,
    includeFootnotes: false,
  };
}

/** A document called Aside beside the Draft folder, which a title's prefix includes. */
const included = (text: string, where: 'titles' | 'prefix' = 'titles'): Setup => ({
  topLevel: [{ id: 'ASIDE', title: 'Aside', text, section: 'T-HEADING' }],
  format: ({ sectionLayouts }) => {
    const layout = sectionLayouts.find(({ name }) => name === 'Text Section')!;
    layout.titles = where === 'titles' ? { prefix: { text: '<$include:Aside> ' } } : {};
    if (where === 'prefix') {
      layout.prefix = { document: readDocumentText('<$include:Aside>\\par ') };
    }
  },
  text: 'one',
});

/** The image whose file is not there, as a document links it. */
const GONE = String.raw`\{$SCRImageLink[w:1;h:1]=gone.png\}`;

describe('a placeholder that restarts a stream', () => {
  it.each([
    ['<$R> <$R> <$rst_R> <$R>|', 'I II  I|'],
    ['<$l> <$L> <$rst_L> <$l> <$L>', 'a A  b A'],
    ['<$n:Fig> <$RST_Fig><$n:Fig>', '1 1'],
    ['<$N> <$rst_N><$n>', '1 1'],
  ])('reads the capitals of its keyword in %s', async (text, written) => {
    expect((await compileOn({ text })).text).toContain(written);
  });
});

describe('a count beside a reference to a later number', () => {
  it.each(['one two <$n#fig:b> <$n:fig:b> <$wc>', 'one two <$n:fig:b> <$n#fig:b> <$wc>'])(
    'counts the number in %s',
    async (text) => {
      expect((await compileOn({ format: counting, text })).text).toContain('one two 1 1 6');
    },
  );

  it('counts the characters that it is typed with', async () => {
    const { text } = await compileOn({ format: counting, text: 'abcdefghijkl <$cc>' });
    expect(text).toContain('abcdefghijkl 25');
  });
});

describe('a document that a prefix includes', () => {
  it('fills its <$toc> on a line of its own, and leaves it as written in the line of a title', async () => {
    const own = await compileOn(included('<$toc>', 'prefix'));
    expect(own.text).toContain('* [Aside][]\n* [First][]');
    expect(own.leftAsWritten).toEqual([]);
    const title = await compileOn(included('<$toc>'));
    expect(title.text).toContain('<$toc> First');
    expect(title.leftAsWritten).toEqual(['<$toc>']);
  });

  it('warns of an image that is not there, and names what it leaves as written', async () => {
    const { warnings, leftAsWritten } = await compileOn(included(`${GONE} <!$Scr_Cs::7>`));
    expect(warnings.map(({ missingImage }) => missingImage?.path)).toEqual(['gone.png']);
    expect(leftAsWritten).toEqual(['<!$Scr_Cs::7>']);
  });

  it("keeps the paragraphs of a document in a title's prefix", async () => {
    const { text } = await compileOn(included(`one${PARA}two`));
    expect(text).toContain('# # Aside\n\none\ntwo First');
  });
});

describe('a name or an address that the compile can not read', () => {
  it.each(['<$constructor>', '<$toString>', '<$include:file:///100%.txt>'])(
    'leaves %s as written, and says so',
    async (written) => {
      const { text, leftAsWritten } = await compileOn({ text: written });
      expect(text).toContain(written);
      expect(leftAsWritten).toEqual([written]);
    },
  );

  it('stops on a <$linkID> of a document that the compile leaves out', async () => {
    const setup: Setup = {
      topLevel: [{ id: 'ASIDE', title: 'Aside', text: 'x' }],
      text: link('scrivlnk://ASIDE', '<$linkID>'),
    };
    await expect(compileOn(setup)).rejects.toThrow(
      '<$linkID> of a document that the compile leaves out',
    );
  });
});

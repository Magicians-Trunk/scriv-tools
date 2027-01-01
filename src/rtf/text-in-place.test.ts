import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { expectReadsAs } from '../../test/faces.ts';
import { heldFixture } from '../../test/held-fixture.ts';
import { latin1Text } from '../project/files.ts';
import type { RichDocument, RichParagraph } from './rich-text.ts';
import { readRichText } from './rich-text-reader.ts';
import { rewriteRichText } from './rich-text-rewrite.ts';
import { pairChanged } from './text-in-place.ts';

/** A document around `body`, with two fonts, written the way Scrivener writes its words. */
const scrivener = (body: string) =>
  '{\\rtf1\\ansi\\ansicpg1252\\cocoartf2869\n\\cocoatextscaling0\\cocoaplatform0' +
  '{\\fonttbl\\f0\\fswiss\\fcharset0 Helvetica;\\f1\\fnil\\fcharset0 Menlo-Regular;}\n' +
  '{\\colortbl;\\red255\\green255\\blue255;}\n{\\*\\expandedcolortbl;;}\n\\deftab720\n' +
  `\\pard\\pardeftab720\\partightenfactor0\n\n${body}}`;

/** Scrivener's order and spacing, which the writer writes as well. */
const LOOK = '\\f0\\b0\\fs24 \\cf0 \\expnd0\\expndtw0\\kerning0\n';

/** The source with each paragraph's runs' text changed, written over it. */
function rewritten(source: string, change: (document: RichDocument) => void) {
  const document = readRichText(source);
  change(document);
  const written = rewriteRichText(source, document);
  expectReadsAs(readRichText(written), document);
  return written;
}

/** Sets the text of paragraph `paragraph`'s run `run`. */
const say =
  (paragraph: number, run: number, text: string) =>
  ({ paragraphs }: RichDocument) => {
    paragraphs[paragraph]!.content[run]!.text = text;
  };

describe('words changed in a paragraph Scrivener wrote', () => {
  const source = scrivener(`${LOOK}one word\\\n\\f1\\fs22 two words\n\\f0\\fs24 after\\\nlast`);

  it('change only their own bytes, in any run, and words put in or taken out', () => {
    const cases: [number, number, string, string][] = [
      [0, 0, 'one ward', 'one ward\\\n'],
      [0, 0, 'Lone word', 'Lone word\\\n'],
      [0, 0, 'one words', 'one words\\\n'],
      [0, 0, 'one', 'one\\\n'],
      [1, 0, 'two', '\\f1\\fs22 two\n\\f0'],
      [1, 1, 'later', '\n\\f0\\fs24 later\\\n'],
    ];
    for (const [paragraph, run, text, expected] of cases) {
      const written = rewritten(source, say(paragraph, run, text));
      expect(written).toContain(LOOK);
      expect(written).toContain(expected);
      expect(written.length - source.length).toBe(text.length - readLength(source, paragraph, run));
    }
  });

  it('write a character past Windows-1252 with the fallback the `\\uc` there asks for', () => {
    const one = scrivener(`\\uc1 ${LOOK}a\\u8226 ?b\\\nc`);
    expect(rewritten(one, say(0, 0, 'a•→b'))).toContain('a\\u8226 ?\\u8594 ?b\\\nc}');
    expect(rewritten(one, say(0, 0, 'a•c'))).toContain('a\\u8226 ?c\\\nc}');
    expect(rewritten(one, say(0, 0, 'ab'))).toContain(`${LOOK}ab\\\nc}`);
    const hex = scrivener(`\\uc1 ${LOOK}a\\u8226\\'3fb\\\nc`);
    expect(rewritten(hex, say(0, 0, 'a\u2022Xb'))).toContain("a\\u8226\\'3fXb\\\nc}");
  });

  it('keep the fallback of a `\\u` that ends the paragraph before', () => {
    const across = scrivener(`\\uc1 ${LOOK}a\\u8226\\\n?b`);
    expect(rewritten(across, say(1, 0, 'c'))).toContain('a\\u8226\\\n?c}');
    // A paragraph that starts with a fallback byte alone.
    const byte = scrivener(`\\uc1 ${LOOK}a\\u8226\\\n\\'3f\\\nb`);
    expect(rewritten(byte, say(2, 0, 'c'))).toContain("a\\u8226\\\n\\'3f\\\nc}");
  });

  it('keep a word written with no space after it apart from the text after it', () => {
    const tabbed = scrivener(`${LOOK}a\\tab\\'e9b`);
    expect(rewritten(tabbed, say(0, 0, 'a\tb'))).toContain('a\\tab b}');
    expect(rewritten(tabbed, say(0, 0, 'a\t,éb'))).toContain("a\\tab,\\'e9b}");
  });

  it('write the paragraph anew where the change is in a group or a word between', () => {
    const grouped = scrivener(`${LOOK}a{\\i b}c\\\nd`);
    // Written anew as Scrivener writes it: the italic in Helvetica's italic face, the third font.
    const plain = '\\plain \\f0\\b0\\fs24 \\cf0 \\expnd0\\expndtw0\\kerning0\n';
    expect(rewritten(grouped, say(0, 1, 'B'))).toContain(`${LOOK}a\n\\f2\\i B\n${plain}c\\\nd}`);
    const between = scrivener(`${LOOK}a\\fs24 b\\\nd`);
    expect(rewritten(between, say(0, 0, 'XY'))).toContain(`${LOOK}XY\\\nd}`);
    // Text put in beside the word goes in the text before it.
    expect(rewritten(between, say(0, 0, 'aXb'))).toContain(`${LOOK}aX\\fs24 b\\\nd}`);
    // A change after the group is in the paragraph's own text.
    expect(rewritten(grouped, say(0, 2, 'C'))).toContain(`${LOOK}a{\\i b}C\\\nd}`);
  });

  it('change only the runs whose formatting changed, with the words that format them', () => {
    const look = readRichText(source).paragraphs[0]!.content[0]!.format;
    const bold = { ...look, bold: true };
    // In Helvetica's bold face, the third font, and back to the source's look after it.
    const styled = rewritten(source, (document) => {
      document.paragraphs[0]!.content = [
        { text: 'one ', format: look },
        { text: 'bold', format: bold },
      ];
    });
    expect(styled).toBe(withFonts(source.replace('one word', 'one \n\\f2\\b bold\n\\f0\\b0 ')));
    const bolder = rewritten(source, (document) => {
      document.paragraphs[0]!.content = [{ text: 'bold', format: bold }];
    });
    expect(bolder).toBe(withFonts(source.replace('one word', '\n\\f2\\b bold\n\\f0\\b0 ')));
    // Bold put in the middle of a word, and words that only lose their bold.
    const mid = rewritten(source, (document) => {
      document.paragraphs[0]!.content = [
        { text: 'one w', format: look },
        { text: 'or', format: bold },
        { text: 'd', format: look },
      ];
    });
    expect(mid).toBe(withFonts(source.replace('one word', 'one w\n\\f2\\b or\n\\f0\\b0 d')));
    // Bold taken off a run of its own takes the words that set it, and the source's after.
    const runs = scrivener(`${LOOK}a\\b b\\b0 c`);
    const plain = rewritten(runs, ({ paragraphs }) => {
      const [first, second] = paragraphs[0]!.content;
      second!.format = first!.format;
    });
    expect(plain).toBe(runs.replace('a\\b b\\b0 c', 'abc'));
    // A paragraph's last run put in its mark's look takes the words that set the mark's, and
    // writes only what the mark changes from it: here nothing.
    const marked = scrivener(`${LOOK}a\n\\f1 b\n\\f0 \\\nc`);
    const unmarked = rewritten(marked, ({ paragraphs }) => {
      const [first, second] = paragraphs[0]!.content;
      second!.format = first!.format;
    });
    expect(unmarked).toBe(marked.replace('a\n\\f1 b\n\\f0 \\\n', 'ab\\\n'));
  });

  it('write anew a paragraph whose changed text is a picture, a link or past a group', () => {
    const look = readRichText(source).paragraphs[0]!.content[0]!.format;
    const linked = rewritten(source, (document) => {
      document.paragraphs[0]!.content = [
        { text: 'one ', format: look },
        { text: 'word', format: { ...look, field: 'HYPERLINK "https://example.com"' } },
      ];
    });
    // Written anew, as the writer writes a link, its words in the field's group.
    const field = '{\\field{\\*\\fldinst{HYPERLINK "https://example.com"}}{\\fldrslt word}}';
    expect(linked).toContain(`${LOOK}one ${field}\\\n`);
    // A picture taken out, whose RTF is a group, and a word's look changed past a group that
    // reads nothing, which stays as it was.
    const pictured = scrivener(`${LOOK}a{\\*\\shppict{\\pict\\picw1\\pich1\\jpegblip ffd8}}b`);
    const unpictured = rewritten(pictured, (document) => {
      document.paragraphs[0]!.content.splice(1, 1);
    });
    expect(unpictured).toContain(`${LOOK}ab}`);
    const skipped = scrivener(`${LOOK}a\\b {\\*\\unknown x}b`);
    const italic = rewritten(skipped, ({ paragraphs }) => {
      const [, run] = paragraphs[0]!.content;
      run!.format = { ...run!.format, italic: true };
    });
    expect(italic).toContain(`${LOOK}a\\b {\\*\\unknown x}\n\\f2\\i b\n\\plain `);
    // A run's look changed before a group, and text put in a paragraph that had none.
    const before = scrivener(`${LOOK}a\\b b{\\i c}`);
    const unbold = rewritten(before, ({ paragraphs }) => {
      const [first, second] = paragraphs[0]!.content;
      second!.format = first!.format;
    });
    expect(unbold).toContain(`${LOOK}ab\n\\f2\\b {\\i c}}`);
    const empty = scrivener(`${LOOK}\\\nb`);
    const filled = rewritten(empty, ({ paragraphs }) => {
      paragraphs[0]!.content = [{ ...paragraphs[1]!.content[0]!, text: 'a' }];
    });
    expect(filled).toContain(`${LOOK}a\\\nb}`);
  });
});

describe('a paragraph put in just before one whose words changed, in Scrivener’s RTF', async () => {
  const { dir, held } = heldFixture('check-editor.scriv');
  const item = '14C845C3-2D6C-4AC5-9AF3-86D7AD6AF027';
  const source = latin1Text(
    await held().promises.readFile(path.join(dir, 'Files', 'Data', item, 'content.rtf')),
  );

  it('leaves the changed one its own RTF, though the new one is shaped the same', () => {
    const document = readRichText(source);
    const at = document.paragraphs.findIndex(({ content }) =>
      content.some(({ text }) => text.includes('Varius la DIGN')),
    );
    const edited = document.paragraphs[at]!;
    // The same runs, but for the words of the last, which macOS writes in another order.
    const { form: _, ...shape } = edited;
    const withLast = (text: string) => [
      ...edited.content.slice(0, -1),
      { ...edited.content.at(-1)!, text },
    ];
    const added = { ...shape, content: withLast('.  Nova par dor.') };
    edited.content = withLast(edited.content.at(-1)!.text.replace('Varius la', 'Varius lo'));
    document.paragraphs.splice(at, 0, added);
    const written = rewriteRichText(source, document);
    expect(texts(readRichText(written))).toEqual(texts(document));
    // From the `\pard` after the new paragraph, past the words that set the formatting again
    // before it, all is the source's own bytes, Scrivener's order and spacing in the edited
    // one's words (`\kerning1\expnd0\expndtw0 `), but for its changed word.
    const after = written.slice(written.indexOf('\\pard', written.indexOf('Nova par dor.')));
    expect(after).toContain('Dor pena adne \n\\f0 \\cf0 \\kerning1\\expnd0\\expndtw0 <$Scr_Cs');
    expect(source.replace('Varius la', 'Varius lo').endsWith(after)).toBe(true);
  });
});

/** A paragraph of one run that reads `text`. */
const oneRun = (text: string): RichParagraph => ({
  format: {},
  content: [{ text, format: {} }],
  end: { kind: 'paragraph', format: {} },
});

describe('changed paragraphs between the same kept ones', () => {
  it('pair as they come past 250,000 pairs, where only their runs differ', () => {
    const count = 501;
    // Each paragraph's words are the next one's in the source, so a score would pair them one
    // place off. As they come, each pairs with the one at its place.
    const source = Array.from({ length: count }, (_, at) => oneRun(`was ${at} alpha beta`));
    const document = Array.from({ length: count }, (_, at) => oneRun(`was ${at + 1} alpha beta`));
    document[7] = { ...document[7]!, format: { alignment: 'center' } };
    const pairs = pairChanged(source, document, []);
    const expected = Array.from({ length: count }, (_, at) => at).filter((at) => at !== 7);
    expect([...pairs]).toEqual(expected.map((at) => [at, at]));
  });
});

/** A document's paragraphs' text. */
const texts = ({ paragraphs }: RichDocument) =>
  paragraphs.map(({ content }) => content.map(({ text }) => text).join(''));

/** The source, with Helvetica's bold face added to its font table, as a change to bold adds it. */
const withFonts = (rtf: string) =>
  rtf.replace('Menlo-Regular;}', 'Menlo-Regular;\\f2\\fswiss\\fcharset0 Helvetica-Bold;}');

/** How long a run's text is in the source. */
const readLength = (source: string, paragraph: number, run: number) =>
  readRichText(source).paragraphs[paragraph]!.content[run]!.text.length;

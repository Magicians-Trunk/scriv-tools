import { describe, expect, it } from 'vite-plus/test';
import { bullet, cell, inlines, link, render, row } from '../../test/document-text-input.ts';
import { compileModel } from '../compile/compile.ts';
import { bareSections } from '../../test/changed-back.ts';
import { mmd } from '../../test/compile-project.ts';
import { fixtureProject, STYLES } from '../../test/fixture.ts';
import { footnote, PARA, table } from '../../test/rtf-builder.ts';
import { readModel } from '../project/model.ts';
import { settingLabel } from '../compile/register/setting-stop.ts';
import type { Rtf } from '../../test/document-text-input.ts';

const IMAGE: Rtf = {
  rtf: String.raw`{\*\shppict{\pict {\*\nisusfilename chart}\picw1\pich1\picwgoal40\pichgoal40\jpegblip ffd8}}`,
};

/** The compile keeps its footnotes. */
const NOTES = { removeFootnotes: false };

describe('the caption of an image', () => {
  it.each([
    ['quotes beside it', [inlines(IMAGE, ' "A cap" ')]],
    ['brackets beside it', [inlines(IMAGE, '  [A cap]')]],
    ['brackets under it', [IMAGE, '[A cap]']],
    ['brackets above it', ['[A cap]', IMAGE]],
    ['the captions style under it', [IMAGE, '<$Scr_Ps::7>A cap<!$Scr_Ps::7>']],
    ['the captions style above it', ['<$Scr_Ps::7>A cap', inlines('<!$Scr_Ps::7>', IMAGE)]],
  ])('goes in its reference, from %s', async (_, lines) => {
    expect(await render(['Before', ...lines, 'After'])).toBe('Before\n![A cap][chart]\nAfter');
  });

  it('keeps its bold text, its escapes and the style of its image', async () => {
    const bold: Rtf = { rtf: String.raw`{\b b_c}` };
    const styled = inlines('<$Scr_Cs::5>', IMAGE, '<!$Scr_Cs::5>', ' "a ', bold, '"');
    expect(await render([styled], { richText: { escape: true } })).toBe(
      String.raw`\{==![a **b\_c**][chart]==\}`,
    );
    const quoted = inlines(IMAGE, '<$Scr_Cs::5> "in style"<!$Scr_Cs::5>');
    expect(await render([quoted])).toBe('![{==in style==}][chart]');
  });

  it('is the line above each image, where one stands on each side', async () => {
    expect(await render(['[one]', IMAGE, '[two]', IMAGE])).toBe('![one][chart]\n![two][chart]');
    expect(await render([IMAGE, '[one]', IMAGE, '[two]'])).toBe('![one][chart]\n![two][chart]');
  });

  it.each([
    ['words before the image', [inlines('see ', IMAGE, ' "A cap"')], 'see ![][chart] "A cap"'],
    ['two images', [inlines(IMAGE, IMAGE, ' "A cap"')], '![][chart]![][chart] "A cap"'],
    ['curly quotes', [inlines(IMAGE, ' \u201cA cap\u201d')], '![][chart] \u201cA cap\u201d'],
    ['the reference of a footnote', [IMAGE, '[^1]'], '![][chart]\n[^1]'],
    ['an empty line between', [IMAGE, '', '[A cap]'], '![][chart]\n\n[A cap]'],
    ['words in another style', [IMAGE, 'A cap'], '![][chart]\nA cap'],
    ['a list item', [bullet('[A cap]'), IMAGE], '* [A cap]\n\n![][chart]'],
    ['a link', [inlines(link('https://x.test', '[A'), ' cap]')], '[A cap]'],
  ])('is none of these: %s', async (_, lines, written) => {
    expect(await render(lines)).toBe(written);
  });

  it('keeps the text of a style around the image outside the brackets', async () => {
    expect(await render([inlines('<$Scr_Ps::5>', IMAGE, ' "Cap"'), '<!$Scr_Ps::5>After'])).toBe(
      '{==![Cap][chart]==}\nAfter',
    );
    expect(await render([inlines('<$Scr_Cs::5>', IMAGE, ' "Cap"<!$Scr_Cs::5>')])).toBe(
      '{==![Cap][chart]==}',
    );
  });

  it('goes in the reference in a table cell and in a footnote', async () => {
    const held = { ...cell(''), paragraphs: [inlines(IMAGE, ' "Cap"')] };
    expect(await render([row(held, cell('b'))])).toContain('| ![Cap][chart] | b |');
    expect(await render([inlines('a', { rtf: footnote(`${IMAGE.rtf} "Cap"`) })], NOTES)).toBe(
      'a[^1:![Cap][chart]]',
    );
  });

  it('leaves code and a heading beside an image as they are', async () => {
    const code = ['<$Scr_Ps::1>[package]', 'name', '<!$Scr_Ps::1>After'];
    expect(await render([IMAGE, ...code])).toBe('![][chart]\n\t```[package]\n\tname```\nAfter');
    expect(await render(['<$Scr_Ps::0>[Draft]<!$Scr_Ps::0>', IMAGE])).toBe('# [Draft]\n![][chart]');
  });

  it.each([
    ['in another style', `${IMAGE.rtf}${PARA}<$Scr_Ps::0>[Cap]<!$Scr_Ps::0>`, STYLES.blockQuote, 1],
    ['in a cell', table([[{ text: `${IMAGE.rtf}${PARA}[Cap]` }, { text: 'b' }]]), undefined, 1],
    ['in a heading', `${IMAGE.rtf}${PARA}<$Scr_Ps::0>[Cap]<!$Scr_Ps::0>`, STYLES.heading, 0],
  ])('warns of a line in brackets %s that stays text', async (_, text, style, count) => {
    const styles = style === undefined ? [] : [style];
    const dir = await fixtureProject({ format: bareSections, items: [{ id: 'A', text, styles }] });
    const found: string[] = [];
    await compileModel(await readModel(dir), {
      onWarning: ({ message }) => void found.push(message),
    });
    const label = settingLabel('text-to-markdown/image-caption-as-text');
    expect(found.filter((message) => message.startsWith(label))).toHaveLength(count);
  });

  it.each([
    [
      'starts at the caption',
      `<$Scr_Ps::0>Cap${PARA}${IMAGE.rtf}<!$Scr_Ps::0>`,
      '{==![Cap][chart]==}',
    ],
    [
      'ends at the caption',
      `<$Scr_Ps::0>${IMAGE.rtf}${PARA}Cap<!$Scr_Ps::0>`,
      '{==![Cap][chart]==}',
    ],
    ['is the caption', `${IMAGE.rtf}${PARA}<$Scr_Ps::0>Cap<!$Scr_Ps::0>`, '![{==Cap==}][chart]'],
    [
      'goes on around it',
      `<$Scr_Ps::0>a${PARA}${PARA}${IMAGE.rtf}${PARA}Cap${PARA}${PARA}b<!$Scr_Ps::0>`,
      '{==a\n\n![Cap][chart]\n\nb==}',
    ],
  ])('keeps the text of the captions style where its range %s', async (_, text, written) => {
    const dir = await fixtureProject({
      styles: [{ name: 'Caption', id: 'S-CAPTION', type: 'Para' }],
      format: (format) => {
        bareSections(format);
        mmd(format).captionStyleId = 'F-CAPTION';
        const look = { prefix: '{==', suffix: '==}' };
        format.styles!.push({ name: 'Caption', id: 'F-CAPTION', type: 'Para', ...look });
      },
      items: [{ id: 'A', text, styles: ['S-CAPTION'] }],
    });
    expect(await compileModel(await readModel(dir))).toContain(written);
  });
});

import { describe, expect, it } from 'vite-plus/test';
import { noted, roundTrip } from '../../test/round-trip.ts';
import type { Trip } from '../../test/round-trip.ts';
import { link, PARA } from '../../test/rtf-builder.ts';
import type { CompileXml } from './compile-xml.ts';

const on = (words: string) => link('scrivcmt://C1', words);

/** Two paragraphs under one linked footnote, whose marker the compile writes after the second. */
const ACROSS = {
  text: `Start${PARA}${on('One two')}${PARA}${on('three four')}${PARA}End`,
  comment: { id: 'C1', footnote: true, text: 'The note.' },
};

function converted(settings: CompileXml): void {
  noted(settings);
  settings.projectSettings.options.convertRichTextToMmd = { convert: true };
}

describe.each([
  ['off', noted],
  ['on', converted],
])('a linked footnote across paragraphs, with Convert rich text %s', (_, compile) => {
  it.each<[string, Trip['change'], string]>([
    ['the first paragraph', ['two', 'new'], 'One newthree four: The note.'],
    ['the last paragraph', ['three', 'new'], 'One twonew four: The note.'],
    ['the paragraph after it', ['End', 'Fin'], 'One twothree four: The note.'],
  ])('keeps its words in both paragraphs, where %s changes', async (_where, change, remark) => {
    const back = await roundTrip({ a: ACROSS, change, fixture: { compile } });
    expect(back.compiled).toContain('three four[^fn1]');
    expect(back.again).toBe(back.file);
    expect(back.remarks['Alpha']).toEqual([remark]);
  });
});

describe('a comment that the compile keeps', () => {
  it('takes new words among those that link to it', async () => {
    const back = await roundTrip({
      a: { text: `Go ${on('One two')} end`, comment: { id: 'C1', text: 'The note.' } },
      change: ['two', 'new'],
      fixture: {
        compile: ({ projectSettings }) => void (projectSettings.options.removeComments = false),
      },
    });
    expect(back.again).toBe(back.file);
    expect(back.remarks['Alpha']).toEqual(['One new: The note.']);
  });
});

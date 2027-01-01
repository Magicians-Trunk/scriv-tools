import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { STYLES } from '../../test/fixture.ts';
import { PARA } from '../../test/rtf-builder.ts';
import { A, formsOf, made, read, restructure, reread } from '../../test/editable-project.ts';
import { readTextAsync } from '../project/files.ts';
import type { MemoryFiles } from '../project/memory-files.ts';
import type { EditingModel } from './editable.ts';
import type { WrittenParagraph } from './paragraph-edits.ts';
import { makeEdits } from './document-edits.ts';

/**
 * A heading in the stylesheet's Heading 1, whose sample has 14.7 points before it, then text. The
 * heading itself has no space before it.
 */
const HEADING = `<$Scr_H::1><$Scr_Ps::0>Title${PARA}<!$Scr_H::1><!$Scr_Ps::0>body`;

/** The first item's RTF, as saved. */
const rtfOf = (dir: string, files: MemoryFiles) =>
  readTextAsync(files.promises, path.join(dir, 'Files', 'Data', 'A', 'content.rtf'));

/** The first item's paragraphs, as the JSON form shows them. */
const shown = async (model: EditingModel) => (await formsOf(model)).structured[0]!.paragraphs;

describe("a paragraph's space before and after (L&L manual A.10, Format Menu)", () => {
  it('shows only a space that is not its style’s, or with no style, one that is not 0', async () => {
    const { model } = await read([
      A(`${HEADING}${PARA}\\pard\\sb60\\sa280 tail`, [STYLES.heading]),
    ]);
    const [title, body, tail] = await shown(model);
    expect(title).toEqual({
      style: 'Heading 1',
      level: 1,
      text: [{ text: 'Title' }],
      spaceBefore: 0,
    });
    expect(body).toEqual({ text: [{ text: 'body' }] });
    expect(tail).toEqual({ text: [{ text: 'tail' }], spaceBefore: 3, spaceAfter: 14 });
  });

  it('sets a space in points, and reads back as set', async () => {
    const { dir, files, model } = await read([A(HEADING, [STYLES.heading])]);
    await restructure(model, (paragraphs) => {
      paragraphs[0]!.spaceBefore = 0;
      paragraphs[0]!.spaceAfter = 12.5;
      paragraphs[1]!.spaceAfter = 6;
    });
    expect(await rtfOf(dir, files)).toContain('\\sa250');
    expect(await rtfOf(dir, files)).toContain('\\sa120');
    expect(await rtfOf(dir, files)).not.toContain('\\sb294');
    const [title, body] = await shown(await reread(dir, files));
    expect(title).toMatchObject({ spaceBefore: 0, spaceAfter: 12.5 });
    expect(body).toEqual({ text: [{ text: 'body' }], spaceAfter: 6 });
  });

  it("gives back the style's space for null, or for the style's own number", async () => {
    const { dir, files, model } = await read([
      A(`${HEADING}${PARA}\\pard\\sa280 tail`, [STYLES.heading]),
    ]);
    await restructure(model, (paragraphs) => {
      paragraphs[0]!.spaceBefore = 0;
    });
    await restructure(await reread(dir, files), (paragraphs) => {
      paragraphs[0]!.spaceBefore = 14.7;
      paragraphs[2]!.spaceAfter = null;
    });
    const [title, , tail] = await shown(await reread(dir, files));
    expect(title).not.toHaveProperty('spaceBefore');
    expect(tail).toEqual({ text: [{ text: 'tail' }] });
    expect(await rtfOf(dir, files)).toContain('\\sb294');
    await restructure(await reread(dir, files), (paragraphs) => {
      paragraphs[0]!.spaceBefore = null;
      paragraphs[1]!.spaceAfter = 0;
    });
    expect((await shown(await reread(dir, files)))[0]).not.toHaveProperty('spaceBefore');
  });

  it("takes a new style's space, and what the form asks on top of it", async () => {
    const { dir, files, model } = await read([A(`one${PARA}two`, [STYLES.heading])]);
    await restructure(model, (paragraphs) => {
      paragraphs[0]!.style = 'Heading 1';
      paragraphs[0]!.level = 1;
      paragraphs[0]!.spaceBefore = null;
      paragraphs[1]!.style = 'Heading 1';
      paragraphs[1]!.level = 1;
      paragraphs[1]!.spaceAfter = 4;
    });
    const [one, two] = await shown(await reread(dir, files));
    expect(one).not.toHaveProperty('spaceBefore');
    expect(one).not.toHaveProperty('spaceAfter');
    expect(two).toMatchObject({ style: 'Heading 1', spaceAfter: 4 });
    expect(two).not.toHaveProperty('spaceBefore');
    expect(await rtfOf(dir, files)).toContain('\\sb294\\sa80');
  });

  it('gives a new paragraph the space the form asks', async () => {
    const { dir, files, model } = await read([A('one')]);
    await restructure(model, (paragraphs) => {
      paragraphs.push({ text: [{ text: 'two' }], spaceBefore: 10 });
      paragraphs.push({ text: [{ text: 'three' }], spaceBefore: null });
    });
    const [, two, three] = await shown(await reread(dir, files));
    expect(two).toEqual({ text: [{ text: 'two' }], spaceBefore: 10 });
    expect(three).toEqual({ text: [{ text: 'three' }] });
  });

  it('refuses a space that is not a number of points, 0 or more', async () => {
    const { model } = await read([A('one')]);
    const forms = await formsOf(model);
    // A form read from JSON can hold any value, such as text where a number goes.
    const asked = async (spaceAfter: unknown) => {
      const paragraph: WrittenParagraph = { text: [{ text: 'one' }] };
      Reflect.set(paragraph, 'spaceAfter', spaceAfter);
      return await forms.paragraphEdits([{ item: 'A', paragraphs: [paragraph] }]);
    };
    for (const wrong of [-1, '12', Number.POSITIVE_INFINITY]) {
      expect((await asked(wrong)).refused).toEqual([
        {
          item: 'A',
          reason: 'A paragraph\'s "spaceAfter" is a number of points, 0 or more, or null.',
        },
      ]);
    }
    expect(made(await asked(2))).toHaveLength(1);
  });

  it('refuses a paragraph the document does not have', async () => {
    const { model } = await read([A('one')]);
    const document = await model.documents.promises.text('A');
    await expect(
      makeEdits(model.project, document, [{ kind: 'space', paragraph: 5, spaceBefore: 1 }]),
    ).rejects.toThrow('The document has no paragraph 5.');
  });
});

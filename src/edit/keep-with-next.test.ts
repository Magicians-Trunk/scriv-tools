import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { STYLES } from '../../test/fixture.ts';
import { PARA } from '../../test/rtf-builder.ts';
import { A, formsOf, read, restructure, reread } from '../../test/editable-project.ts';
import { readTextAsync } from '../project/files.ts';
import type { MemoryFiles } from '../project/memory-files.ts';
import { makeEdits } from './document-edits.ts';

/** A heading Scrivener wrote: Keep with Next, its heading and its style, then a body paragraph. */
const HEADING = `<$ScrKeepWithNext><$Scr_H::1><$Scr_Ps::0>Title${PARA}<!$Scr_H::1><!$Scr_Ps::0>body`;

/** The first item's RTF, as saved. */
const rtfOf = (dir: string, files: MemoryFiles) =>
  readTextAsync(files.promises, path.join(dir, 'Files', 'Data', 'A', 'content.rtf'));

describe('Keep with Next (L&L manual A.10, Format Menu)', () => {
  it('reads as kept on a paragraph that has the tag among its opening markers, and on no other', async () => {
    const { model } = await read([A(`${HEADING}${PARA}tail <$ScrKeepWithNext>`, [STYLES.heading])]);
    const [title, body, tail] = (await formsOf(model)).structured[0]!.paragraphs;
    expect(title).toMatchObject({ style: 'Heading 1', keepWithNext: true });
    expect(body).not.toHaveProperty('keepWithNext');
    expect(tail).not.toHaveProperty('keepWithNext');
  });

  it('is turned on first among the opening markers, and off again, its text staying', async () => {
    const { dir, files, model } = await read([A(`one${PARA}two`)]);
    await restructure(model, (paragraphs) => {
      paragraphs[1]!.keepWithNext = true;
    });
    expect(await rtfOf(dir, files)).toContain('<$ScrKeepWithNext>two');
    const again = await reread(dir, files);
    expect((await formsOf(again)).structured[0]!.paragraphs[1]).toMatchObject({
      keepWithNext: true,
    });
    await restructure(again, (paragraphs) => {
      paragraphs[1]!.keepWithNext = false;
    });
    expect(await rtfOf(dir, files)).not.toContain('ScrKeepWithNext');
    expect((await formsOf(await reread(dir, files))).structured[0]!.paragraphs[1]).toEqual({
      text: [{ text: 'two' }],
    });
  });

  it("goes before a heading's markers, and turned off leaves them", async () => {
    const { dir, files, model } = await read([A(HEADING, [STYLES.heading])]);
    await restructure(model, (paragraphs) => {
      paragraphs[0]!.keepWithNext = false;
    });
    expect(await rtfOf(dir, files)).toContain('<$Scr_H::1><$Scr_Ps::0>Title');
    expect(await rtfOf(dir, files)).not.toContain('ScrKeepWithNext');
    await restructure(await reread(dir, files), (paragraphs) => {
      paragraphs[0]!.keepWithNext = true;
    });
    expect(await rtfOf(dir, files)).toContain('<$ScrKeepWithNext><$Scr_H::1><$Scr_Ps::0>Title');
  });

  it('comes with a new style, which brings its own, rather than turning alone', async () => {
    const { dir, files, model } = await read([A(HEADING, [STYLES.heading])]);
    await restructure(model, (paragraphs) => {
      delete paragraphs[0]!.style;
      delete paragraphs[0]!.level;
      paragraphs[0]!.keepWithNext = false;
    });
    expect((await formsOf(await reread(dir, files))).structured[0]!.paragraphs[0]).toEqual({
      text: [{ text: 'Title' }],
    });
  });

  it('turns on after a new style when the form says so, in a style with none of its own', async () => {
    const { dir, files, model } = await read([A(`one${PARA}two`, [STYLES.blockQuote])]);
    await restructure(model, (paragraphs) => {
      paragraphs[1]!.style = 'Block Quote';
      paragraphs[1]!.keepWithNext = true;
    });
    const again = await reread(dir, files);
    expect((await formsOf(again)).structured[0]!.paragraphs[1]).toMatchObject({
      style: 'Block Quote',
      text: [{ text: 'two' }],
      keepWithNext: true,
    });
    await restructure(again, (paragraphs) => {
      delete paragraphs[1]!.style;
    });
    expect((await formsOf(await reread(dir, files))).structured[0]!.paragraphs[1]).toEqual({
      text: [{ text: 'two' }],
      keepWithNext: true,
    });
  });

  it('stays as it is when a form leaves it out, as Markdown does', async () => {
    const { dir, files, model } = await read([A(HEADING, [STYLES.heading])]);
    await restructure(model, (paragraphs) => {
      delete paragraphs[0]!.keepWithNext;
      paragraphs[1]!.text = [{ text: 'body changed' }];
    });
    expect(await rtfOf(dir, files)).toContain('<$ScrKeepWithNext><$Scr_H::1><$Scr_Ps::0>Title');
  });

  it('refuses a paragraph the document does not have', async () => {
    const { model } = await read([A('one')]);
    const document = await model.documents.promises.text('A');
    await expect(
      makeEdits(model.project, document, [{ kind: 'keep', paragraph: 5, keep: true }]),
    ).rejects.toThrow('The document has no paragraph 5.');
  });
});

import { describe, expect, it } from 'vite-plus/test';
import { A, formsOf, read, restructure, reread } from '../../test/editable-project.ts';
import { pngFile } from '../../test/png-file.ts';
import { asWritten } from './edit-pictures.ts';
import type { Inline } from './edit-pieces.ts';

/** A PNG file's start, of a size, in base64. */
const pngData = (width: number, height: number) =>
  Buffer.from(pngFile(width, height)).toString('base64');

/** A new picture chosen in an editor: its file's name, and the file itself. */
const chosen = (data = pngData(4, 6)): Inline => ({ text: 'shot.png', note: 'picture', data });

/** Saves item `A` with a picture added after its text, and reads the item back. */
async function withPicture(picture: Inline) {
  const { dir, files, model } = await read([A('one')]);
  await restructure(model, (paragraphs) => {
    paragraphs[0]!.text.push(picture);
  });
  return await reread(dir, files);
}

describe('a new picture whose file comes with it', () => {
  it('embeds the file it holds, named for its file, at its own size', async () => {
    const { content } = (await (await withPicture(chosen())).documents.promises.text('A'))
      .paragraphs[0]!;
    const picture = content.find((node) => node.kind === 'picture');
    expect(picture).toMatchObject({ picture: { name: 'shot', extension: 'png' } });
    const written = JSON.stringify(picture);
    expect(written).toContain('89504e47');
    expect(written).toContain('picw4');
    expect(written).toContain('pichgoal120');
  });

  it('reads as written once saved, so saving it again changes nothing', async () => {
    const picture = chosen();
    const model = await withPicture(picture);
    const written = await model.documents.promises.text('A');
    const asked = [{ text: [{ text: 'one' }, picture] }];
    expect(await asWritten(model.project.files, written, asked)).toEqual([
      { text: [{ text: 'one' }, { text: 'shot', note: 'picture' }] },
    ]);
  });

  it.each([
    ['no size', Buffer.from('not a picture').toString('base64')],
    ['no base64', '%%%'],
  ])('is refused when its file has %s this can read', async (_what, data) => {
    const forms = await formsOf((await read([A('one')])).model);
    const paragraphs = structuredClone(forms.structured[0]!.paragraphs);
    paragraphs[0]!.text.push(chosen(data));
    const { edits, refused } = await forms.paragraphEdits([{ item: 'A', paragraphs }]);
    expect(edits).toEqual([]);
    expect(refused.map(({ reason }) => reason).join()).toContain('shot.png has no size');
  });
});

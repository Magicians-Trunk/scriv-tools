/** The last item of a list in a style, once it is empty. */
import { describe, expect, it } from 'vite-plus/test';
import { A, bullet, compiled, read, restructure } from '../../test/editable-project.ts';
import { emptyStyleEnd, styleMarker } from './edit-markers.ts';

const LIST = `<$Scr_Ps::0>${bullet('one')}${bullet('two<!$Scr_Ps::0>')}after`;
/** Item A with the list in a style, and a change of its last item's words. */
const items = [A(LIST, ['S-BULLETS'])];

describe('the last item of a list in a style', () => {
  it('stays in the style once it is empty, and takes words in it', async () => {
    const { dir, files, model } = await read(items);
    const before = await compiled(dir, files);
    await restructure(model, (paragraphs) => {
      paragraphs[1]!.text = [];
      expect(paragraphs[1]!.style).toBe('Bullet List');
    });
    await restructure(model, (paragraphs) => {
      expect(paragraphs[1]!.style).toBe('Bullet List');
      paragraphs[1]!.text = [{ text: 'two' }];
    });
    expect(await compiled(dir, files)).toBe(before);
  });
});

describe('where the style of an empty item ends', () => {
  const marker = [{ text: '\t•\t', format: {} }];
  const ends = styleMarker('paragraph', 0, true, {});
  const starts = styleMarker('paragraph', 1, false, {});

  it('is before the end of a style that goes on from the item before', () => {
    expect(emptyStyleEnd({ content: [ends], marker })).toBe(0);
  });

  it('is not at the end of the style before, where the item starts one', () => {
    expect(emptyStyleEnd({ content: [ends, starts], marker })).toBe(2);
  });
});

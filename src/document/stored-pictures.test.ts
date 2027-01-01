import { describe, expect, it } from 'vite-plus/test';
import type { MarkupNode } from '../rtf/markup.ts';
import type { Picture } from '../rtf/rich-text.ts';
import { pictureKey } from '../rtf/picture-key.ts';
import { linksImage, storedPicture } from './stored-pictures.ts';

/** A picture whose file is one byte. */
const picture = (hex: string, of: Partial<Picture> = { name: 'shot', extension: 'png' }) =>
  ({ kind: 'picture', picture: { rtf: `{\\pict\\pngblip ${hex}}`, ...of }, format: {} }) as const;

/** A document of one paragraph. */
const holding = (...content: MarkupNode[]) => ({ paragraphs: [{ content }] });

describe('a picture that a document stores', () => {
  it('has its bytes, and the file that a compile writes for it', () => {
    const text: MarkupNode = { kind: 'text', text: 'one', format: {} };
    expect(storedPicture(holding(text, picture('07')), 'shot')).toEqual({
      name: 'shot',
      file: 'shot.png',
      bytes: new Uint8Array([7]),
    });
  });

  it('is found in a link', () => {
    const link: MarkupNode = {
      kind: 'link',
      target: { kind: 'address', address: 'https://site.example/' },
      content: [picture('07')],
    };
    expect(storedPicture(holding(link), 'shot')?.bytes).toEqual(new Uint8Array([7]));
  });

  it('is one where the same picture comes twice, and none where two of its name differ', () => {
    expect(storedPicture(holding(picture('07'), picture('07')), 'shot')).toBeDefined();
    expect(storedPicture(holding(picture('07'), picture('08')), 'shot')).toBeUndefined();
  });

  it('is the one of a key, or of a place, where two of its name differ', () => {
    const two = holding(picture('07'), picture('08'));
    const bytesOf = (which: string | number) => storedPicture(two, 'shot', which)?.bytes;
    expect([0, 1, 2].map(bytesOf)).toEqual([new Uint8Array([7]), new Uint8Array([8]), undefined]);
    expect(bytesOf(pictureKey(picture('08').picture))).toEqual(new Uint8Array([8]));
    expect(bytesOf('none')).toBeUndefined();
  });

  it('is one that the text links to by its path', () => {
    const image: MarkupNode = { kind: 'image', path: 'art/tree.png', source: '', format: {} };
    expect(linksImage(holding(image), 'art/tree.png')).toBe(true);
    expect(linksImage(holding(image), 'tree.png')).toBe(false);
  });

  it('is none for another name, and for a kind of picture that no compile writes', () => {
    expect(storedPicture(holding(picture('07')), 'other')).toBeUndefined();
    expect(storedPicture(holding(picture('07', { name: 'shot' })), 'shot')).toBeUndefined();
  });

  it('is found with no name of its own', () => {
    expect(storedPicture(holding(picture('07', { extension: 'png' })), '')?.file).toBe('.png');
  });
});

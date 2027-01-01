import { describe, expect, it } from 'vite-plus/test';
import { rtfDocument } from '../../test/rtf-builder.ts';
import { textBytes } from '../project/files.ts';
import { memoryFiles } from '../project/memory-files.ts';
import { copyDocuments } from './copy-documents.ts';
import type { ReadDocuments } from './copy-documents.ts';
import { projectDocuments } from './document.ts';

/** A copy of a project with this text in its one item, with a `.styles` file if `styles` gives one. */
const copy = (text: string, styles?: string) =>
  memoryFiles([
    ['/p.scriv/Files/Data/A/content.rtf', textBytes(rtfDocument(text))],
    ...(styles === undefined
      ? []
      : [['/p.scriv/Files/Data/A/content.styles', textBytes(styles)] as const]),
    ['/p.scriv/Files/Data/A/synopsis.txt', textBytes(`About ${text}`)],
  ]);

describe('copyDocuments', () => {
  it('gives the same document of two copies only while each of its files holds the same bytes', async () => {
    const read: ReadDocuments = new Map();
    const textOf = async (...given: Parameters<typeof copy>) =>
      await copyDocuments('/p.scriv', copy(...given), read).promises.text('A');
    const first = await textOf('One');
    expect(await textOf('One')).toBe(first);
    const changed = await textOf('Two');
    expect(changed).toEqual(await projectDocuments('/p.scriv', copy('Two')).promises.text('A'));
    expect(changed).not.toEqual(first);
    const styled = await textOf('Two', '<Styles/>');
    expect(styled).not.toBe(changed);
    expect(await textOf('Two', '<Styles/>')).toBe(styled);
    expect(await textOf('Two')).not.toBe(styled);
  });

  it('reads the notes and the synopsis of each copy', async () => {
    const { promises } = copyDocuments('/p.scriv', copy('One'), new Map());
    expect((await promises.text('A', 'notes')).source).toBe('');
    expect(await promises.synopsis('A')).toBe('About One');
  });
});

import { describe, expect, it } from 'vite-plus/test';
import { mergeChecksumsText, pagesBothChanged } from './checksum-merge.ts';

const BASE = 'a/content.rtf=1\r\nnot a checksum\r\nb/content.rtf=2';

describe('merging the checksums', () => {
  it("takes each side's own change, and keeps every other line as ours has it", () => {
    const ours = 'a/content.rtf=1\r\nnot a checksum\r\nb/content.rtf=3\nn/content.rtf=4';
    const theirs = 'a/content.rtf=5\r\nnot a checksum\r\nb/content.rtf=2\nt/content.rtf=6';
    expect(mergeChecksumsText(BASE, ours, theirs)).toEqual({
      text: 'a/content.rtf=5\r\nnot a checksum\r\nb/content.rtf=3\nn/content.rtf=4\nt/content.rtf=6',
      conflicts: [],
    });
  });

  it('takes a file out that one side took out and the other left', () => {
    expect(mergeChecksumsText(BASE, BASE, 'a/content.rtf=1\r\nnot a checksum\r\n').text).toBe(
      'a/content.rtf=1\r\nnot a checksum\r\n',
    );
  });

  it('takes a change both sides made alike', () => {
    const both = 'a/content.rtf=9\r\nnot a checksum\r\nb/content.rtf=2';
    expect(mergeChecksumsText(BASE, both, both)).toEqual({ text: both, conflicts: [] });
  });

  it('keeps ours where both changed the checksum of a synopsis, and lists it', () => {
    const base = 'a/synopsis.txt=1\r\nnot a checksum\r\nb/content.rtf=2';
    const ours = 'a/synopsis.txt=7\r\nnot a checksum\r\nb/content.rtf=2';
    const { text, conflicts } = mergeChecksumsText(
      base,
      ours,
      'a/synopsis.txt=8\r\nnot a checksum\r\n',
    );
    expect(text).toBe('a/synopsis.txt=7\r\nnot a checksum\r\n');
    expect(conflicts).toEqual([
      { kind: 'value', path: ['checksums', 'a/synopsis.txt'], base: '1', ours: '7', theirs: '8' },
    ]);
  });

  describe("the line of a page's RTF that both sides changed", () => {
    const ours = 'a/content.rtf=7\r\nnot a checksum\r\nb/content.rtf=2\nb/notes.rtf=3\n';
    const theirs = 'a/content.rtf=8\r\nnot a checksum\r\nb/content.rtf=2\nb/notes.rtf=4';

    it('is listed for the page merge, with no synopsis', () => {
      const synopsis = `${theirs}\nb/synopsis.txt=6`;
      expect(pagesBothChanged(BASE, `${ours}b/synopsis.txt=5`, synopsis)).toEqual([
        'a/content.rtf',
        'b/notes.rtf',
      ]);
    });

    it("takes the merged page's checksum, where the line was, with the file's last newline", () => {
      const pages = new Map([
        ['a/content.rtf', 'merged-a'],
        ['b/notes.rtf', 'merged-b'],
      ]);
      expect(mergeChecksumsText(BASE, ours, theirs, pages)).toEqual({
        text: 'a/content.rtf=merged-a\r\nnot a checksum\r\nb/content.rtf=2\nb/notes.rtf=merged-b\n',
        conflicts: [],
      });
    });

    it('stays as ours has it, in conflict, where the page did not merge', () => {
      const { text, conflicts } = mergeChecksumsText(BASE, ours, theirs);
      expect(text).toBe(ours);
      expect(conflicts.map(({ path }) => path)).toEqual([
        ['checksums', 'a/content.rtf'],
        ['checksums', 'b/notes.rtf'],
      ]);
    });
  });

  it('lists a file one side took out and the other changed, keeping ours', () => {
    const ours = 'a/content.rtf=1\r\nnot a checksum\r\n';
    const { text, conflicts } = mergeChecksumsText(
      BASE,
      ours,
      'a/content.rtf=1\r\nnot a checksum\r\nb/content.rtf=3',
    );
    expect(text).toBe(ours);
    expect(conflicts).toEqual([
      {
        kind: 'value',
        path: ['checksums', 'b/content.rtf'],
        base: '2',
        ours: undefined,
        theirs: '3',
      },
    ]);
  });
});

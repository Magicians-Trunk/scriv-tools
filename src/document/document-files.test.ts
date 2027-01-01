import { describe, expect, it } from 'vite-plus/test';
import { isDocumentFile } from './document.ts';

describe('the files that hold an item’s text, notes or synopsis', () => {
  it('are its text, notes and synopsis files, with their styles and comments', () => {
    const named = ['content.rtf', 'content.styles', 'notes.comments', 'synopsis.txt'];
    for (const name of named) {
      expect(isDocumentFile(`Files/Data/A-1/${name}`)).toBe(true);
    }
  });

  it('are not its media, nor anything outside its folder', () => {
    const others = [
      'Files/Data/A-1/content.pdf',
      'Files/Data/A-1/content.rtf.bak',
      'Files/Data/docs.checksum',
      'Snapshots/A-1.snapshots/content.rtf',
      'Files/Data/A-1/inner/content.rtf',
    ];
    for (const file of others) {
      expect(isDocumentFile(file)).toBe(false);
    }
  });
});

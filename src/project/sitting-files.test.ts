import { describe, expect, it } from 'vite-plus/test';
import { isSittingFile } from './sitting-files.ts';

describe('isSittingFile', () => {
  it('takes what Scrivener keeps for one person or one sitting, and its backups', () => {
    const sitting = [
      'Settings/ui.plist',
      'Settings/ui-common.xml',
      'Settings/recents.txt',
      'Files/user.lock',
      'Files/binder.autosave',
      'Files/search.indexes',
      'Files/writing.history',
      'QuickLook/Preview.html',
      'Files/binder.backup',
      'p.scrivx.bak',
      'Backups/p.bak2.zip',
    ];
    expect(sitting.filter((file) => !isSittingFile(file))).toEqual([]);
  });

  it("leaves the project's own files", () => {
    const own = [
      'p.scrivx',
      'Files/Data/A/content.rtf',
      'Files/docs.checksum',
      'Files/styles.xml',
      'Settings/compile.xml',
      'Snapshots/A.snapshots/index.xml',
      'Files/Data/QuickLook/notes.rtf',
      'Files/user.lock.txt',
    ];
    expect(own.filter(isSittingFile)).toEqual([]);
  });

  it("takes every .DS_Store, the Finder's and not the project's, wherever it is", () => {
    const stores = [
      '.DS_Store',
      'Files/.DS_Store',
      'Files/Data/A/.DS_Store',
      'Snapshots/.DS_Store',
    ];
    expect(stores.filter((file) => !isSittingFile(file))).toEqual([]);
  });
});

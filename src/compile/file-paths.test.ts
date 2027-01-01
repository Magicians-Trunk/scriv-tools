import { describe, expect, it } from 'vite-plus/test';
import { folderOf, namesFile, within } from './file-paths.ts';

describe('the paths of a compile to many files', () => {
  it('takes a value that ends in .md, in any case, as a file, and any other as a folder', () => {
    expect(namesFile('chapters/intro.md')).toBe(true);
    expect(namesFile('README.MD')).toBe(true);
    expect(namesFile('chapters')).toBe(false);
  });

  it('names the folder a file is in, empty at the top', () => {
    expect(folderOf('deep/inner/z.md')).toBe('deep/inner');
    expect(folderOf('README.md')).toBe('');
  });

  it('puts every file below the top folder, and a file below each folder that holds it', () => {
    expect(within('README.md', '')).toBe(true);
    expect(within('deep/inner/z.md', 'deep')).toBe(true);
    expect(within('deeper/z.md', 'deep')).toBe(false);
  });
});

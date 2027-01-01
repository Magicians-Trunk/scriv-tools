import { describe, expect, it } from 'vite-plus/test';
import { attributeValue } from './rule-files.ts';

describe('attributeValue', () => {
  it('leaves an attribute as it is for a line that names others', () => {
    const lines = [
      { file: '.gitattributes', number: 1, text: '*.txt merge=x', folder: '' },
      { file: '.gitattributes', number: 2, text: '*.txt text -diff mergeable', folder: '' },
    ];
    expect(attributeValue(lines, 'merge', 'a.txt')).toBe('x');
  });
});

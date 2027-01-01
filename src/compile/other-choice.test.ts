import { expect, it } from 'vite-plus/test';
import { MULTIMARKDOWN } from './file-type.ts';
import { stopOnOtherChoice } from './other-choice.ts';

const NOW = { id: 'F', name: 'Web', fileType: MULTIMARKDOWN } as const;

it('goes on where the last commit chose no file type, and stops where it chose another', () => {
  expect(() => stopOnOtherChoice(NOW, { ...NOW, fileType: undefined }, {})).not.toThrow();
  expect(() => stopOnOtherChoice(NOW, { ...NOW, fileType: 'mmd-html' }, {})).toThrow(
    expect.objectContaining({ differs: 'file-type' }),
  );
});

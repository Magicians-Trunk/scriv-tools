import { describe, expect, it } from 'vite-plus/test';
import { again, taken } from '../../test/ingest-again.ts';
import { uncompiled } from '../../test/uncompiled-again.ts';

/** An alert of two paragraphs, which no style writes. */
const PARTED = '> [!NOTE]\n> x\n>\n> y';

/** Changes of a file, each with the text between two paragraphs before and after it. */
const CHANGES: [name: string, was: string, now: string][] = [
  ['that comes', '', PARTED],
  ['of a kind that no style writes', '', '> [!DANGER]\n> x'],
  ['that comes beside another', '', `${PARTED}\n\n> [!TIP]\n> z\n>\n> w`],
  ['with code', '', '> [!NOTE]\n> x\n>\n> ```js\n> y\n> ```'],
  ['with a list', '', '> [!NOTE]\n> x\n>\n> - y'],
  ['with new words', PARTED, '> [!NOTE]\n> x z\n>\n> y'],
  ['of another kind now', PARTED, '> [!TIP]\n> x\n>\n> y'],
  ['that gets a second paragraph', '> [!NOTE]\n> x', PARTED],
  ['that loses its second paragraph', PARTED, '> [!NOTE]\n> x'],
  ['that was paragraphs', 'x\n\ny', PARTED],
  ['in a list item', '* a\n* b', '* a\n\n    > [!NOTE]\n    > x\n\n* b'],
  [
    'of two paragraphs in a list item',
    '* a\n* b',
    '* a\n\n    > [!NOTE]\n    > x\n    >\n    > y\n\n* b',
  ],
];

/** A file with some text between two paragraphs. */
const around = (text: string) => ['Before.', text, 'After.'].filter(Boolean).join('\n\n') + '\n';

describe('an alert that no style writes, in a file that the project has', () => {
  it.each(CHANGES)('comes in whole by an ingest: %s', async (_, was, now) => {
    const project = await taken({ 'a.md': around(was) });
    const { files, leftOut } = await again(project, { 'a.md': around(now) });
    expect({ text: files['a.md'], leftOut }).toEqual({ text: around(now), leftOut: [] });
  });

  it.each(CHANGES)('comes in whole by an uncompile: %s', async (_, was, now) => {
    const project = await taken({ 'a.md': around(was) });
    const { files, leftOut } = await uncompiled(project, { 'a.md': around(now) });
    expect({ text: files['a.md'], leftOut }).toEqual({ text: around(now), leftOut: [] });
  });

  it('comes in whole into a file of MDX', async () => {
    const project = await taken({ 'a.mdx': around('') });
    const { files, leftOut } = await uncompiled(project, { 'a.mdx': around(PARTED) });
    expect({ text: files['a.mdx'], leftOut }).toEqual({ text: around(PARTED), leftOut: [] });
  });
});

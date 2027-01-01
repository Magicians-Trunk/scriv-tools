import { describe, expect, it } from 'vite-plus/test';
import { bareSections, changedBack } from '../../test/changed-back.ts';
import { compile, multiMarkdown, titled } from '../../test/compile-project.ts';
import { BULLET, footnote, LIST, listItem, PARA, PLAIN } from '../../test/rtf-builder.ts';
import type { ProjectOptions } from './project-options.ts';

/** Turns Convert rich text to MultiMarkdown on, and keeps the footnotes. */
function converts(options: ProjectOptions): void {
  options.convertRichTextToMmd = { convert: true };
  options.removeFootnotes = false;
}

/** Leaves Convert rich text to MultiMarkdown off. */
const off = (options: ProjectOptions) => void (options.removeFootnotes = false);

/** The compile of the text of an item that has no synopsis, with the conversion on. */
const compiled = (text: string, set = converts) =>
  compile({
    items: [{ id: 'A', title: 'First', text }],
    format: bareSections,
    compile: ({ projectSettings }) => set(projectSettings.options),
  });

/** A placeholder that writes nothing in an item with no synopsis. */
const NOTHING = '<$synopsis>';

describe('a paragraph that a placeholder leaves empty, with Convert rich text on', () => {
  it.each([
    ['one', ['a', NOTHING, 'b'], 'a\n\nb'],
    ['two', ['a', NOTHING, NOTHING, 'b'], 'a\n\n\nb'],
    ['one beside an empty paragraph', ['a', NOTHING, '', 'b'], 'a\n\n\nb'],
    ['none', ['a', '<$title>', 'b'], 'a\n\nFirst\n\nb'],
    ['one at the start', [NOTHING, 'b'], '\nb'],
  ])('writes the empty lines of an empty paragraph: %s', async (_, lines, written) => {
    expect(await compiled(lines.join(PARA))).toBe(written);
  });

  it('writes the same as with the paragraph empty in the project', async () => {
    const typed = await compiled(['a', '', 'b'].join(PARA));
    expect(await compiled(['a', NOTHING, 'b'].join(PARA))).toBe(typed);
  });

  it('writes them in a footnote, and beside a list', async () => {
    const note = await compiled(`x${footnote(['a', NOTHING, 'b'].join(PARA))}`);
    expect(note).toContain('[^cf1]: a\n\t\n\tb');
    const list = `${LIST}${listItem(1, 0, BULLET, 'one')}${PLAIN}${NOTHING}${PARA}b`;
    expect(await compiled(list)).toBe('* one\n\nb');
  });

  it('keeps the empty lines around a table of contents, whose text comes later', async () => {
    const text = await compile({
      items: [
        { id: 'A', title: 'First', text: ['a', '<$toc>', 'b'].join(PARA) },
        { id: 'B', title: 'Second', text: 'c' },
      ],
      format: multiMarkdown(titled(false)),
      compile: ({ projectSettings }) => converts(projectSettings.options),
    });
    expect(text).toContain('\n\na\n\n* [First][]\n* [Second][]\n\nb\n\n');
  });

  it('keeps the lines as they are with the conversion off', async () => {
    expect(await compiled(['a', NOTHING, 'b'].join(PARA), off)).toBe('a\n\nb');
  });

  it('brings a change beside it back, and keeps the placeholder', async () => {
    const text = ['a', NOTHING, 'b'].join(PARA);
    const { paragraphs, reasons } = await changedBack({ text }, ['b', 'c'], converts, {
      format: bareSections,
    });
    expect(reasons).toEqual([]);
    expect(paragraphs.map((each) => each.text.map((piece) => piece.text).join(''))).toEqual([
      'a',
      NOTHING,
      'c',
    ]);
  });
});

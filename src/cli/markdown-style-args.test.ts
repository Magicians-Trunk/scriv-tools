import * as fs from 'node:fs';
import * as path from 'node:path';
import { EXIT } from '@magicians/command-line/exit-codes';
import { z } from 'zod';
import { describe, expect, it, vi } from 'vite-plus/test';
import { committed, edit, paragraphsOf, scrivTools } from '../../test/committed-files.ts';
import { BULLET, CIRCLE, LIST, listItem, PARA } from '../../test/rtf-builder.ts';
import { SCRIVENER_STYLE } from '../document/markdown-style.ts';
import { markdownStyleInput, markdownStyleOf, styleOptions } from './markdown-style-args.ts';

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);

/** Reads options as a command does. */
const styleFrom = (args: Record<string, string>) =>
  markdownStyleOf(z.object(markdownStyleInput).parse(args));

describe('the options of the Markdown style', () => {
  it('give no style where the command line has none of them', () => {
    expect(styleFrom({})).toBeUndefined();
  });

  it('give each setting', () => {
    expect(
      styleFrom({
        'list-mark': '-',
        'number-mark': ')',
        'list-indent': 'marker',
        'table-dashes': '3',
        'left-colons': 'no',
        'dash-spaces': 'no',
        'looks-around-code': 'yes',
      }),
    ).toEqual({
      listMark: '-',
      numberMark: ')',
      listIndent: 'marker',
      tableDashes: 3,
      leftColons: false,
      dashSpaces: false,
      looksAroundCode: true,
    });
    expect(styleFrom({ 'table-dashes': 'columns' })).toEqual({ tableDashes: 'columns' });
  });

  it('say a style as a person types it, without what is the default', () => {
    expect(styleOptions(SCRIVENER_STYLE)).toBe('');
    expect(
      styleOptions({
        listMark: '-',
        numberMark: ')',
        listIndent: '2',
        listNumbers: 'own',
        tableDashes: 'heading',
        leftColons: false,
        dashSpaces: false,
        looksAroundCode: true,
        tablesApart: true,
      }),
    ).toBe(
      "--list-mark - --number-mark ')' --list-indent 2 --table-dashes heading --left-colons no --dash-spaces no --looks-around-code yes",
    );
  });
});

/** An item of a list with a list inside it, which compiles to a file of its own. */
const LISTED = [
  {
    id: 'A',
    title: 'Alpha',
    custom: { targetfile: 'a.md' },
    text: `${LIST}${listItem(1, 0, BULLET, 'One')}${listItem(1, 1, CIRCLE, 'Inner')}${listItem(1, 0, BULLET, 'Two')}${PARA}`,
  },
];

const STYLE = ['--list-mark', '-', '--list-indent', 'marker'];

/** The compiled file of the item. */
const compiledFile = (output: string) => path.join(output, 'a.md');

/** A repository whose compiled file has the marks and the indent of `STYLE`, not committed. */
async function inStyle() {
  const made = await committed(LISTED, { filed: true });
  await scrivTools('project', 'compile', made.dir, '-o', made.output, ...STYLE);
  return made;
}

describe('a compile and an uncompile in a style', () => {
  it('writes Scrivener’s own marks with no option, and those of the style with it', async () => {
    const { dir, output } = await committed(LISTED, { filed: true });
    expect(fs.readFileSync(compiledFile(output), 'utf8')).toContain('* One\n    * Inner\n* Two\n');
    await scrivTools('project', 'compile', dir, '-o', output, ...STYLE);
    expect(fs.readFileSync(compiledFile(output), 'utf8')).toContain('- One\n  - Inner\n- Two\n');
  });

  it('refuses a mark that no list has', async () => {
    const { dir, output } = await committed(LISTED, { filed: true });
    const said = await scrivTools('project', 'compile', dir, '-o', output, '--list-mark', '~');
    expect(said.exit).toBe(EXIT.usage);
    expect(said.stderr).toContain('--list-mark');
  });

  it('takes a file in the style back with no change', async () => {
    const { dir, output } = await inStyle();
    expect(
      await scrivTools('project', 'uncompile', dir, '-o', output, '--dry-run', ...STYLE),
    ).toEqual({ stdout: '', stderr: '', exit: EXIT.done });
  });

  it('takes a new item in the style into the list', async () => {
    const { dir, output } = await inStyle();
    edit(compiledFile(output), '- Two\n', '- Two\n- Three\n');
    const { exit } = await scrivTools('project', 'uncompile', dir, '-o', output, ...STYLE);
    expect(exit).toBe(EXIT.done);
    expect((await paragraphsOf(dir, 'A')).map(({ text }) => text)).toContain('Three');
    await scrivTools('project', 'compile', dir, '-o', output, ...STYLE);
    expect(fs.readFileSync(compiledFile(output), 'utf8')).toContain('- Two\n- Three\n');
  });
});

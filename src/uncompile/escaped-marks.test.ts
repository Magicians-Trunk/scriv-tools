/** An uncompile of a star or an underscore that the compile escapes, over a project in memory. */
import { expect, it } from 'vite-plus/test';
import { taken } from '../../test/commented-project.ts';
import { inMemory } from '../../test/project-in-memory.ts';
import { bare } from '../../test/round-trip.ts';
import type { CompileXml } from '../compile/compile-xml.ts';
import { escapedWarnings } from './apply-uncompile.ts';
import { readUncompile } from './read-uncompile.ts';
import { uncompileChanges } from './uncompile-changes.ts';

/** Compile settings that convert rich text to Markdown, and write the text's own marks as typed. */
const unescaped = (settings: CompileXml) =>
  void (settings.projectSettings.options.convertRichTextToMmd = {
    convert: true,
    doNotEscape: true,
  });

const project = () =>
  inMemory([{ id: 'A', title: 'Alpha', text: 'one two' }], { format: bare, compile: unescaped });

it.each(['one a_b two', 'one https://site.example/b_c two', 'one a_b two\n\nmore c_d'])(
  'names the marks of %j that the compile writes otherwise',
  async (text) => {
    const made = await project();
    made.edit('one two', text);
    const count = text.split('\n\n').length;
    const said = [
      `${made.output}: The compile writes the backslash before a star or an underscore otherwise on ${count === 1 ? '1 line' : '2 lines'}, the first on line 3.`,
    ];
    const read = await readUncompile(made.given);
    expect(await escapedWarnings(read, await uncompileChanges(read))).toEqual(said);
    expect((await taken(made)).applied.warnings).toEqual(said);
  },
);

it('says nothing of an escape that the file has', async () => {
  const made = await project();
  made.edit('one two', 'one a\\_b two');
  expect((await taken(made)).applied.warnings).toEqual([]);
});

it('compiles nothing more for a dry run where the compile escapes no mark', async () => {
  const made = await inMemory([{ id: 'A', title: 'Alpha', text: 'one two' }], { format: bare });
  made.edit('one two', 'one a_b two');
  const read = await readUncompile(made.given);
  expect(await escapedWarnings(read, await uncompileChanges(read))).toEqual([]);
  expect(read.isApplied).not.toBe(true);
});

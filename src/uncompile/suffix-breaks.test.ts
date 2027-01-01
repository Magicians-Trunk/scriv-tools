/** New text in a style whose suffix ends in a line break, over a project in memory under git. */
import { expect, it } from 'vite-plus/test';
import type { ItemSpec } from '../../test/binder-items.ts';
import type { FixtureOptions } from '../../test/fixture.ts';
import { ITEMS } from '../../test/committed-files.ts';
import { inMemory } from '../../test/project-in-memory.ts';
import { bare, spaced } from '../../test/round-trip.ts';
import { PARA } from '../../test/rtf-builder.ts';
import { applyUncompile } from './apply-uncompile.ts';
import { readUncompile } from './read-uncompile.ts';
import { uncompileChanges } from './uncompile-changes.ts';

/** Code in fences, whose suffix ends in this many line breaks. */
const fenced =
  (breaks: number, base: NonNullable<FixtureOptions['format']>): FixtureOptions['format'] =>
  (format) => {
    base(format);
    const code = format.styles!.find(({ name }) => name === 'Code Block')!;
    Object.assign(code, { prefix: '```\n', suffix: `\n\`\`\`${'\n'.repeat(breaks)}` });
  };

const CODE = '```\nlet one\n```';
const TWO: ItemSpec[] = [{ ...ITEMS[0]!, text: `First words${PARA}${PARA}More words` }, ITEMS[1]!];

it.each([
  ['between two paragraphs', 'First words\n\n', `First words\n\n${CODE}`],
  ['before the text', '# Alpha\n\n', `# Alpha\n\n${CODE}`],
])('brings new code back %s, with no line more', async (_, piece, put) => {
  for (const [breaks, base] of [
    [0, bare],
    [1, bare],
    [2, bare],
    [1, spaced],
  ] as const) {
    const made = await inMemory(TWO, { format: fenced(breaks, base) });
    // The suffix's own line ends stay in the file, so two of them are two empty lines.
    made.edit(piece, `${put}\n${'\n'.repeat(Math.max(breaks, 1))}`);
    const read = await readUncompile(made.given);
    const found = await uncompileChanges(read);
    expect({ breaks, lines: found.report.changes.map(({ reasons }) => reasons) }).toEqual({
      breaks,
      lines: found.report.changes.map(() => undefined),
    });
    expect(await applyUncompile(read, found)).toMatchObject({ isWhole: true });
    expect({ breaks, text: (await made.texts())['out.md'] }).toEqual({
      breaks,
      text: made.text(made.output),
    });
  }
});

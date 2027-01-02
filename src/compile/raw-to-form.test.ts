/** An edit that gives raw markup a form of the project's own, and the empty lines around it. */
import { describe, expect, it } from 'vite-plus/test';
import { again, taken } from '../../test/ingest-again.ts';
import { fromFolder, inUse } from '../../test/ingested-folder.ts';
import { uncompiled } from '../../test/uncompiled-again.ts';

const COMMANDS = [
  { command: 'item ingest', run: again },
  { command: 'project uncompile', run: uncompiled },
];

/** A file whose first section ends in a block. */
const page = (block: string) => `# A\n\nOne.\n\n${block}\n\n# B\n\nEnd.\n`;

const FROM_THREE = '3. a\n4. b';
const TABLE = '| h |\n| :----- |\n| t |';

/** An edit that comes in whole, after which the same file changes nothing. */
const whole = (now: string) => ({
  files: { 'a.md': now },
  leftOut: [],
  changedItems: 0,
  last: { 'a.md': now },
});

describe.each(COMMANDS)('$command: the block that ends a section', ({ run }) => {
  /** What the files come to after an edit, and after the same file comes in again. */
  async function cameIn(was: string, now: string, make: typeof fromFolder = fromFolder) {
    const project = await taken({ 'a.md': was }, undefined, make);
    const { files, leftOut } = await run(project, { 'a.md': now });
    const { changedItems, files: last } = await again(project);
    return { files, leftOut, changedItems, last };
  }

  it.each([
    ['bullets', '* a'],
    ['more bullets', '* a\n* b\n* c'],
    ['numbers from 1', '1. a\n2. b'],
    ['bullets with a list in them', '* a\n    * b'],
  ])('goes from a list that only raw markup holds to %s', async (_, list) => {
    expect(await cameIn(page(FROM_THREE), page(list))).toEqual(whole(page(list)));
    expect(await cameIn(page(FROM_THREE), page(list), inUse)).toEqual(whole(page(list)));
  });

  it('goes to such a list with more empty lines after it', async () => {
    const now = page('* a').replace('\n\n# B', '\n\n\n# B');
    expect(await cameIn(page(FROM_THREE), now)).toEqual(whole(now));
  });

  it('stays raw markup where only raw markup holds the new list too', async () => {
    const now = page('5. a\n6. c');
    expect(await cameIn(page(FROM_THREE), now)).toEqual(whole(now));
  });

  it('goes from such a list to bullets at the end of the file', async () => {
    const now = 'One.\n\n* a\n';
    expect(await cameIn(`One.\n\n${FROM_THREE}\n`, now)).toEqual(whole(now));
  });

  it.each([
    ['a list with two kinds of marks', '* a\n    * x\n1. b\n2. c'],
    ['a paragraph', 'Two.'],
  ])('goes from %s to a table and a list', async (_, block) => {
    const now = page(`${TABLE}\n\n* a\n* b`);
    expect(await cameIn(page(block), now)).toEqual(whole(now));
  });
});

/** Markdown that only raw markup holds, and an edit of each that the project has a form for. */
const FORMS: [name: string, was: string, now: string][] = [
  ['an alert', '> [!NOTE]\n> x\n>\n> y', '> [!NOTE]\n> x'],
  ['a list', FROM_THREE, '* a\n* b'],
  ['a list in a list', FROM_THREE, '* a\n    * b\n* c'],
  ['a table', `${TABLE}\n| a | b |`, TABLE],
  ['a quote', '> a\n>\n> * b', '> a'],
];

/** Where the block stands in a file. */
const PLACES = {
  'between two paragraphs': (block: string) => `One.\n\n${block}\n\nEnd.\n`,
  'at the start': (block: string) => `${block}\n\nEnd.\n`,
  'at the end': (block: string) => `One.\n\n${block}\n`,
  'at the end of a section': page,
};

describe.each(Object.entries(PLACES))('raw markup %s', (_, at) => {
  it.each(FORMS)('goes to %s that stays as it is in the next ingest', async (_name, was, now) => {
    for (const make of [fromFolder, inUse]) {
      const project = await taken({ 'a.md': at(was) }, undefined, make);
      const { files, leftOut, otherwise } = await uncompiled(project, { 'a.md': at(now) });
      expect(leftOut).toEqual([]);
      // A line names each place where the compile can't write the lines of the file.
      expect(otherwise.length > 0).toBe(files['a.md'] !== at(now));
      expect(await again(project)).toMatchObject({ changedItems: 0, files });
    }
  });
});

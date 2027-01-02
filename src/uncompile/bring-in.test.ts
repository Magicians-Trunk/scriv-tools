/** The changes that a person chose, made in memory: what comes in, and what stays as it was. */
import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import type { ItemSpec } from '../../test/binder-items.ts';
import { LINKS } from '../../test/compile-project.ts';
import { FILED } from '../../test/committed-files.ts';
import { inMemory } from '../../test/project-in-memory.ts';
import { bare } from '../../test/round-trip.ts';
import { footnote } from '../../test/rtf-builder.ts';
import { SCRIVENER_ORDER_READER } from '../compile/order-reader.ts';
import { bringIn } from './bring-in.ts';
import type { ChosenChanges } from './bring-in.ts';
import type { ChangedFile } from './changed-files.ts';
import { folderDrift } from './folder-drift.ts';
import { pickedLook } from './picked-look.ts';
import { tiedWith } from './tied-changes.ts';

type Made = Awaited<ReturnType<typeof inMemory>>;

const TRASH: ItemSpec = { id: 'TRASH', title: 'Trash', type: 'TrashFolder' };

const PARAS = String.raw`One opens here\par\par Two follows on\par\par Three comes last`;

const filed = (first = PARAS, more: ItemSpec[] = []) =>
  inMemory([{ ...FILED[0]!, text: first }, FILED[1]!, ...more], {
    filed: true,
    format: bare,
    topLevel: [TRASH],
    compile: ({ projectSettings }) => {
      projectSettings.options.removeFootnotes = false;
    },
  });

async function looked({ given }: Made, picks: ChosenChanges['picks'] = []) {
  const drift = await folderDrift(given);
  if (drift.state !== 'compared') {
    throw new Error(drift.state);
  }
  return { drift, files: (await pickedLook(given, drift, { picks })).files };
}

/** Brings in all but the changes that `leaves` names. */
async function broughtIn(
  made: Made,
  leaves: (files: readonly ChangedFile[]) => string[] = () => [],
  picks: ChosenChanges['picks'] = [],
) {
  const { drift, files } = await looked(made, picks);
  const leave = leaves(files);
  const done = await bringIn(made.given, drift, { shown: files, picks, leave });
  return { done, files };
}

/** Writes what a bring-in made, as a save does. */
async function save(made: Made, done: Awaited<ReturnType<typeof broughtIn>>['done']) {
  if (done.state !== 'made') {
    throw new Error(JSON.stringify(done));
  }
  for (const [name, bytes] of done.files.written) {
    const file = path.join(made.dir, name);
    await made.given.fileSystem.mkdir(path.dirname(file), { recursive: true });
    await made.given.fileSystem.writeFile(file, bytes);
  }
  for (const name of done.files.removed) {
    await made.given.fileSystem.rm(path.join(made.dir, name));
  }
}

const file = (made: Made, name: string) => path.join(made.output, name);

const keyOf = (files: readonly ChangedFile[], words: string) =>
  files
    .flatMap(({ changes }) => changes)
    .filter(({ before, after }) => [before, after].some((text) => text?.includes(words)))
    .map(({ key }) => key);

/** A run of the order whose tool adds a line to each file. */
const byTool = async (_: unknown, files: readonly { file: string; text: string }[]) => ({
  texts: new Map(files.map((each) => [each.file, `${each.text}\n\nA tool wrote this\n`])),
  made: new Map(),
});

/** A run of the order whose tool leaves each file as it was. */
const byNoTool = async (_: unknown, files: readonly { file: string; text: string }[]) => ({
  texts: new Map(files.map((each) => [each.file, each.text])),
  made: new Map(),
});

/** A renamed heading and another change, with the fix picked that renames the item. */
async function pickedRename() {
  const made = await filed();
  made.edit('# Alpha\n\nOne opens here', '# Aleph\n\nSome other text', file(made, 'a.md'));
  made.edit('Bee words', 'Bee sounds', file(made, 'b.md'));
  const { files } = await looked(made);
  const [choice] = files[0]!.choices;
  const { id, kind } = choice!.fixes.find((fix) => fix.kind === 'rename')!;
  return { made, picks: [{ id, kind, file: choice!.file }] };
}

/** What stops the ingest of `QARKED`, in a project whose replacement hides where a style's text ends. */
const WHY_STOPPED = 'A replacement runs across the end';

/** A new file that such a project can't take in. */
const QARKED = '# Quay\n\nQarked\n';

/** The project of `filed`, with such a replacement. */
const replacing = () =>
  inMemory(FILED, {
    filed: true,
    format: bare,
    compile: (settings) =>
      void (settings.projectSettings.replacements = [{ replace: '| m', with: 'Q' }]),
  });

describe('the chosen changes', () => {
  it('come in, and the project then compiles to the files', async () => {
    const made = await filed();
    made.edit('Two follows', 'Two trails', file(made, 'a.md'));
    const { done } = await broughtIn(made);
    expect(done).toMatchObject({ state: 'made', warnings: [] });
    await save(made, done);
    expect(await made.texts()).toMatchObject({ 'docs/a.md': made.text(file(made, 'a.md')) });
    expect((await looked(made)).files).toEqual([]);
  });

  it('come in beside one that stays out, which still differs after', async () => {
    const made = await filed();
    made.edit('One opens', 'One starts', file(made, 'a.md'));
    made.edit('Three comes', 'Three arrives', file(made, 'a.md'));
    const { done } = await broughtIn(made, (files) => keyOf(files, 'Three'));
    await save(made, done);
    const text = (await made.texts())['docs/a.md'];
    expect(text).toContain('One starts here');
    expect(text).toContain('Three comes last');
    const { files } = await looked(made);
    expect(files.flatMap(({ changes }) => changes.map(({ after }) => after))).toEqual([
      'Three arrives last',
    ]);
  });

  it('stay out with a picked fix, which then changes nothing', async () => {
    const { made, picks } = await pickedRename();
    const { done: left } = await broughtIn(
      made,
      (found) => found[0]!.changes.map(({ key }) => key),
      picks,
    );
    if (left.state !== 'made') {
      throw new Error(JSON.stringify(left));
    }
    expect(left.lines.join('\n')).not.toContain('Aleph');
  });

  it('come in by a picked fix', async () => {
    const { made, picks } = await pickedRename();
    const before = await made.texts();
    const { done } = await broughtIn(made, undefined, picks);
    await save(made, done);
    expect(await made.texts()).toEqual({
      ...before,
      'docs/a.md': made.text(file(made, 'a.md')),
      'docs/b.md': made.text(file(made, 'b.md')),
    });
  });

  it('come in by a picked fix of a setting, in its file alone', async () => {
    const made = await inMemory(FILED, {
      filed: true,
      format: bare,
      compile: (settings) =>
        void (settings.projectSettings.replacements = [{ replace: 'xx', with: 'y' }]),
    });
    made.edit('First', 'xx', file(made, 'a.md'));
    const { files } = await looked(made);
    const of = files.flatMap(({ changes }) => changes.map(({ key }) => key));
    const drift = await folderDrift(made.given);
    if (drift.state !== 'compared') {
      throw new Error(drift.state);
    }
    const offered = await pickedLook(made.given, drift, { picks: [], of });
    const { id, kind } = offered.files[0]!.choices[0]!.fixes[0]!;
    expect(kind).toBe('setting');
    const picks = [{ id, kind, file: offered.files[0]!.file }];
    const { done } = await broughtIn(made, undefined, picks);
    expect(done).toMatchObject({
      state: 'made',
      lines: expect.arrayContaining([
        expect.stringContaining('A picked fix changes a setting of the compile'),
      ]),
    });
    await save(made, done);
    expect(made.text(file(made, 'a.md'))).toContain('xx');
  });

  it('are none where no file differs, and the project stays as it is', async () => {
    const made = await filed();
    const { done } = await broughtIn(made);
    expect(done).toEqual({
      state: 'made',
      files: { written: [], removed: [], was: [], moves: [] },
      lines: [],
      staysOut: [],
      warnings: [],
      cameIn: [],
    });
  });

  it('stay out, with why, where one waits on another that is left out', async () => {
    const made = await filed(String.raw`One opens here\par\par Two follows this road\par\par Last`);
    made.edit('Two follows this road\n\n', '', file(made, 'a.md'));
    made.edit('Last', 'Last\n\nTwo follows that road', file(made, 'a.md'));
    const before = await made.texts();
    const { done, files } = await broughtIn(made, (found) => keyOf(found, 'that road'));
    expect(done).toEqual({
      state: 'stays-out',
      changes: [
        {
          key: keyOf(files, 'this road')[0],
          words: expect.stringContaining('may be one paragraph that moved'),
        },
      ],
    });
    expect(await made.texts()).toEqual(before);
  });

  it('leave a new paragraph and a gone one as the project has them', async () => {
    const made = await filed();
    made.edit('\n\nTwo follows on', '', file(made, 'a.md'));
    made.edit('Three comes last', 'Three comes last\n\nFour is new', file(made, 'a.md'));
    made.edit('Bee words', 'Bee sounds', file(made, 'b.md'));
    const { done } = await broughtIn(made, (files) =>
      keyOf(files, 'Two').concat(keyOf(files, 'Four')),
    );
    await save(made, done);
    const texts = await made.texts();
    expect(texts['docs/a.md']).toContain('Two follows on');
    expect(texts['docs/a.md']).not.toContain('Four');
    expect(texts['docs/b.md']).toContain('Bee sounds');
  });
});

/** The files that came in whole: the name, the text and the items of each. */
const inWhole = ({ done }: Awaited<ReturnType<typeof broughtIn>>) =>
  done.state === 'made'
    ? done.cameIn.map(({ file: name, bytes, items }) => [
        name,
        new TextDecoder().decode(bytes),
        items,
      ])
    : done;

describe('the files that came in whole', () => {
  it('come with their bytes and their items, those of a new file too', async () => {
    const made = await filed();
    made.edit('Two follows', 'Two trails', file(made, 'a.md'));
    await made.given.fileSystem.writeFile(file(made, 'new.md'), '# New\n\nNew words.\n');
    expect(inWhole(await broughtIn(made))).toEqual([
      ['a.md', made.text(file(made, 'a.md')), [FILED[0]!.id]],
      ['new.md', '# New\n\nNew words.\n', [expect.any(String)]],
    ]);
  });

  it('are none for the one file of a compile to one file, which is in no folder of files', async () => {
    const made = await inMemory();
    const { file: one, text } = (await made.compiled())[0]!;
    await made.given.fileSystem.writeFile(one, text.replace('First words', 'First words and more'));
    const { done } = await broughtIn(made);
    expect(done).toMatchObject({
      state: 'made',
      cameIn: [],
      lines: [expect.stringContaining('a change to the text of "Alpha"')],
    });
  });

  it('are none that a change stays out of, and those beside it are', async () => {
    const made = await filed();
    made.edit('One opens', 'One starts', file(made, 'a.md'));
    made.edit('Three comes', 'Three arrives', file(made, 'a.md'));
    made.edit('Bee words', 'Bee sounds', file(made, 'b.md'));
    const done = await broughtIn(made, (files) => keyOf(files, 'Three'));
    expect(inWhole(done)).toMatchObject([['b.md', expect.stringContaining('Bee sounds'), {}]]);
  });

  it('are the ones that moved', async () => {
    const made = await filed();
    await made.move('docs/b.md', 'docs/c.md');
    expect(inWhole(await broughtIn(made))).toMatchObject([['c.md', expect.any(String), {}]]);
  });
});

describe('the lines of a file', () => {
  it('leave no move behind that the project has, where a new paragraph stayed out', async () => {
    const made = await filed(
      String.raw`One opens here\par\par Two follows on\par\par Three comes last\par\par Four ends it`,
    );
    made.edit(
      '\n\nThree comes last\n\nFour ends it',
      '\n\nFour ends it\n\nThree comes last',
      file(made, 'a.md'),
    );
    made.edit('One opens here', 'One opens here\n\nNew words stand apart', file(made, 'a.md'));
    const { done } = await broughtIn(made, (files) => keyOf(files, 'New words'));
    await save(made, done);
    const { files } = await looked(made);
    expect(
      files.flatMap(({ changes }) => changes.map(({ before, after }) => [before, after])),
    ).toEqual([[undefined, 'New words stand apart']]);
  });

  it('say only why a new file stays out, and not where its items come in', async () => {
    const made = await replacing();
    made.write(file(made, 'quay.md'), QARKED);
    const { files } = await looked(made);
    expect(files.flatMap(({ lines }) => lines)).toMatchObject([
      {
        words: expect.stringMatching(
          new RegExp(
            `quay\\.md cannot come in: quay\\.md: ${WHY_STOPPED} .*the paragraph's own\\.$`,
          ),
        ),
        after: QARKED,
      },
    ]);
  });

  it('keep each paragraph once, where one went beside a new one that stays out', async () => {
    const made = await filed();
    made.edit('One opens here\n\n', '', file(made, 'a.md'));
    made.edit('Two follows on', 'Two follows on\n\n# New\n\nFour is new', file(made, 'a.md'));
    const { done } = await broughtIn(made, (files) => keyOf(files, 'Four'));
    await save(made, done);
    expect((await made.texts())['docs/a.md']).toBe('# Alpha\n\nTwo follows on\n\nThree comes last');
  });

  it('stay out, with why, where a change comes apart once another is left out', async () => {
    const made = await filed();
    made.edit(
      'Three comes last',
      'Three comes last\n\n# Gamma\n\nThe bee tales\n\nMore of it',
      file(made, 'a.md'),
    );
    made.edit('Bee words', 'Cat words', file(made, 'b.md'));
    const { done, files } = await broughtIn(made, (found) => keyOf(found, 'Cat'));
    expect(files[0]!.changes.map(({ maps }) => maps)).toEqual(['document']);
    expect(done).toEqual({
      state: 'stays-out',
      changes: [
        {
          key: '["a.md","text","A"]0',
          words: expect.stringContaining('may be one paragraph that moved'),
        },
      ],
    });
  });

  it('hold all its changes together where a line differs with no change of its words', async () => {
    const made = await filed();
    made.edit('One opens', 'One starts', file(made, 'a.md'));
    made.edit('Two follows', '  Two follows', file(made, 'a.md'));
    made.edit('Three comes', 'Three goes', file(made, 'a.md'));
    const { files } = await looked(made);
    const keys = files[0]!.changes.map(({ key }) => key);
    expect(keys).toHaveLength(2);
    expect(files[0]!.together).toEqual([
      { keys, why: expect.stringContaining('The place of a change in the lines') },
    ]);
  });

  it('go in or stay out whole, where a tool wrote the file too', async () => {
    const plain = await filed();
    const made = {
      ...plain,
      given: { ...plain.given, order: { ...SCRIVENER_ORDER_READER, whole: byTool } },
    };
    const page = file(made, 'a.md');
    await made.commit(
      Object.fromEntries(
        ['docs/a.md', 'docs/b.md'].map((name) => [
          name,
          `${made.text(path.join(path.dirname(made.dir), name))}\n\nA tool wrote this\n`,
        ]),
      ),
    );
    made.edit('One opens', 'One starts', page);
    made.edit('Three comes', 'Three arrives', page);
    const { files } = await looked(made);
    const [one, three] = files[0]!.changes.map(({ key }) => key);
    expect(files[0]!.together).toEqual([
      { keys: [one, three], why: expect.stringContaining('A tool after the compile') },
    ]);
    expect(tiedWith(files, [one!], true).map(({ key }) => key)).toEqual([three]);
    const before = await made.texts();
    made.edit('Bee words', 'Bee sounds', file(made, 'b.md'));
    const { done } = await broughtIn(made, () => [one!, three!]);
    await save(made, done);
    expect(await made.texts()).toEqual({ ...before, 'docs/b.md': '# Beta\n\nBee sounds' });
  });

  it('part in a file that the tool left as it was', async () => {
    const plain = await filed();
    const order = { ...SCRIVENER_ORDER_READER, whole: byNoTool };
    const made = { ...plain, given: { ...plain.given, order } };
    made.edit('One opens', 'One starts', file(made, 'a.md'));
    made.edit('Three comes', 'Three arrives', file(made, 'a.md'));
    const { done, files } = await broughtIn(made, (found) => keyOf(found, 'Three'));
    expect(files[0]!.together).toEqual([]);
    await save(made, done);
    expect((await made.texts())['docs/a.md']).toBe(
      '# Alpha\n\nOne starts here\n\nTwo follows on\n\nThree comes last',
    );
  });

  it('go in or stay out whole, where two paragraphs became one', async () => {
    const made = await filed();
    made.edit('One opens', 'One starts', file(made, 'a.md'));
    made.edit('on\n\nThree', 'on\nThree', file(made, 'a.md'));
    const { files } = await looked(made);
    const keys = files[0]!.changes.map(({ key }) => key);
    expect(files[0]!.together).toEqual([
      { keys, why: expect.stringContaining('The place of a change in the lines') },
    ]);
    const before = await made.texts();
    made.edit('Bee words', 'Bee sounds', file(made, 'b.md'));
    const { done } = await broughtIn(made, () => keys);
    await save(made, done);
    expect((await made.texts())['docs/a.md']).toBe(before['docs/a.md']);
  });

  it('go together where a change shares them with another', async () => {
    const made = await filed();
    made.edit('One opens here\n\nTwo follows', '# New\n\nTwo trails', file(made, 'a.md'));
    const { files } = await looked(made);
    for (const { keys, why } of files[0]!.together) {
      expect(keys.length).toBeGreaterThan(1);
      expect(why).toContain('share lines');
    }
  });
});

describe('after some changes came in', () => {
  it('the words of one that stayed out show whole, and it comes in too', async () => {
    const made = await filed();
    made.edit('One opens here', 'One starts right over here', file(made, 'a.md'));
    made.edit('Three comes', 'Three arrives', file(made, 'a.md'));
    const first = await broughtIn(made, (files) => keyOf(files, 'Three'));
    await save(made, first.done);
    const { done, files } = await broughtIn(made);
    expect(files.flatMap(({ changes }) => changes)).toMatchObject([
      { before: 'Three comes last', after: 'Three arrives last' },
    ]);
    await save(made, done);
    expect((await looked(made)).files).toEqual([]);
  });

  it('a file that came in, and changed since, says that it differs', async () => {
    const made = await filed();
    made.write(file(made, 'c.md'), '# Gamma\n\nSea words\n');
    made.edit('One opens', 'One starts', file(made, 'a.md'));
    const { done } = await broughtIn(made, (files) => keyOf(files, 'One'));
    await save(made, done);
    made.edit('Sea words', 'Sea sounds', file(made, 'c.md'));
    const { files } = await looked(made);
    expect(files).toMatchObject([
      { changes: [{ before: 'One opens here' }] },
      { changes: [], lines: [{ words: expect.stringContaining('differs from') }] },
    ]);
  });
});

it.each([
  ['words', 'One opens', 'One starts', 'One begins', 'the text'],
  ['footnote', 'first remark', 'second remark', 'third remark', 'the footnote'],
])(
  'names a change apart from what came in, where the project changed the same %s',
  async (_, first, second, third, part) => {
    const made = await filed(`${PARAS}${footnote('first remark')}`);
    made.edit(first, second, file(made, 'a.md'));
    await save(made, (await broughtIn(made)).done);
    made.edit(second, third, file(made, 'a.md'));
    made.edit('Bee words', 'Bee sounds', file(made, 'b.md'));
    const { done } = await broughtIn(made);
    expect(done).toMatchObject({
      lines: [expect.stringContaining('b.md: a change to the text')],
      staysOut: [
        expect.stringContaining(`a.md: a change to ${part}`),
        expect.stringContaining("the project's words stay there"),
      ],
    });
  },
);

describe('a whole file', () => {
  it.each([
    ['new', async (made: Made) => made.write(file(made, 'c.md'), '# Gamma\n\nSea words\n')],
    ['gone', async (made: Made) => made.remove(file(made, 'b.md'))],
    ['moved', (made: Made) => made.move('docs/b.md', 'docs/sub/b.md')],
  ])('that is %s stays out, while another change comes in', async (_kind, change) => {
    const made = await filed();
    made.write(path.join(made.output, 'sub', '.keep'), '');
    const before = await made.texts();
    await change(made);
    made.edit('One opens', 'One starts', file(made, 'a.md'));
    const { done, files } = await broughtIn(made, (found) =>
      found.flatMap(({ whole }) => (whole ? [whole.key] : [])),
    );
    expect(files.filter(({ whole }) => whole?.comesIn)).toHaveLength(1);
    await save(made, done);
    expect(await made.texts()).toEqual({
      ...before,
      'docs/a.md': before['docs/a.md']!.replace('One opens', 'One starts'),
    });
  });

  it('that the project can take only in part has no tick, and the others come in beside it', async () => {
    const made = await filed();
    made.write(file(made, 'c.md'), made.text(file(made, 'b.md')));
    made.remove(file(made, 'b.md'));
    made.edit('One opens', 'One starts', file(made, 'a.md'));
    const before = await made.texts();
    const { done, files } = await broughtIn(made);
    const c = files.find((each) => each.file === file(made, 'c.md'))!;
    expect(c.whole).toMatchObject({ comesIn: false, why: expect.any(String) });
    const why = c.lines.map(({ words }) => words);
    expect(why.length).toBeGreaterThan(0);
    expect(why.join(' ').replaceAll(`${c.file} cannot come in: `, '')).toBe(c.whole!.why);
    expect(done).toMatchObject({
      lines: [expect.stringContaining('a.md: a change to the text')],
      staysOut: [expect.stringContaining('b.md: the file went, and its items stay')],
      warnings: why,
    });
    await save(made, done);
    expect(await made.texts()).toEqual({
      ...before,
      'docs/a.md': before['docs/a.md']!.replace('One opens', 'One starts'),
    });
  });

  it('that went stays, where the new file that it can be is left out', async () => {
    const made = await filed();
    made.remove(file(made, 'b.md'));
    made.write(file(made, 'c.md'), '# Gamma\n\nFresh start\n');
    made.edit('One opens', 'One starts', file(made, 'a.md'));
    const before = await made.texts();
    const { done, files } = await broughtIn(made, (found) =>
      found.flatMap(({ whole }) => (whole?.comesIn ? [whole.key] : [])),
    );
    expect(files.filter(({ whole }) => whole?.comesIn === false)).toHaveLength(1);
    await save(made, done);
    expect((await made.texts())['docs/b.md']).toBe(before['docs/b.md']);
  });

  it('whose link the person has yet to place has no tick, and says why', async () => {
    // The compile writes a.md for a link to each of the two: one opens the file, one has no heading.
    const made = await inMemory([FILED[0]!, { ...FILED[0]!, id: 'D', title: '' }], {
      filed: true,
      format: bare,
      compile: LINKS,
    });
    made.write(file(made, 'c.md'), '# Gamma\n\nSee [it](a.md) here\n');
    const { files } = await looked(made);
    expect(files.map(({ whole }) => whole)).toEqual([
      expect.objectContaining({ comesIn: false, why: expect.stringContaining('link') }),
    ]);
  });

  it('whose link goes to one item alone has a tick, and comes in named', async () => {
    const made = await inMemory([FILED[0]!, { ...FILED[0]!, id: 'D', title: 'Dee' }], {
      filed: true,
      format: bare,
      compile: LINKS,
    });
    made.write(file(made, 'c.md'), '# Gamma\n\nSee [it](a.md) here\n');
    const { done, files } = await broughtIn(made);
    expect(files.map(({ whole }) => whole?.comesIn)).toEqual([true]);
    expect(done).toMatchObject({ lines: [expect.stringContaining('c.md')], warnings: [] });
  });

  it('that the project can not hold has no tick, and stays out with why as the rest comes in', async () => {
    const made = await replacing();
    made.write(file(made, 'c.md'), QARKED);
    made.edit('First', 'Third', file(made, 'a.md'));
    const { done, files } = await broughtIn(made);
    const why = expect.stringContaining(WHY_STOPPED);
    expect(files.at(-1)!.whole).toMatchObject({ comesIn: false, why });
    expect(done).toMatchObject({
      lines: [expect.stringContaining('a.md: a change to the text')],
      staysOut: [],
      warnings: [why],
    });
  });

  it('that holds a word of a change that is left out stops, with why', async () => {
    const made = await filed('He saw the zebra here');
    made.edit('zebra', 'horse', file(made, 'a.md'));
    made.write(file(made, 'c.md'), '# Gamma\n\nZebra tales\n');
    const { done, files } = await broughtIn(made, (found) => keyOf(found, 'zebra'));
    expect(files.at(-1)!.whole).toMatchObject({ key: '["c.md"]', comesIn: true });
    expect(done).toEqual({
      state: 'stays-out',
      changes: [{ key: '["c.md"]', words: expect.stringContaining('may be one paragraph') }],
    });
  });

  it('that moved comes in without a change of it', async () => {
    const made = await filed();
    made.write(path.join(made.output, 'sub', '.keep'), '');
    await made.move('docs/a.md', 'docs/sub/a.md');
    made.edit('One opens', 'One starts', file(made, 'sub/a.md'));
    const { done } = await broughtIn(made, (files) => keyOf(files, 'One'));
    await save(made, done);
    expect((await made.texts())['docs/sub/a.md']).toContain('One opens');
  });
});

describe('the changes that go together', () => {
  it('are the halves of a move', async () => {
    const made = await filed();
    made.edit('\n\nTwo follows on', '', file(made, 'a.md'));
    made.edit('Bee words', 'Bee words\n\nTwo follows on', file(made, 'b.md'));
    const { files } = await looked(made);
    const [first, second] = keyOf(files, 'Two');
    expect(tiedWith(files, [first!], true)).toEqual([
      { key: second, why: expect.stringContaining('may have moved') },
    ]);
  });

  it('are none that share a common word alone, and each comes in without the other', async () => {
    const more = { id: 'E', title: 'Else', custom: { targetfile: 'e.md' } };
    const text = 'She met a dog there, and the cat saw a man';
    for (const at of [0, 1]) {
      const made = await filed('He saw the cat here', [{ ...more, text }]);
      made.edit('the cat', 'a cat', file(made, 'a.md'));
      made.edit('a dog', 'the dog', file(made, 'e.md'));
      const { files } = await looked(made);
      const keys = files.flatMap(({ changes }) => changes.map(({ key }) => key));
      expect(keys).toHaveLength(2);
      expect(tiedWith(files, [keys[at]!], true)).toEqual([]);
      const { done } = await broughtIn(made, () => [keys[at]!]);
      await save(made, done);
      const texts = await made.texts();
      expect(texts['docs/a.md']).toContain(at === 0 ? 'saw the cat' : 'saw a cat');
      expect(texts['docs/e.md']).toContain(at === 0 ? 'met the dog' : 'met a dog');
    }
  });

  it('are none where a change shares the words beside one that is left out', async () => {
    const made = await filed('They walk along the old river bank at night', [
      {
        id: 'E',
        title: 'Else',
        custom: { targetfile: 'e.md' },
        text: 'We rest along the old river',
      },
    ]);
    made.edit('at night', 'at noon', file(made, 'a.md'));
    made.edit('We rest along the old river', 'We rest', file(made, 'e.md'));
    const { done } = await broughtIn(made, (files) => keyOf(files, 'night'));
    await save(made, done);
    expect((await made.texts())['docs/e.md']).toBe('# Else\n\nWe rest');
  });

  it('are the halves of a move of a short paragraph', async () => {
    const made = await filed(String.raw`Bee words\par\par Two follows on`, [
      { id: 'E', title: 'Else', custom: { targetfile: 'e.md' }, text: 'Else words' },
    ]);
    made.edit('Bee words\n\n', '', file(made, 'a.md'));
    made.edit('Else words', 'Else words\n\nBee words', file(made, 'e.md'));
    const { files } = await looked(made);
    const [first, second] = keyOf(files, 'Bee');
    expect(tiedWith(files, [first!], true).map(({ key }) => key)).toEqual([second]);
  });

  it('stop where a word that stands nowhere else is in both, whichever is left out', async () => {
    for (const at of [0, 1]) {
      const made = await filed('He saw the zebra here');
      made.edit('zebra', 'horse', file(made, 'a.md'));
      made.edit('Bee words', 'Bee zebra words', file(made, 'b.md'));
      const { done } = await broughtIn(made, (files) => [keyOf(files, 'zebra')[at]!]);
      expect(done).toMatchObject({
        state: 'stays-out',
        changes: [{ words: expect.stringContaining('"zebra" and "zebra" share words') }],
      });
    }
  });

  it('stop with why, where one was chosen without the other', async () => {
    const made = await filed();
    made.edit('\n\nTwo follows on', '', file(made, 'a.md'));
    made.edit('Bee words', 'Bee words\n\nTwo follows on', file(made, 'b.md'));
    for (const at of [0, 1]) {
      const { done } = await broughtIn(made, (files) => [keyOf(files, 'Two')[at]!]);
      expect(done).toMatchObject({ state: 'stays-out', changes: [{ words: expect.any(String) }] });
    }
  });
});

it('makes nothing where a file is not as the person saw it', async () => {
  const made = await filed();
  made.edit('One opens', 'One starts', file(made, 'a.md'));
  const { files } = await looked(made);
  made.edit('One starts', 'One begins', file(made, 'a.md'));
  const { drift } = await looked(made);
  const done = await bringIn(made.given, drift, { shown: files, picks: [], leave: [] });
  expect(done).toMatchObject({ state: 'changed', dropped: [] });
});

it('makes nothing where other items go to the Trash with a file than the person saw', async () => {
  const made = await filed();
  await made.given.fileSystem.rm(file(made, 'a.md'));
  const { drift, files } = await looked(made);
  const shown = files.map((each) => ({
    ...each,
    lines: each.lines.map((line) => ({ ...line, items: [{ id: 'B', title: 'Bee' }] })),
  }));
  const done = await bringIn(made.given, drift, { shown, picks: [], leave: [] });
  expect(done).toMatchObject({ state: 'changed', dropped: [] });
  expect((await broughtIn(made)).done.state).toBe('made');
});

/** The new items of a bring-in, by the folders of their files. */
function cameIn(made: Made, done: Awaited<ReturnType<typeof broughtIn>>['done']) {
  if (done.state !== 'made') {
    throw new Error(JSON.stringify(done));
  }
  const held = new Set(['A', 'B', 'TRASH']);
  const ids = done.files.written.flatMap(
    ([name]) => /^Files\/Data\/([^/]+)\//.exec(name)?.[1] ?? [],
  );
  return [...new Set(ids)].filter((id) => !held.has(id) && !made.dir.includes(id)).toSorted();
}

describe('a new item', () => {
  const NEW = '\n\n# New\n\nIt is new\n';

  it('takes the same ID each time that the same change comes in', async () => {
    const made = await filed();
    made.edit('Bee words', `Bee words${NEW}`, file(made, 'b.md'));
    made.write(file(made, 'c.md'), '# Sea\n\nSea words\n');
    const first = cameIn(made, (await broughtIn(made)).done);
    expect(first).toHaveLength(2);
    expect(cameIn(made, (await broughtIn(made)).done)).toEqual(first);
    made.edit('One opens', 'One starts', file(made, 'a.md'));
    expect(cameIn(made, (await broughtIn(made)).done)).toEqual(expect.arrayContaining(first));
  });

  it('takes an ID of its own beside one that reads the same', async () => {
    const made = await filed();
    made.edit('Bee words', `Bee words${NEW}${NEW}`, file(made, 'b.md'));
    made.write(file(made, 'c.md'), '# New\n\nIt is new\n');
    expect(cameIn(made, (await broughtIn(made)).done)).toHaveLength(3);
  });

  it('takes another ID where the project has an item by that one', async () => {
    const made = await filed();
    made.edit('Bee words', `Bee words${NEW}`, file(made, 'b.md'));
    const [first] = cameIn(made, (await broughtIn(made)).done);
    const again = await filed(PARAS, [
      { id: first!, title: 'Taken', custom: { targetfile: 'd.md' } },
    ]);
    again.edit('Bee words', `Bee words${NEW}`, file(again, 'b.md'));
    const { done } = await broughtIn(again);
    const [other] = cameIn(again, done).filter((id) => id !== first);
    expect(other).toMatch(/^[0-9A-F-]{36}$/);
  });
});

/** The pairs of items that share a move in what came in. */
const movesOf = (done: Awaited<ReturnType<typeof broughtIn>>['done']) =>
  done.state === 'made' ? done.files.moves.map((pair) => pair.toSorted()) : undefined;

describe('the items that share a move', () => {
  it('are named, where a paragraph goes to another file', async () => {
    const made = await filed();
    made.edit('Two follows on\n\n', '', file(made, 'a.md'));
    made.edit('Bee words', 'Bee words\n\nTwo follows on', file(made, 'b.md'));
    expect(movesOf((await broughtIn(made)).done)).toEqual([[FILED[0]!.id, FILED[1]!.id]]);
  });

  it('are named, where a new item takes text', async () => {
    const made = await filed();
    made.edit('Two follows', '# New\n\nTwo follows', file(made, 'a.md'));
    const { done } = await broughtIn(made);
    const [added] = cameIn(made, done).filter((id) => id !== FILED[0]!.id);
    expect(movesOf(done)).toEqual([[FILED[0]!.id!, added!].toSorted()]);
  });

  it('are named, where a new document takes the text of an item that goes to the Trash', async () => {
    const made = await filed();
    made.edit('# Alpha\n\nOne opens here', '# Omega\n\nQuite another text', file(made, 'a.md'));
    const { drift } = await looked(made);
    const [choice] = drift.changed.flatMap(({ choices }) => choices);
    const replace = choice!.fixes.find(({ kind }) => kind === 'replace')!;
    const { done } = await broughtIn(made, undefined, [{ ...replace, file: choice!.file }]);
    const [added] = cameIn(made, done).filter((id) => id !== FILED[0]!.id);
    expect(movesOf(done)).toEqual([[FILED[0]!.id!, added!].toSorted()]);
  });

  it('are none, where nothing moved', async () => {
    const made = await filed();
    made.edit('Two follows', 'Two trails', file(made, 'a.md'));
    made.edit('Bee words', 'Bee sounds', file(made, 'b.md'));
    expect(movesOf((await broughtIn(made)).done)).toEqual([]);
  });
});

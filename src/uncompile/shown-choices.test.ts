/** Which changes of a look wait for each question that the uncompile asks. */
import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import type { ItemSpec } from '../../test/binder-items.ts';
import { FILED, ITEMS, lossy } from '../../test/committed-files.ts';
import { layouts, LINKS } from '../../test/compile-project.ts';
import type { FixtureOptions } from '../../test/fixture.ts';
import { inMemory } from '../../test/project-in-memory.ts';
import { bare } from '../../test/round-trip.ts';
import { link, PARA } from '../../test/rtf-builder.ts';
import { SCRIVENER_ORDER_READER } from '../compile/order-reader.ts';
import type { OrderReader } from '../compile/order-reader.ts';
import type { ChangedFile } from './changed-files.ts';
import { folderDrift } from './folder-drift.ts';

type Made = Awaited<ReturnType<typeof inMemory>>;

const TRASH: ItemSpec = { id: 'TRASH', title: 'Trash', type: 'TrashFolder' };
const GAMMA: ItemSpec = { id: 'C', title: 'Gamma', text: 'Gee words' };

/** A project whose compile writes one file, with edits of that file. */
const oneFile =
  (items: ItemSpec[], options: Partial<FixtureOptions>, ...edits: [string, string][]) =>
  async () => {
    const made = await inMemory(items, { topLevel: [TRASH], ...options });
    for (const [piece, put] of edits) {
      made.edit(piece, put);
    }
    return made;
  };

const inCapitals: FixtureOptions['format'] = (format) => {
  bare(format);
  layouts(format).textSection.titles = { titleCase: 'Uppercase' };
};

/** Two styles that the format writes alike. */
const boxed: Partial<FixtureOptions> = {
  styles: ['Aside', 'Box'].map((name) => ({ name, id: `S-${name}`, type: 'Para' })),
  format: (format) => {
    bare(format);
    const box = { type: 'Para', prefix: ':::box\n', suffix: '\n:::' };
    format.styles!.push(...['Aside', 'Box'].map((name) => ({ ...box, name, id: `F-${name}` })));
  },
};

/** A link to a file of two items. */
async function linked() {
  const items = [...FILED, { id: 'C', text: 'Gee words', custom: { targetfile: 'b.md' } }];
  const made = await inMemory(items, { filed: true, format: bare, compile: LINKS });
  made.edit('First words', 'First [here](b.md) words', path.join(made.output, 'a.md'));
  return made;
}

const FOX = 'The quick brown fox runs over the lazy dog';
const REMARKED: ItemSpec = {
  ...ITEMS[0]!,
  text: `One here${PARA}${PARA}See ${link('scrivcmt://C1', 'the words')} now`,
  comment: { id: 'C1', text: 'A remark' },
};

/** Words with a comment on them. */
const remark = (id: string, on: string) => link(`scrivcmt://${id}`, on);

/** The files that differ. */
async function changedIn(
  { given }: Made,
  order: OrderReader = given.order,
): Promise<ChangedFile[]> {
  const drift = await folderDrift({ ...given, order });
  return drift.state === 'compared' ? drift.changed : [];
}

/** Each question by the kind of its first fix, with the text that each change which waits has now. */
const askedIn = (files: readonly ChangedFile[]) =>
  files.flatMap(({ changes, choices }) =>
    choices.map(({ fixes, keys }) => [
      fixes[0]!.kind,
      changes.filter(({ key }) => keys.includes(key)).map(({ before, after }) => after ?? before),
    ]),
  );

describe('the changes that wait for a question', () => {
  it.each<[string, () => Promise<Made>, [string, string[]][]]>([
    [
      'a section that went',
      oneFile([...ITEMS, GAMMA], { format: bare }, ['# Beta\n\nBee words\n\n', '']),
      [['trash', ['# Beta', 'Bee words']]],
    ],
    [
      'the places of two new headings',
      oneFile(ITEMS, { format: lossy }, [
        'Bee words',
        'Bee words\n\n# ONE\n\nfirst\n\n# TWO\n\nsecond',
      ]),
      [
        ['heading-place', ['# ONE', 'first']],
        ['heading-place', ['# TWO', 'second']],
      ],
    ],
    [
      'the places of two new headings with the same words',
      oneFile(ITEMS, { format: lossy }, [
        'Bee words',
        'Bee words\n\n# NEW\n\nfirst\n\n# NEW\n\nsecond',
      ]),
      [
        ['heading-place', ['# NEW', 'first']],
        ['heading-place', ['# NEW', 'second']],
      ],
    ],
    [
      'the case of a title',
      oneFile(ITEMS, { format: inCapitals }, ['Bee words', 'Bee words\n\n# NEW\n\nfirst']),
      [['title-case', ['# NEW', 'first']]],
    ],
    ['a link', linked, [['link-item', ['First [here](b.md) words']]]],
    [
      'a style, with the text after it that goes in with it',
      oneFile(ITEMS, boxed, ['Bee words', 'Bee words\n\n:::box\nIn it\n:::\n\nplain']),
      [['style', [':::box\nIn it\n:::', 'plain']]],
    ],
    [
      'a paragraph that may have moved',
      oneFile(
        [{ ...ITEMS[0]!, text: FOX }, ITEMS[1]!],
        { format: bare },
        [FOX, '<div>html</div>'],
        ['Bee words', 'Bee words\n\nThe quick brown fox jumps over the lazy dog'],
      ),
      [['two-changes', ['The quick brown fox jumps over the lazy dog']]],
    ],
    [
      'a comment with no sure place',
      oneFile(
        [REMARKED, ITEMS[1]!],
        { format: bare },
        ['\n\nSee the words now', ''],
        ['Bee words', 'Bee the words text\n\nCee the words end'],
      ),
      [['comment-place', ['See the words now', 'Bee the words text', 'Cee the words end']]],
    ],
  ])('are those of %s', async (_, make, asked) => {
    expect(askedIn(await changedIn(await make()))).toEqual(asked);
  });

  it("are those that change a tool's own words", async () => {
    const made = await oneFile(ITEMS, { format: bare })();
    const order: OrderReader = {
      ...SCRIVENER_ORDER_READER,
      files: [made.output],
      whole: async (_model, files) => ({
        texts: new Map(files.map(({ file, text }) => [file, text.replace('First', '1st')])),
        made: new Map(),
      }),
      again: () => order,
    };
    made.edit('First words', 'Initial words');
    made.edit('Bee words', 'Sea words');
    const [file] = await changedIn(made, order);
    const [choice] = file!.choices;
    expect(choice!.fixes.map(({ kind }) => kind)).toEqual(['file-words']);
    const waiting = file!.changes.filter(({ key }) => choice!.keys.includes(key));
    expect(waiting.map(({ words }) => words)).toEqual([expect.stringContaining('Initial')]);
    expect(file!.changes).toHaveLength(2);
  });

  it('are in another file, where only that one has the words of a comment', async () => {
    const [first, second] = FILED;
    const made = await inMemory(
      [
        { ...first!, text: 'red fox dog see' },
        {
          ...second!,
          text: `lake king ${link('scrivcmt://C1', 'see')} the lazy`,
          comment: { id: 'C1', text: 'A remark' },
        },
      ],
      { filed: true, format: bare },
    );
    made.edit('red fox dog see', 'red fox more see', path.join(made.output, 'a.md'));
    made.write(path.join(made.output, 'b.md'), '# Omega\n\nQuite another');
    const files = await changedIn(made);
    const asked = askedIn(files.filter(({ file }) => file.endsWith('a.md')));
    expect(asked).toEqual([['comment-place', ['red fox more see']]]);
  });

  it('are the place of a comment, where that waits for another comment first', async () => {
    const [first, second] = FILED;
    const made = await inMemory(
      [
        { ...first!, text: 'blue now door' },
        {
          ...second!,
          text: [
            `lake red ${remark('C1', 'lake')} now`,
            `of ${remark('C2', 'fox')} blue hen`,
            `${remark('C3', 'lazy')} hen fox lake`,
          ].join(PARA + PARA),
          comment: ['C1', 'C2', 'C3'].map((id) => ({ id, text: `Note ${id}` })),
        },
      ],
      { filed: true, format: bare },
    );
    made.write(path.join(made.output, 'b.md'), '# Beta\n\nlazy less fox lake');
    const [file] = await changedIn(made);
    const asked = askedIn([file!]).filter(([kind]) => kind === 'comment-place');
    expect(asked).toHaveLength(3);
    for (const [, about] of asked) {
      expect(about).toContain('lazy less fox lake');
    }
  });

  it('are the paragraph of a possible move, where it waits for another reason first', async () => {
    const made = await oneFile(
      [
        { id: 'A', title: 'Alpha', text: `lake of song song${PARA}${PARA}fox song song blue red` },
        {
          id: 'B',
          title: 'Beta',
          text: `go lake dog go lake king hen${PARA}${PARA}see blue night see dog lake red`,
        },
        { id: 'C', title: 'Gamma', text: 'night song night red king king go' },
        { id: 'D', title: 'Delta', text: 'door door of now song' },
      ],
      {
        format: (format) => {
          bare(format);
          layouts(format).textSection.titles = { mmdHashCount: 1 };
        },
      },
    )();
    const put = 'see blue night see dog NEW red';
    made.write(
      made.output,
      `# Omega\n\nQuite another\n\n# Gamma\n\nnight song night red king king go\n\n${put}`,
    );
    const files = await changedIn(made);
    const moves = files
      .flatMap(({ choices }) => choices)
      .filter(({ question }) => question.includes(`"${put}" came at another`));
    const changes = files.flatMap((file) => file.changes);
    expect(moves.length).toBeGreaterThan(0);
    for (const { keys } of moves) {
      const about = changes.filter(({ key }) => keys.includes(key));
      expect(about.map(({ after }) => after)).toContain(put);
    }
  });

  it('are none for a file that may have moved, whose question stands at the first file', async () => {
    const twins = FILED.map((item) => ({ ...item, title: '', text: 'The same words' }));
    const made = await inMemory(twins, { filed: true, format: bare });
    made.write(path.join(made.output, 'in', 'c.md'), made.text(path.join(made.output, 'a.md')));
    await made.move('docs/a.md', 'docs/in/a.md');
    await made.move('docs/b.md', 'docs/in/b.md');
    const files = await changedIn(made);
    expect(files.slice(1).flatMap(({ choices }) => choices)).toEqual([]);
    expect(files[0]!.choices).toMatchObject(
      ['a.md', 'b.md'].map((name) => ({ file: path.join(made.output, 'in', name), keys: [] })),
    );
  });
});

import { describe, expect, it } from 'vite-plus/test';
import { fixtureProject, STYLES } from '../../test/fixture.ts';
import { BULLET, footnote, LIST, listItem, PARA, PLAIN, table } from '../../test/rtf-builder.ts';
import { makeEdits } from '../edit/document-edits.ts';
import { mergeDocument } from './document-merge.ts';
import { documentFaces } from './paragraph-faces.ts';
import { projectDocuments } from '../document/document.ts';
import { readParagraphs } from '../edit/edit-pieces.ts';
import { plainText } from './text-compare.ts';

async function merged(
  base: string,
  ours: string,
  theirs: string,
  choose?: Parameters<typeof mergeDocument>[4],
) {
  const styles = [STYLES.heading];
  const items = [base, ours, theirs].map((text, at) => {
    const id = 'ABC'[at]!;
    return { id, title: id, text, styles };
  });
  const project = await fixtureProject({ items });
  const documents = projectDocuments(project.dir, project.files);
  const [a, b, c] = await Promise.all(['A', 'B', 'C'].map((id) => documents.promises.text(id)));
  const result = await mergeDocument(project, a!, b!, c!, choose);
  const read = readParagraphs(project, result.document);
  const faces = documentFaces(project, result.document).map(({ whole }) => whole);
  return { ...result, read, faces, words: read.map(({ text }) => plainText(text)) };
}

const cell = (text: string) => ({ text });

const row = (a: string, b: string) => [cell(a), cell(b)];

const grid = (...rows: ReturnType<typeof row>[]) => table(rows);

/** A picture of those bytes. */
const picture = (bytes: string) => String.raw`{\*\shppict{\pict\jpegblip\picw1\pich1 ${bytes}}}`;

/** What a merge says of paragraphs that each side adds at one place, for a choice. */
async function chosen(
  [base, ours, theirs]: readonly (readonly string[])[],
  choose?: Parameters<typeof merged>[3],
) {
  const texts = [base, ours, theirs].map((each) => each!.join(PARA));
  const { words, conflicts } = await merged(texts[0]!, texts[1]!, texts[2]!, choose);
  return [words, conflicts.map(({ reason }) => reason)];
}

/** An item of a list. */
const item = (text: string) => `${LIST}${listItem(1, 0, BULLET, text)}`;

/** How the merge of three texts ends. */
const endOf = async (...sides: [string, string, string]) =>
  (await merged(...sides)).document.paragraphs.at(-1)!.end.kind;

describe('the line break that ends a text', () => {
  it('goes where theirs takes it, and ours leaves the end as it was', async () => {
    const text = `One${PARA}Two${PARA}`;
    expect(await endOf(text, text, `One${PARA}Two`)).toBe('document');
    expect(await endOf(text, text, 'One')).toBe('document');
    expect(await endOf(text, `1${PARA}Two${PARA}`, `One${PARA}Two`)).toBe('document');
  });

  it('stays where both keep it, and where ours adds text there', async () => {
    const text = `One${PARA}`;
    expect(await endOf(text, text, `1${PARA}`)).toBe('paragraph');
    expect(await endOf(text, `${text}Two${PARA}`, 'One')).toBe('paragraph');
  });
});

describe('merging a document', () => {
  it('applies changes to different paragraphs', async () => {
    const { words, conflicts } = await merged(
      `first line here${PARA}second line here`,
      `first line changed${PARA}second line here`,
      `first line here${PARA}second words here`,
    );
    expect(conflicts).toEqual([]);
    expect(words).toEqual(['first line changed', 'second words here']);
  });

  it('applies changes to different words of a paragraph', async () => {
    const base = 'alpha beta gamma delta';
    const both = await merged(base, 'ALPHA beta gamma delta', 'alpha beta gamma DELTA');
    expect(both.words).toEqual(['ALPHA beta gamma DELTA']);
  });

  it('applies a restyle beside changed words', async () => {
    const project = await fixtureProject({
      items: [
        { id: 'A', title: 'A', text: 'alpha beta gamma delta' },
        { id: 'B', title: 'B', text: 'alpha beta gamma changed' },
      ],
    });
    const documents = projectDocuments(project.dir, project.files);
    const restyled = await documents.promises.text('A');
    await makeEdits(project, restyled, [{ kind: 'style', paragraph: 0, style: 'Heading 1' }]);
    const { conflicts, document } = await mergeDocument(
      project,
      await documents.promises.text('A'),
      await documents.promises.text('B'),
      restyled,
    );
    expect(conflicts).toEqual([]);
    const [read] = readParagraphs(project, document);
    expect(read).toMatchObject({ style: 'Heading 1' });
    expect(plainText(read!.text)).toBe('alpha beta gamma changed');
  });

  it('conflicts on the same words and keeps ours, until a person chooses', async () => {
    const args = ['the old word stays', 'the new word stays', 'the other word stays'] as const;
    const left = await merged(...args);
    expect(left.conflicts).toHaveLength(1);
    expect(left.conflicts[0]?.reason).toBe('words');
    expect(left.words).toEqual(['the new word stays']);
    expect(await merged(...args, () => 'theirs')).toMatchObject({
      conflicts: [],
      words: ['the other word stays'],
    });
    expect(await merged(...args, () => 'ours')).toMatchObject({
      conflicts: [],
      words: ['the new word stays'],
    });
  });

  it('conflicts on two changes to one word', async () => {
    const { conflicts } = await merged('the color here', 'the colour here', 'the colors here');
    expect(conflicts).toHaveLength(1);
  });

  it('adds both sides new paragraphs at one place, ours first, and one the same only once', async () => {
    const base = `one${PARA}two`;
    expect(
      (await merged(base, `one${PARA}ours${PARA}two`, `one${PARA}theirs${PARA}two`)).words,
    ).toEqual(['one', 'ours', 'theirs', 'two']);
    const same = `one${PARA}new${PARA}two`;
    expect((await merged(base, same, same)).words).toEqual(['one', 'new', 'two']);
  });

  const river = 'This page is about the river and its boats.';
  const closing = ' A closing thought one.';

  it.each([
    [
      'at the end',
      `${river}${closing}`,
      `This page is about the wide river and its boats.${closing}`,
    ],
    [
      'in the middle',
      'This page is about the old river and its boats.',
      'This big page is about the old river and its boats.',
    ],
    ['at the start', `Hello. ${river}`, 'Hello. This page is about the wide river and its boats.'],
    ['taken out', 'This page is about the river.', 'This big page is about the river.'],
    [
      'changed',
      'This page is about the sea and its boats.',
      'This big page is about the sea and its boats.',
    ],
  ])('makes a change once that ours holds beside other words: %s', async (_where, theirs, ours) => {
    const { words, conflicts } = await merged(river, ours, theirs);
    expect([words, conflicts]).toEqual([[ours], []]);
  });

  it('makes a change once where ours has other words inside it too', async () => {
    const ours = 'This page is about the wide river and its boats. A closing long thought one.';
    expect((await merged(river, ours, `${river}${closing}`)).words).toEqual([ours]);
  });

  it('adds a paragraph once that ours holds, between blank ones and beside one like it', async () => {
    const blank = ['The wide one.', '', 'New.', '', 'Next.'];
    const among = await merged(
      ['The one.', '', 'Next.'].join(PARA),
      blank.join(PARA),
      ['The one.', '', 'New.', '', 'Next.'].join(PARA),
    );
    expect(among.words).toEqual(blank);
    const like = ['Install the app on your own new Mac', 'Install the app on a Mac', 'End'];
    const beside = await merged(
      ['Install the app on Mac', 'End'].join(PARA),
      like.join(PARA),
      ['Install the app on Mac', like[1], 'End'].join(PARA),
    );
    expect(beside.words).toEqual(like);
  });

  it('adds a sentence again that the base holds already, as theirs does', async () => {
    const { words } = await merged(
      `${river}${closing}`,
      `This page is about the wide river and its boats.${closing}`,
      `${river}${closing}${closing}`,
    );
    expect(words).toEqual([`This page is about the wide river and its boats.${closing}${closing}`]);
  });

  it('reads a sentence at one place though its words stand beside it too', async () => {
    const theirs = 'The long way to the stone. stone goes by. And back home.';
    const ours = 'The long way to the stone. stone goes by. And TYPED back home.';
    expect((await merged('stone goes by.', ours, theirs)).words).toEqual([ours]);
  });

  describe('where ours splits a paragraph that theirs changes', () => {
    const whole = `${river}${closing}`;

    it.each([
      ['at its start', ['', whole]],
      ['in its middle', ['This page is about', ` the river and its boats.${closing}`]],
      ['before the words that theirs adds', [river, ' A closing thought one.']],
      ['inside those words', [`${river} A closing`, ' thought one.']],
      ['at its end', [whole, '']],
      ['more than once', ['This page', ' is about', '', ` the river and its boats.${closing}`]],
      [
        'with words of its own',
        ['This page is about', 'Mine.', ` the wide river and its boats.${closing}`],
      ],
    ])('makes nothing again that the parts hold: %s', async (_where, parts) => {
      const { words, conflicts } = await merged(
        `${river}${PARA}Next.`,
        [...parts, 'Next.'].join(PARA),
        `${whole}${PARA}Next.`,
      );
      expect([words, conflicts]).toEqual([[...parts, 'Next.'], []]);
    });

    it('makes a change in the part that holds its place', async () => {
      const parts = ['This page is about', ' the river and its boats.'];
      expect((await merged(river, parts.join(PARA), whole)).words).toEqual([
        parts[0],
        `${parts[1]}${closing}`,
      ]);
      const front = 'This long page is about the river and its boats.';
      expect((await merged(river, parts.join(PARA), front)).words).toEqual([
        'This long page is about',
        parts[1],
      ]);
    });

    it('leaves other words at one place of a part as a conflict', async () => {
      const parts = ['This page is about', ' the river and its boats. My own end.'];
      const { words, conflicts } = await merged(river, parts.join(PARA), whole);
      expect(words).toEqual(parts);
      expect(conflicts.map(({ reason }) => reason)).toEqual(['words']);
    });

    it('leaves a change across two parts as a conflict', async () => {
      const parts = ['This page is about', ' the river and its boats.'];
      const { words, conflicts } = await merged(
        river,
        parts.join(PARA),
        'This page river and its boats.',
      );
      expect(words).toEqual(parts);
      expect(conflicts.map(({ reason }) => reason)).toEqual(['words']);
    });

    it('finds the parts past a paragraph that both sides took away', async () => {
      const parts = ['This page is about', ` the river and its boats.${closing}`];
      const base = `${river}${PARA}Something else entirely here.${PARA}End`;
      const { words } = await merged(base, [...parts, 'End'].join(PARA), `${whole}${PARA}End`);
      expect(words).toEqual([...parts, 'End']);
    });
  });

  it('adds paragraphs once that ours holds with some of its own beside them', async () => {
    const own = ['one', 'new', 'mine', 'newer', 'mine too', 'two'];
    const theirs = ['one', 'new', 'newer', 'two'].join(PARA);
    expect((await merged(`one${PARA}two`, own.join(PARA), theirs)).words).toEqual(own);
    const retyped = ['one', 'new', 'newer', 'written over whole'];
    expect((await merged(`one${PARA}two`, retyped.join(PARA), theirs)).words).toEqual(retyped);
  });

  it('adds a paragraph that holds another picture than the one ours adds there', async () => {
    const base = `one${PARA}two`;
    const [one, other] = ['ffd8', 'ffd9'].map((bytes) => `one${PARA}${picture(bytes)}${PARA}two`);
    expect((await merged(base, one!, other!)).words).toHaveLength(4);
    expect((await merged(base, one!, one!)).words).toHaveLength(3);
  });

  it('adds a row to a table beside a paragraph the other side removed', async () => {
    const { refused, conflicts, words } = await merged(
      `${grid(row('a', 'b'), row('c', 'd'))}after${PARA}more`,
      `${grid(row('a', 'b'), row('c', 'd'))}after`,
      `${grid(row('a', 'b'), row('c', 'd'), row('e', 'f'))}after${PARA}more`,
    );
    expect(conflicts).toEqual([]);
    expect(refused).toBeUndefined();
    expect(words.slice(-3)).toEqual(['e', 'f', 'after']);
  });

  describe('a paragraph that both sides add with other words', () => {
    const [one, other] = ['Bring the old map to camp.', 'Bring the old map to town.'];

    it('is a conflict that names the edit of each side, and keeps ours', async () => {
      const { words, conflicts } = await merged(
        `one${PARA}two`,
        ['one', one, 'two'].join(PARA),
        ['one', other, 'two'].join(PARA),
      );
      expect(words).toEqual(['one', one, 'two']);
      expect(conflicts).toMatchObject([
        { reason: 'paragraphs', edit: { kind: 'paragraphs' }, over: { kind: 'paragraphs' } },
      ]);
    });

    it.each([
      ['ours', [one]],
      ['theirs', [other]],
      ['both', [one, other]],
    ] as const)('takes the choice of %s, with no conflict', async (choice, kept) => {
      const texts = [
        ['one', 'two'],
        ['one', one, 'two'],
        ['one', other, 'two'],
      ];
      expect(await chosen(texts, () => choice)).toEqual([['one', ...kept, 'two'], []]);
    });

    it('is a conflict where the items are short and only look alike', async () => {
      const texts = [['one'], ['one', 'Buy milk.'], ['one', 'Buy bread.']];
      expect(await chosen(texts)).toEqual([['one', 'Buy milk.'], ['paragraphs']]);
    });

    it('goes in the place of ours where ours split it, for a choice of theirs', async () => {
      const texts = [
        ['one', 'two'],
        ['one', 'Bring the old', 'map to camp.', 'two'],
        ['one', other, 'two'],
      ];
      expect(await chosen(texts)).toEqual([texts[1], ['paragraphs']]);
      expect(await chosen(texts, () => 'theirs')).toEqual([texts[2], []]);
    });

    it('is a conflict of its own beside another new paragraph, which goes in', async () => {
      const texts = [
        ['one', 'two'],
        ['one', one, 'two'],
        ['one', other, 'Quite separate news.', 'two'],
      ];
      expect(await chosen(texts)).toEqual([
        ['one', one, 'Quite separate news.', 'two'],
        ['paragraphs'],
      ]);
      expect(await chosen(texts, () => 'theirs')).toEqual([texts[2], []]);
    });

    it('is a conflict where each side puts it in place of one of the base', async () => {
      const texts = [
        ['one', 'Gone soon.', 'two'],
        ['one', one, 'two'],
        ['one', other, 'two'],
      ];
      expect(await chosen(texts)).toEqual([texts[1], [expect.any(String)]]);
      expect(await chosen(texts, () => 'theirs')).toEqual([texts[2], []]);
    });

    it('is a conflict as a list item and as a table', async () => {
      const items = await merged(
        item('Start here.'),
        [item('Start here.'), item(one)].join(''),
        [item('Start here.'), item(other)].join(''),
      );
      expect(items.words).toEqual(['Start here.', one]);
      expect(items.conflicts.map(({ reason }) => reason)).toEqual(['paragraphs']);
      const tables = await merged(
        `one${PARA}end`,
        `one${PARA}${grid(row('name', one))}end`,
        `one${PARA}${grid(row('name', other))}end`,
      );
      expect(tables.words).toEqual(['one', 'name', one, 'end']);
      expect(tables.conflicts.map(({ reason }) => reason)).toEqual(['paragraphs']);
    });

    it('goes in the place of both where it replaces a paragraph that ours keeps beside its own', async () => {
      const texts = [
        ['one', 'Gone soon now.', 'two'],
        ['one', one, 'Gone soon now.', 'two'],
        ['one', other, 'Quite separate news.', 'More news again.', 'two'],
      ];
      expect(await chosen(texts)).toEqual([
        ['one', one, 'Quite separate news.', 'More news again.', 'two'],
        ['paragraphs'],
      ]);
      expect(await chosen(texts, () => 'theirs')).toEqual([texts[2], []]);
    });

    it.each([
      [undefined, [one, 'Alpha beta old gamma delta.'], ['paragraphs']],
      ['theirs', [other], []],
      ['both', [one, other], []],
    ] as const)(
      'where theirs writes it over a paragraph, for the choice %s',
      async (choice, kept, left) => {
        const texts = [
          ['one', 'Alpha beta old gamma delta.', 'two'],
          ['one', one, 'Alpha beta old gamma delta.', 'two'],
          ['one', other, 'two'],
        ];
        expect(await chosen(texts, () => choice)).toEqual([['one', ...kept, 'two'], left]);
        const same = [texts[0]!, texts[1]!, ['one', one, 'two']];
        expect(await chosen(same, () => choice)).toEqual([['one', one, 'two'], []]);
      },
    );

    it.each([
      [undefined, [one], ['paragraphs']],
      ['theirs', [other], []],
      ['both', [one, other], []],
    ] as const)('in a table of its own, for the choice %s', async (choice, kept, left) => {
      const [, ours, theirs] = ['', one, other].map(
        (text) => `one${PARA}${grid(row('name', text))}${PLAIN}end`,
      );
      const { words, conflicts } = await merged(`one${PARA}end`, ours!, theirs!, () => choice);
      expect(words).toEqual(['one', ...kept.flatMap((text) => ['name', text]), 'end']);
      expect(conflicts.map(({ reason }) => reason)).toEqual(left);
    });

    it.each([undefined, 'ours', 'theirs', 'both'] as const)(
      'goes in beside a join that both sides made, for the choice %s',
      async (choice) => {
        const joined = 'alpha beta gamma delta epsilon zeta';
        const texts = [
          ['alpha beta gamma', 'delta epsilon zeta', 'End.'],
          [`${joined} typed`, 'End.'],
          [joined, 'A new one.', 'End.'],
        ];
        expect(await chosen(texts, () => choice)).toEqual([
          [`${joined} typed`, 'A new one.', 'End.'],
          [],
        ]);
      },
    );

    it('goes for the choice of both with one that it takes away, where ours changed the one beside that', async () => {
      const [first, second, third] = ['alpha beta gamma', 'delta epsilon zeta', 'eta theta iota'];
      const texts = [
        ['Top.', first, second, third],
        ['Top.', `${first} typed`, second, third],
        ['Top.', third],
      ];
      expect(await chosen(texts)).toEqual([texts[1], ['removed']]);
      expect(await chosen(texts, () => 'both')).toEqual([
        ['Top.', `${first} typed`, third],
        ['removed'],
      ]);
    });

    it.each([undefined, 'ours'] as const)(
      'is a conflict with each part of a move of a paragraph that ours changed, for the choice %s',
      async (choice) => {
        const [first, second, third] = ['alpha beta gamma', 'delta epsilon zeta', 'eta theta iota'];
        const ours = ['Top.', first, `${second} typed`, third, 'End.'];
        const moved = await chosen(
          [['Top.', first, second, third, 'End.'], ours, ['Top.', first, third, 'End.', second]],
          choice && (() => choice),
        );
        expect(moved).toEqual([ours, choice ? [] : ['removed', 'removed']]);
      },
    );

    it('takes away the paragraph that a move of one that ours changed takes the place of', async () => {
      const [first, second, third] = ['alpha beta gamma', 'delta epsilon zeta', 'eta theta iota'];
      const [words, conflicts] = await chosen([
        ['Top.', first, second, third, 'End.'],
        ['Top.', first, second, `${third} typed`, 'End.'],
        ['Top.', third, second, 'End.'],
      ]);
      expect(words).toEqual(['Top.', second, `${third} typed`, 'End.']);
      expect(conflicts).toEqual(['removed', 'removed']);
    });

    it.each([undefined, 'ours'] as const)(
      'is a conflict with each part of a split and a move of a paragraph that ours changed, for the choice %s',
      async (choice) => {
        const [first, second] = ['alpha beta gamma delta', 'epsilon zeta eta'];
        const ours = ['Top.', 'alpha beta gamma typed delta', second, 'End.'];
        const elsewhere = await chosen(
          [
            ['Top.', first, second, 'End.'],
            ours,
            ['Top.', second, 'alpha beta', 'gamma delta', 'End.'],
          ],
          choice && (() => choice),
        );
        expect(elsewhere[0]).toEqual(ours);
      },
    );

    it.each([
      ['after', ['alpha beta', 'gamma delta', 'New one here.']],
      ['before', ['alpha beta', 'New one here.', 'gamma delta']],
    ])(
      'puts in a new paragraph %s a split part of one that ours changed, in the same edit',
      async (_, split) => {
        const [first, second] = ['alpha beta gamma delta', 'epsilon zeta eta'];
        const changed = 'alpha beta gamma typed delta';
        const made = await chosen([
          ['Top.', first, second, 'End.'],
          ['Top.', changed, second, 'End.'],
          ['Top.', ...split, second, 'End.'],
        ]);
        const parts = split.map((part) => part.replace('gamma delta', 'gamma typed delta'));
        expect(made).toEqual([['Top.', ...parts, second, 'End.'], []]);
      },
    );

    it.each([
      ['after', ['alpha beta', 'gamma delta', 'New one here.']],
      ['before', ['New one here.', 'alpha beta', 'gamma delta']],
    ])(
      'puts in a new paragraph %s the parts of one that ours changed, which theirs moves',
      async (_, moved) => {
        const [first, second] = ['alpha beta gamma delta', 'epsilon zeta eta'];
        const changed = 'alpha beta gamma typed delta';
        const made = await chosen([
          ['Top.', first, second, 'End.'],
          ['Top.', changed, second, 'End.'],
          ['Top.', second, ...moved, 'End.'],
        ]);
        expect(made).toEqual([
          ['Top.', changed, second, 'New one here.', 'End.'],
          ['removed', 'removed'],
        ]);
      },
    );

    it('holds a move of a paragraph that ours changed with what a choice of both takes away beside it', async () => {
      const [first, second, third] = ['alpha beta gamma', 'delta epsilon zeta', 'eta theta iota'];
      const [words] = await chosen(
        [
          ['Top.', first, second, third, 'End.'],
          ['Top.', `${first} typed`, second, third, 'End.'],
          ['Top.', third, 'End.', first],
        ],
        () => 'both',
      );
      expect(words).toEqual(['Top.', `${first} typed`, third, 'End.']);
    });

    it.each([undefined, 'ours', 'theirs', 'both'] as const)(
      'keeps once a paragraph that both add beside a move, for the choice %s',
      async (choice) => {
        const [moved, kept, gone, added] = ['pa pb pc', 'aa ab ac', 'xa xb xc', 'ya yb yc'];
        const theirs = ['Top.', kept, added, moved, 'End.'];
        const plain = await chosen(
          [['Top.', moved, kept, gone, 'End.'], ['Top.', moved, kept, added, gone, 'End.'], theirs],
          choice && (() => choice),
        );
        const typed = await chosen(
          [
            ['Top.', moved, kept, gone, 'End.'],
            ['Top.', `${moved} typed`, kept, added, gone, 'End.'],
            theirs,
          ],
          choice && (() => choice),
        );
        expect(plain[0]).toEqual(theirs);
        expect(typed[0]).toEqual(
          choice === 'theirs' ? theirs : ['Top.', `${moved} typed`, kept, added, 'End.'],
        );
      },
    );

    it('keeps the order of a move of a paragraph that ours left, beside one that ours added', async () => {
      const [moved, kept, gone, mine] = ['pa pb pc', 'aa ab ac', 'xa xb xc', 'oa ob oc'];
      const [words, conflicts] = await chosen([
        ['Top.', moved, kept, gone, 'ba bb bc', 'End.'],
        ['Top.', moved, kept, gone, mine, 'ba bb bc', 'End.'],
        ['Top.', kept, 'ya yb yc', moved, 'ba bb bc', 'End.'],
      ]);
      expect(words).toEqual(['Top.', kept, 'ya yb yc', moved, mine, 'ba bb bc', 'End.']);
      expect(conflicts).toEqual([]);
    });

    it.each([undefined, 'ours'] as const)(
      'is no move where a new paragraph holds the words of one taken away only inside its own, for the choice %s',
      async (choice) => {
        const taken = await chosen(
          [
            ['Top.', 'art', 'aa ab ac', 'End.'],
            ['Top.', 'art typed', 'aa ab ac', 'End.'],
            ['Top.', 'aa ab ac', 'start here now', 'End.'],
          ],
          choice && (() => choice),
        );
        const joined = await chosen(
          [
            ['Top.', 'art', 'aa ab ac', 'we go here', 'End.'],
            ['Top.', 'art typed', 'aa ab ac', 'we go here', 'End.'],
            ['Top.', 'aa ab ac', 'we start here', 'End.'],
          ],
          choice && (() => choice),
        );
        expect(taken[0]).toEqual(['Top.', 'art typed', 'aa ab ac', 'start here now', 'End.']);
        expect(joined[0]).toEqual(['Top.', 'art typed', 'aa ab ac', 'we start here', 'End.']);
      },
    );

    it.each([
      [
        'also in the part that stays',
        'aa bb cc dd aa bb',
        'aa bb cc dd aa typed bb',
        'aa bb',
        'aa typed bb',
      ],
      ['nowhere else', 'aa bb cc dd ee ff', 'aa bb cc dd ee typed ff', 'ee ff', 'ee typed ff'],
    ])(
      'keeps a change to a part that a split takes off, with its words %s',
      async (_, was, changed, part, kept) => {
        for (const choice of [undefined, 'ours'] as const) {
          const made = await chosen(
            [
              ['Top.', was, 'End.'],
              ['Top.', changed, 'End.'],
              ['Top.', 'aa bb cc dd', part, 'End.'],
            ],
            choice && (() => choice),
          );
          expect(made).toEqual([['Top.', 'aa bb cc dd', kept, 'End.'], []]);
        }
      },
    );

    it('goes for the choice of both from where ours moved it, beside one that ours changed', async () => {
      const [first, second, third] = ['alpha beta gamma', 'delta epsilon zeta', 'eta theta iota'];
      const texts = [
        ['Top.', first, second, third, 'End.'],
        ['Top.', second, `${third} typed`, 'End.', first],
        ['Top.', 'End.'],
      ];
      expect(await chosen(texts, () => 'both')).toEqual([
        ['Top.', `${third} typed`, 'End.'],
        ['removed'],
      ]);
    });

    it('goes in for the choice of both after what ours put in place of those around it', async () => {
      const texts = [
        ['Top.', 'alpha beta', 'delta epsilon', 'End.'],
        ['Top.', 'Other words of ours.', 'End.'],
        ['Top.', 'alpha beta', 'A new one.', 'delta epsilon', 'End.'],
      ];
      expect(await chosen(texts)).toEqual([texts[1], ['paragraphs']]);
      expect(await chosen(texts, () => 'both')).toEqual([
        ['Top.', 'Other words of ours.', 'A new one.', 'End.'],
        [],
      ]);
    });

    it('goes in for the choice of both on each side of a table that both sides changed', async () => {
      const base = grid(row('a', 'b'));
      const ours = grid(row('a typed', 'b'));
      const theirs = `Before.${PARA}${grid(row('a', 'b'), row('c', 'd'))}${PLAIN}After.${PARA}`;
      const { words, conflicts } = await merged(
        `${base}${PLAIN}End.`,
        `${ours}${PLAIN}End.`,
        `${theirs}End.`,
        () => 'both',
      );
      expect(words).toEqual(['Before.', 'a typed', 'b', 'After.', 'End.']);
      expect(conflicts.length).toBeGreaterThan(0);
    });

    it('goes in beside ours for the choice of both, next to one that both have', async () => {
      const texts = [
        ['one', 'two'],
        ['one', one, 'The very same line.', 'two'],
        ['one', other, 'The very same line.', 'two'],
      ];
      expect(await chosen(texts, () => 'both')).toEqual([
        ['one', one, other, 'The very same line.', 'two'],
        [],
      ]);
      expect(await chosen(texts)).toEqual([texts[1], ['paragraphs']]);
    });

    it('is a conflict where ours wrote it over a paragraph, and theirs beside it', async () => {
      const texts = [
        ['one', 'Alpha beta old gamma delta.', 'two'],
        ['one', one, 'two'],
        ['one', other, 'Alpha beta old gamma delta.', 'two'],
      ];
      expect(await chosen(texts)).toEqual([texts[1], ['paragraphs']]);
    });

    it('goes in once beside others that theirs adds after it', async () => {
      const texts = [
        ['one', 'two'],
        ['one', one, 'two'],
        ['one', one, 'Quite separate news.', 'More news again.', 'two'],
      ];
      expect(await chosen(texts)).toEqual([texts[2], []]);
    });

    it('goes in once where both sides replace a paragraph with the very same one', async () => {
      const texts = [
        ['one', 'Gone soon.', 'two'],
        ['one', one, 'two'],
        ['one', one, 'two'],
      ];
      expect(await chosen(texts)).toEqual([texts[1], []]);
    });

    it('goes in once where theirs also writes on in the paragraph before it', async () => {
      const texts = [
        ['The way to the river.'],
        ['The way to the river.', 'Buy milk.'],
        ['The way to the river. And then it goes on past the mill to the sea.', 'Buy milk.'],
      ];
      expect(await chosen(texts)).toEqual([texts[2], []]);
    });
  });

  describe('where a merge can not tell the place of a change', () => {
    it.each([
      [
        'one of two like words',
        'he said that that ran',
        'he said that ran',
        'he said which that ran',
      ],
      ['a word moved over a word of ours', 'beta old gamma', 'old beta.', 'beta gamma old'],
    ])('says conflict for %s', async (_what, base, ours, theirs) => {
      const [words, reasons] = await chosen([[base], [ours], [theirs]]);
      expect(words).toEqual([ours]);
      expect(new Set(reasons)).toEqual(new Set(['words']));
    });

    it('takes a change beside two like words where ours took one of them away', async () => {
      const texts = [
        ['he said that that ran'],
        ['old he said that ran'],
        ['he said that that map'],
      ];
      expect(await chosen(texts)).toEqual([['old he said that map'], []]);
    });

    it('says conflict for a word moved over a Return of ours', async () => {
      const ours = `beta${PARA}old old`;
      const { words, conflicts } = await merged('beta old old', ours, 'old delta. old');
      expect(words).toEqual(['beta', 'old delta. old']);
      expect(conflicts.length).toBeGreaterThan(0);
    });

    it('says conflict for a word moved over a Return of ours in a table cell', async () => {
      const [base, ours, theirs] = ['beta old old', `beta${PARA}old old`, 'old delta. old'].map(
        (text) => `${grid(row(text, 'b'))}${PLAIN}End.`,
      );
      const { words, conflicts } = await merged(base!, ours!, theirs!);
      expect(words).toEqual(['beta', 'old delta. old', 'b', 'End.']);
      expect(conflicts.length).toBeGreaterThan(0);
    });

    it('says conflict for a new paragraph inside those that ours replaced', async () => {
      const texts = [
        ['Alpha beta gamma.', 'Delta epsilon zeta.', 'End.'],
        ['Completely other words stand here now.', 'End.'],
        ['Alpha beta gamma.', 'New between them.', 'Delta epsilon zeta.', 'End.'],
      ];
      expect(await chosen(texts)).toEqual([texts[1], ['paragraphs']]);
    });
  });

  it('takes a whole table away where both sides write something else beside it', async () => {
    const old = `${grid(row('a', 'b'), row('c', 'd'))}end.`;
    const { refused, words } = await merged(
      old,
      `Quite new words of ours.${PARA}${old}`,
      'Some other text of theirs now.',
    );
    expect(refused).toBeUndefined();
    expect(words).toContain('Some other text of theirs now.');
    expect(words).not.toContain('a');
  });

  it('puts a table of theirs beside one of ours, never inside it', async () => {
    const old = 'stone water boat. paper green morning window morning window green.';
    const [mine, other] = [
      grid(row('window', 'stone morning water bridge boat.'), row('morning', 'boat red boat.')),
      grid(row('boat', 'garden bridge green.'), row('paper', 'river garden.')),
    ];
    const { refused, words } = await merged(old, `${mine}end.`, `${other}${PLAIN}${old}`);
    expect(refused).toBeUndefined();
    expect(words).toEqual(expect.arrayContaining(['garden bridge green.', 'boat red boat.']));
  });

  it('drops every word of ours for a choice of theirs, where theirs took the paragraph away', async () => {
    const texts = [
      ['old gamma. Bring the old', 'Bring the old map to camp.', 'End.'],
      ['old gamma. Bring the old', 'Alpha beta old gamma.', 'End.'],
      ['old gamma. Bring the old', 'End.'],
    ];
    expect(await chosen(texts)).toEqual([texts[1], ['removed']]);
    expect(await chosen(texts, () => 'theirs')).toEqual([texts[2], []]);
  });

  it('lines blank paragraphs up between others that came and went', async () => {
    const texts = [
      ['old old gamma', '', 'End.'],
      ['', 'old old', '', 'End.'],
      ['', 'End.'],
    ];
    expect(await chosen(texts)).toEqual([texts[1], ['removed']]);
  });

  it('keeps the order of the paragraphs that theirs adds around one that ours took away', async () => {
    const texts = [
      ['Alpha beta gamma.', 'Last words here.'],
      ['Last words here.', 'Pay rent.'],
      ['First new text.', 'Alpha beta gamma.', 'Second new line.', 'Last words here.'],
    ];
    expect(await chosen(texts)).toEqual([
      ['First new text.', 'Second new line.', 'Last words here.', 'Pay rent.'],
      [],
    ]);
  });

  describe('with notes, pictures, lists, tables and looks in the text', () => {
    const rich = [
      `alpha${footnote('a note')} beta`,
      `one ${picture('ffd1')} two \\b bold\\b0  end`,
      `${LIST}${listItem(1, 0, BULLET, 'an item')}`,
      `${PLAIN}${grid(row('a', 'b'))}closing words`,
    ];
    const changed = [
      `alpha${footnote('a longer note')} gamma beta`,
      `${LIST}${listItem(1, 0, BULLET, 'a new item')}`,
      `${PLAIN}one ${picture('ffd2')} two \\b bolder\\b0  end`,
      `${PLAIN}${grid(row('a', 'changed'))}closing`,
      'words',
    ];
    const [base, side] = [rich.join(PARA), changed.join(PARA)];

    it.each([
      ['ours alone', side, base],
      ['theirs alone', base, side],
      ['both sides the same', side, side],
    ])('gives that side exactly: %s', async (_who, ours, theirs) => {
      const { faces, conflicts } = await merged(base, ours, theirs);
      expect(conflicts).toEqual([]);
      expect(faces).toEqual((await merged(side, side, side)).faces);
    });
  });
});

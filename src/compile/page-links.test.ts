import { describe, expect, it } from 'vite-plus/test';
import type { ItemSpec } from '../../test/binder-items.ts';
import { bareSections } from '../../test/changed-back.ts';
import { layouts, LINKS, linkTo, mmd, multiMarkdown, titled } from '../../test/compile-project.ts';
import { fixtureProject } from '../../test/fixture.ts';
import { annotation, footnote, link as field, PARA } from '../../test/rtf-builder.ts';
import { readParagraphs } from '../edit/edit-pieces.ts';
import { readModel } from '../project/model.ts';
import { linkAddress } from '../rtf/link-target.ts';
import { markupText } from '../rtf/markup.ts';
import { textLinks } from '../rtf/text-links.ts';
import type { ChangeSet } from './change-set.ts';
import { compileFiles, markedFiles } from './compile-files.ts';
import { committedOf } from './recompile.ts';
import type { Scrformat } from './scrformat.ts';
import { pageMap } from './uncompile-links.ts';
import { uncompile } from './uncompile.ts';
import type { UncompileInput } from './uncompile-input.ts';

/** Titled sections with nothing of the layout's around them. */
function bare(format: Scrformat) {
  titled(false)(format);
  bareSections(format);
}

/** Bare sections, whose links go to GitHub's anchors. */
function anchored(format: Scrformat) {
  bare(format);
  mmd(format).usePandocSyntax = true;
}

/**
 * Anchored sections with the layout's text around them. So no heading opens a file, and the path of
 * a file of two items fits both.
 */
function wrapped(format: Scrformat) {
  titled(false)(format);
  mmd(format).metadata = [];
  mmd(format).usePandocSyntax = true;
}

/** An item in the file `file`. */
const page = (id: string, title: string, file: string, text = `${title} text`): ItemSpec => ({
  id,
  title,
  text,
  custom: { targetfile: file },
});

const ALPHA = page('A', 'Alpha', 'a.md', 'One word');
const BETA = page('B', 'Beta', 'b.md');

/** What the uncompile says of a link that fits two items of one file. */
const EITHER = {
  items: ['B', 'C'],
  titles: ['Beta', 'Gamma'],
  writes: ['b.md#beta', 'b.md#gamma'],
  cause: 'several-items' as const,
};

/** What a test gives beside its items. */
interface Edit extends Partial<UncompileInput> {
  /** The project that the files are compiled from, with the edit made in it. The items by default. */
  edited?: ItemSpec[];
  format?: (format: Scrformat) => void;
  compile?: typeof LINKS;
  /** Changes the compiled files, by their paths, as a person does. */
  change?: (files: Map<string, string>) => void;
}

/** The change set of an edit of a compile to many files in `docs`. */
async function edit(
  items: ItemSpec[],
  { edited = items, format = anchored, compile = LINKS, change = () => undefined, ...input }: Edit,
): Promise<ChangeSet> {
  const read = async (specs: ItemSpec[]) =>
    await readModel(await fixtureProject({ format, compile, items: specs }));
  const { files } = await compileFiles(await read(edited), 'targetfile');
  const held = new Map(files.map(({ name, text }) => [`docs/${name}`, text]));
  change(held);
  return await uncompile({
    committed: await read(items),
    project: await read(items),
    output: 'docs',
    read: async (file) => held.get(file),
    ...input,
  });
}

/** Puts `now` in the place of `was` in a file. */
const put = (file: string, was: string, now: string) => (files: Map<string, string>) => {
  const text = files.get(file)!;
  if (!text.includes(was)) {
    throw new Error(`No "${was}" in ${JSON.stringify(text)}`);
  }
  files.set(
    file,
    text.replace(was, () => now),
  );
};

/** The links that the change set gives an item's text, each as its words and its address. */
async function linksOf(set: ChangeSet, id = 'A'): Promise<string[]> {
  const { project } = await readModel(await fixtureProject({ format: anchored, items: [] }));
  const document =
    set.items.find(({ item }) => item === id)?.text?.document ??
    set.documents.find(({ item }) => item.title === id)?.text;
  return document === undefined
    ? []
    : readParagraphs(project, document).flatMap(({ text }) =>
        text.flatMap((piece) =>
          piece.link === undefined ? [] : [`${piece.text} > ${linkAddress(piece.link)}`],
        ),
      );
}

/** The links of an item's text, as `linksOf` gives them, with the pieces of each link as one. */
async function joinedLinks(set: ChangeSet): Promise<string[]> {
  const joined: string[] = [];
  let last: string | undefined;
  for (const link of await linksOf(set)) {
    const [words, address] = link.split(' > ');
    if (address === last) {
      joined.push(`${joined.pop()!.split(' > ')[0]!}${words} > ${address}`);
    } else {
      joined.push(link);
    }
    last = address;
  }
  return joined;
}

/** Why each change can't map back. */
const reasons = (set: ChangeSet) =>
  set.files.flatMap(({ changes }) => changes.flatMap(({ noMapBack = [] }) => noMapBack));

/** Writes a link to `address` in Alpha's text. */
const links = (address: string, more: Edit = {}): Edit => ({
  change: put('docs/a.md', 'One word', `One [here](${address}) word`),
  ...more,
});

describe('a link to another page', () => {
  it('comes back as the link that a person makes in the project', async () => {
    const linked = { ...ALPHA, text: `One ${linkTo('B', 'here')} word` };
    const set = await edit([ALPHA, BETA], { edited: [linked, BETA] });
    expect(reasons(set)).toEqual([]);
    expect(await linksOf(set)).toEqual(['here > scrivlnk://B']);
  });

  it.each([
    ['the path alone', 'b.md'],
    ['a relative path', './b.md'],
    ['a relative path through a folder', 'x/../b.md'],
    ['an anchor', 'b.md#beta'],
    ['an escape in the path', '%62.md#beta'],
  ])('goes to its item by %s', async (_name, address) => {
    const set = await edit([ALPHA, BETA], links(address));
    expect(reasons(set)).toEqual([]);
    expect(await linksOf(set)).toEqual(['here > scrivlnk://B']);
  });

  it.each([['<my page.md>'], ['my%20page.md'], ['<my page.md#beta>']])(
    'goes to its item by a path with a space, as %s',
    async (address) => {
      const spaced = page('B', 'Beta', 'my page.md');
      const set = await edit([ALPHA, spaced], links(address));
      expect(reasons(set)).toEqual([]);
      expect(await linksOf(set)).toEqual(['here > scrivlnk://B']);
    },
  );

  it('goes to its item from a file in a folder', async () => {
    const inside = page('A', 'Alpha', 'guide/a.md', 'One word');
    const set = await edit([inside, BETA], {
      change: put('docs/guide/a.md', 'One word', 'One [here](../b.md) word'),
    });
    expect(await linksOf(set)).toEqual(['here > scrivlnk://B']);
  });

  it('goes to a heading of its own file by the anchor alone', async () => {
    const below = page('C', 'Gamma', 'a.md');
    const set = await edit([ALPHA, below], links('#gamma'));
    expect(reasons(set)).toEqual([]);
    expect(await linksOf(set)).toEqual(['here > scrivlnk://C']);
  });

  it.each([
    ['another site', 'https://example.com/b.md'],
    ['a site by its host', '//example.com/b.md'],
    ['a file that the project does not compile', 'other.md'],
    ['a file above the output folder', '../b.md'],
    ['a path from the root', '/b.md'],
    ['a heading typed in a text', 'b.md#typed'],
    ['an escape that is no text', '%ff.md'],
    ['a mail address', 'mailto:a@example.com'],
  ])('stays a plain link to %s', async (_name, address) => {
    const set = await edit([ALPHA, BETA], links(address));
    expect(reasons(set)).toEqual([]);
    expect(await linksOf(set)).toEqual([`here > ${address}`]);
  });

  it('stays a plain link by an anchor where the format writes none', async () => {
    const set = await edit([ALPHA, BETA], links('b.md#beta', { format: multiMarkdown(bare) }));
    expect(reasons(set)).toEqual([]);
    expect(await linksOf(set)).toEqual(['here > b.md#beta']);
  });

  it('comes back in a new document, and in a list item that came', async () => {
    const set = await edit([ALPHA, BETA], {
      change: put('docs/a.md', 'One word', 'One word\n\n# New\n\n* [here](b.md)'),
    });
    expect(reasons(set)).toEqual([]);
    expect(await linksOf(set, 'New')).toEqual(['here > scrivlnk://B']);
  });
});

describe('a link that fits more than one item', () => {
  const second = page('C', 'Gamma', 'b.md');
  const unsure = { file: 'docs/a.md', link: 'b.md', text: 'here', ...EITHER };

  it('stays out, and names each item', async () => {
    const set = await edit([ALPHA, BETA, second], links('b.md', { format: wrapped }));
    expect(set.unsureLinks).toEqual([unsure]);
    expect(reasons(set)).toEqual([{ reason: 'unsure-link', ...unsure }]);
    expect(set.items).toEqual([]);
  });

  it.each([
    ['a heading opens it', BETA],
    ['no item has a heading', page('B', '', 'b.md', 'Beta text')],
  ])('asks of the path of a file with an item of no heading, where %s', async (_, first) => {
    const bareSecond = page('C', '', 'b.md', 'Plain text');
    const set = await edit([ALPHA, first, bareSecond], links('b.md'));
    expect(set.unsureLinks).toMatchObject([
      { items: ['B', 'C'], writes: ['b.md', 'b.md'], cause: 'several-items' },
    ]);
    expect(set.items).toEqual([]);
  });

  it('goes to the item that opens the file, where each other item has a heading', async () => {
    const set = await edit([ALPHA, BETA, second], links('b.md'));
    expect(set.unsureLinks).toEqual([]);
    expect(await linksOf(set)).toEqual(['here > scrivlnk://B']);
  });

  it('goes to the item that the person picks', async () => {
    const linkAnswers = [{ ...unsure, item: 'C' }];
    const set = await edit([ALPHA, BETA, second], links('b.md', { format: wrapped, linkAnswers }));
    expect(reasons(set)).toEqual([]);
    expect(await linksOf(set)).toEqual(['here > scrivlnk://C']);
  });

  it('stays as written where the person picks no item', async () => {
    const set = await edit(
      [ALPHA, BETA, second],
      links('b.md', { format: wrapped, linkAnswers: [unsure] }),
    );
    expect(reasons(set)).toEqual([]);
    expect(await linksOf(set)).toEqual(['here > b.md']);
  });

  it.each([['B.md'], ['b.md#Beta']])('asks of %s, in another case', async (link) => {
    const set = await edit([ALPHA, BETA], links(link));
    const beta = { items: ['B'], titles: ['Beta'], writes: ['b.md'], cause: 'letter-case' };
    expect(set.unsureLinks).toEqual([{ file: 'docs/a.md', link, text: 'here', ...beta }]);
  });

  it('asks once of two links that read the same', async () => {
    const twice = put('docs/a.md', 'One word', '[here](b.md) and [here](b.md)');
    const set = await edit([ALPHA, BETA, second], { format: wrapped, change: twice });
    expect(set.unsureLinks).toEqual([unsure]);
  });
});

/** The settings of a compile that writes links, and bold text between `**`. */
const boldMarked: Edit['compile'] = (settings) => {
  LINKS(settings);
  settings.projectSettings.options.convertRichTextToMmd = { convert: true };
};

describe('a link that the project holds', () => {
  const format = multiMarkdown(bare);
  const second = page('C', 'Gamma', 'b.md');
  const linked = page(
    'A',
    'Alpha',
    'a.md',
    `See ${linkTo('C', 'this')} and ${linkTo('B', 'that')} now`,
  );

  it('stays, where the words beside it change', async () => {
    const set = await edit([linked, BETA, second], {
      format,
      change: put('docs/a.md', 'now', 'then'),
    });
    expect(set.unsureLinks).toEqual([]);
    expect(await linksOf(set)).toEqual(['this > scrivlnk://C', 'that > scrivlnk://B']);
  });

  it('is one link with another to the same item right beside it', async () => {
    const one = page('A', 'Alpha', 'a.md', `See ${linkTo('B', 'this')}${linkTo('B', ' one')} now`);
    const set = await edit([one, BETA], { format, change: put('docs/a.md', 'now', 'then') });
    expect(reasons(set)).toEqual([]);
    expect(await joinedLinks(set)).toEqual(['this one > scrivlnk://B']);
  });

  it('stays, with the bold of some of its words, where the words beside it change', async () => {
    const one = page('A', 'Alpha', 'a.md', `See ${linkTo('B', 'this {\\b one}')} now`);
    const change = put('docs/a.md', '[this **one**](b.md) now', '[this **one**](b.md) then');
    const set = await edit([one, BETA], { compile: boldMarked, change });
    expect(reasons(set)).toEqual([]);
    expect(await joinedLinks(set)).toEqual(['this one > scrivlnk://B']);
  });

  it('is asked of, where its own words change and its address fits two items', async () => {
    const one = page('A', 'Alpha', 'a.md', `See ${linkTo('C', 'this one')} now`);
    const change = put('docs/a.md', 'this one', 'that one');
    const set = await edit([one, BETA, second], { format, change });
    const writes = ['b.md', 'b.md'];
    const asked = { file: 'docs/a.md', link: 'b.md', text: 'that one', ...EITHER, writes };
    expect(set.unsureLinks).toEqual([asked]);
    expect(set.items).toEqual([]);
    const linkAnswers = [{ ...asked, item: 'C' }];
    const answered = await edit([one, BETA, second], { format, change, linkAnswers });
    expect(reasons(answered)).toEqual([]);
    expect(await joinedLinks(answered)).toEqual(['that one > scrivlnk://C']);
  });

  it('stays whole, where its own words change and its address fits one item', async () => {
    const one = page('A', 'Alpha', 'a.md', `See ${linkTo('B', 'this one')} now`);
    const change = put('docs/a.md', 'this one', 'that one');
    const set = await edit([one, BETA], { format, change });
    expect(reasons(set)).toEqual([]);
    expect(await joinedLinks(set)).toEqual(['that one > scrivlnk://B']);
  });

  it('is asked of, where one of two that read the same went', async () => {
    const text = `One ${linkTo('C', 'this')} and two ${linkTo('B', 'this')} now`;
    const one = page('A', 'Alpha', 'a.md', text);
    const change = put('docs/a.md', '[this](b.md) and two ', '');
    const set = await edit([one, BETA, second], { format, change });
    expect(set.unsureLinks.map(({ items }) => items)).toEqual([['B', 'C']]);
    expect(set.items).toEqual([]);
  });

  it('is asked of, where a copy of it came to another item', async () => {
    const one = page('A', 'Alpha', 'a.md', `See ${linkTo('C', 'this')} now`);
    const set = await edit([one, page('D', 'Delta', 'a.md'), BETA, second], {
      format,
      change: (files) => {
        put('docs/a.md', ' now', ' then')(files);
        put('docs/a.md', 'Delta text', 'Delta text and [this](b.md)')(files);
      },
    });
    expect(set.unsureLinks.map(({ text }) => text)).toEqual(['this']);
    expect(set.items.map(({ item }) => item)).toEqual(['A']);
    expect(await linksOf(set)).toEqual(['this > scrivlnk://C']);
  });

  it('keeps to its own words beside a link that is typed', async () => {
    const out: ItemSpec = { id: 'X', title: 'Out', include: false };
    const text = `${linkTo('X', 'gone')} and [typed](b.md) now`;
    const items = [page('A', 'Alpha', 'a.md', text), BETA, out];
    const set = await edit(items, { format, change: put('docs/a.md', 'now', 'then') });
    expect(reasons(set)).toEqual([]);
    expect(await linksOf(set)).toContain('typed > b.md');
  });

  it('stays, where its path is written another way', async () => {
    const one = page('A', 'Alpha', 'a.md', `See ${linkTo('C', 'this')} now`);
    const change = put('docs/a.md', '(b.md) now', '(./b.md) then');
    const set = await edit([one, BETA, second], { format, change });
    expect(reasons(set)).toEqual([]);
    expect(await linksOf(set)).toEqual(['this > scrivlnk://C']);
  });

  it('asks where the words of two such links change, which go to two items of one file', async () => {
    const change = put('docs/a.md', '[this](b.md) and [that](b.md)', '[one](b.md) and [two](b.md)');
    const set = await edit([linked, BETA, second], { format, change });
    expect(set.unsureLinks.map(({ text }) => text)).toEqual(['one']);
  });

  it.each([
    ['one', `${linkTo('X', 'gone')} and ${linkTo('C', 'this')} now`, ['this > scrivlnk://C']],
    [
      'two, by the words that did not change',
      `${linkTo('X', 'gone')} and ${linkTo('C', 'this')} or ${linkTo('B', 'that')} now`,
      ['this > scrivlnk://C', 'that > scrivlnk://B'],
    ],
  ])(
    'stays beside a link to an item that the compile leaves out: %s',
    async (_name, text, found) => {
      const out: ItemSpec = { id: 'X', title: 'Out', include: false };
      const items = [page('A', 'Alpha', 'a.md', text), BETA, second, out];
      const set = await edit(items, { format, change: put('docs/a.md', 'now', 'then') });
      expect(set.unsureLinks).toEqual([]);
      expect((await linksOf(set)).filter((link) => !link.startsWith('gone'))).toEqual(found);
    },
  );

  it('moves with its paragraph to another item', async () => {
    const from = page('A', 'Alpha', 'a.md', `Stays${PARA}${PARA}See ${linkTo('C', 'this')} now`);
    const last = page('D', 'Delta', 'a.md');
    const set = await edit([from, last, BETA, second], {
      format,
      change: (files) => {
        put('docs/a.md', '\n\nSee [this](b.md) now', '')(files);
        put('docs/a.md', 'Delta text', 'Delta text\n\nSee [this](b.md) now')(files);
      },
    });
    expect(reasons(set)).toEqual([]);
    expect(await linksOf(set, 'D')).toEqual(['this > scrivlnk://C']);
  });

  it('stays a plain link that a person made in the project', async () => {
    const plain = '{\\field{\\*\\fldinst{HYPERLINK "b.md"}}{\\fldrslt this}}';
    const one = page('A', 'Alpha', 'a.md', `See ${plain} now`);
    const set = await edit([one, BETA], { change: put('docs/a.md', 'now', 'then') });
    expect(await linksOf(set)).toEqual(['this > b.md']);
  });
});

/** Moves a file, as git shows it. */
const move = (from: string, to: string) => (files: Map<string, string>) => {
  files.set(to, files.get(from)!);
  files.delete(from);
};

describe('a link whose address a person corrects', () => {
  const linked = page('A', 'Alpha', 'a.md', `See ${linkTo('B', 'here')} now`);
  const renamed = put('docs/b.md', '# Beta', '# Bravo');
  const moved = [{ from: 'docs/b.md', to: 'docs/guide/b.md' }];

  it.each<[string, string, (files: Map<string, string>) => void, Partial<Edit>]>([
    ['the heading that it names has a new name', 'b.md#bravo', renamed, {}],
    ['its file moved', 'guide/b.md#beta', move('docs/b.md', 'docs/guide/b.md'), { moved }],
    ['it is written another way', './b.md#beta', () => undefined, {}],
  ])('comes back, with the other edits of its item, where %s', async (_, address, other, more) => {
    for (const word of ['now', 'then']) {
      const set = await edit([linked, BETA], {
        ...more,
        change: (files) => {
          put('docs/a.md', '(b.md) now', `(${address}) ${word}`)(files);
          other(files);
        },
      });
      expect(reasons(set)).toEqual([]);
      expect(set.unsureLinks).toEqual([]);
      expect((await linksOf(set)).filter((link) => link !== 'here > scrivlnk://B')).toEqual([]);
    }
  });
});

describe('a link to a new document of the same edit', () => {
  it('goes there from a link whose words and address both changed', async () => {
    const one = page('A', 'Alpha', 'a.md', `One ${field('old.md', 'word now')}`);
    const typed = '[worded then](#new)\n\n# New\n\nNew text.';
    const change = put('docs/a.md', '[word now](old.md)', typed);
    const set = await edit([one, BETA], { change });
    expect(reasons(set)).toEqual([]);
    const made = set.documents[0]!.item.id;
    expect(await joinedLinks(set)).toEqual([`worded then > scrivlnk://${made}`]);
  });
});

describe('a link beside a file that moved in the same edit', () => {
  it.each([['guide/b.md'], ['b.md']])(
    'goes to the item of the file that moved, by %s',
    async (link) => {
      const set = await edit([ALPHA, BETA], {
        moved: [{ from: 'docs/b.md', to: 'docs/guide/b.md' }],
        change: (files) => {
          links(link).change!(files);
          move('docs/b.md', 'docs/guide/b.md')(files);
        },
      });
      expect(reasons(set)).toEqual([]);
      expect(await linksOf(set)).toEqual(['here > scrivlnk://B']);
    },
  );

  it.each([['../b.md'], ['b.md']])('goes from the file that moved, by %s', async (link) => {
    const set = await edit([ALPHA, BETA], {
      moved: [{ from: 'docs/a.md', to: 'docs/guide/a.md' }],
      change: (files) => {
        links(link).change!(files);
        move('docs/a.md', 'docs/guide/a.md')(files);
      },
    });
    expect(reasons(set)).toEqual([]);
    expect(await linksOf(set)).toEqual(['here > scrivlnk://B']);
  });

  it.each([
    ['a path', 'b.md', 'Gamma'],
    ['an anchor', 'b.md#beta', 'Beta'],
  ])('asks of %s that fits two, where two files changed places', async (_, link, title) => {
    const other = page('C', title, 'c.md');
    const set = await edit([ALPHA, BETA, other], {
      moved: [
        { from: 'docs/b.md', to: 'docs/c.md' },
        { from: 'docs/c.md', to: 'docs/b.md' },
      ],
      change: (files) => {
        links(link).change!(files);
        const [b, c] = [files.get('docs/b.md')!, files.get('docs/c.md')!];
        files.set('docs/b.md', c).set('docs/c.md', b);
      },
    });
    expect(set.unsureLinks.map(({ items }) => items)).toEqual([['C', 'B']]);
  });

  it('asks where a new file stands at the old path', async () => {
    const set = await edit([ALPHA, BETA], {
      moved: [{ from: 'docs/b.md', to: 'docs/c.md' }],
      change: (files) => {
        links('b.md').change!(files);
        move('docs/b.md', 'docs/c.md')(files);
        files.set('docs/b.md', '# Other\n\nWords.\n');
      },
    });
    expect(set.unsureLinks).toMatchObject([{ items: ['B'], cause: 'new-file' }]);
  });

  it.each([
    ['b.md#nothing', ['here > b.md#nothing']],
    ['b.md', ['here > scrivlnk://B']],
  ])('goes to %s in a file that went as the last commit has it', async (address, found) => {
    const set = await edit([ALPHA, BETA], {
      change: (files) => {
        links(address).change!(files);
        files.delete('docs/b.md');
      },
    });
    expect(await linksOf(set)).toEqual(found);
  });

  it('stays a plain link to an item that the project no longer holds', async () => {
    const project = await readModel(
      await fixtureProject({ format: anchored, compile: LINKS, items: [ALPHA] }),
    );
    const set = await edit([ALPHA, BETA], links('b.md', { project }));
    expect(await linksOf(set)).toEqual(['here > b.md']);
  });

  it('goes to the item that opens a file, by the file alone, where the file gains an item', async () => {
    const set = await edit([ALPHA, BETA], {
      change: (files) => {
        links('b.md').change!(files);
        put('docs/b.md', 'Beta text', 'Beta text\n\n# New\n\nNew text.')(files);
      },
    });
    expect(set.unsureLinks).toEqual([]);
    expect(set.documents.map(({ item }) => item.title)).toEqual(['New']);
    expect(await linksOf(set)).toEqual(['here > scrivlnk://B']);
  });

  it('goes to an item whose heading changed in the same edit, by its new anchor', async () => {
    const set = await edit([ALPHA, BETA], {
      change: (files) => {
        links('b.md#new-name').change!(files);
        put('docs/b.md', '# Beta', '# New name')(files);
      },
    });
    expect(reasons(set)).toEqual([]);
    expect(await linksOf(set)).toEqual(['here > scrivlnk://B']);
  });
});

/** The links of the footnotes in the change set's texts, each as its words and its address. */
const noteLinksOf = ({ items, documents }: ChangeSet) =>
  [
    ...items.flatMap(({ text }) => (text === undefined ? [] : [text.document])),
    ...documents.map(({ text }) => text),
  ].flatMap(({ paragraphs }) =>
    paragraphs.flatMap(({ content }) =>
      content.flatMap((node) =>
        node.kind === 'footnote'
          ? textLinks(node.content).map(
              ({ start, end, link }) =>
                `${markupText(node.content).slice(start, end)} > ${linkAddress(link)}`,
            )
          : [],
      ),
    ),
  );

/** The settings of a compile that writes links and footnotes. */
const compile: Edit['compile'] = (settings) => {
  LINKS(settings);
  settings.projectSettings.options.removeFootnotes = false;
};

describe('a link in a footnote', () => {
  const noted = page(
    'A',
    'Alpha',
    'a.md',
    `One${footnote('see this now')} two${footnote(`go ${linkTo('B', 'here')} too`)}.`,
  );
  const more = (text: string) => (files: Map<string, string>) => {
    put('docs/a.md', 'two[^cf2].', text)(files);
    files.set('docs/a.md', `${files.get('docs/a.md')!.trimEnd()}\n\n[^n]: get [it](b.md) all\n`);
  };

  it.each<[string, (files: Map<string, string>) => void, string[]]>([
    [
      'is typed in one that is there',
      put('docs/a.md', 'this now', '[this](b.md) now'),
      ['this > scrivlnk://B', 'here > scrivlnk://B'],
    ],
    [
      'takes other words',
      put('docs/a.md', '[here]', '[over there]'),
      ['over there > scrivlnk://B'],
    ],
    [
      'takes another address',
      put('docs/a.md', '(b.md)', '(https://example.com)'),
      ['here > https://example.com'],
    ],
    ['goes, with its words left', put('docs/a.md', '[here](b.md)', 'here'), []],
    [
      'stays beside an address that came',
      put('docs/a.md', 'this now', '<https://a.example> now'),
      ['here > scrivlnk://B'],
    ],
    ['stays beside a change', put('docs/a.md', 'too', 'also'), ['here > scrivlnk://B']],
    [
      'comes in a new one',
      more('two[^cf2]. More[^n].'),
      ['here > scrivlnk://B', 'it > scrivlnk://B'],
    ],
    [
      'comes in a new one beside a new link',
      more('two[^cf2]. A [word](b.md)[^n].'),
      ['here > scrivlnk://B', 'it > scrivlnk://B'],
    ],
    [
      'comes in one of a new document',
      more('two[^cf2].\n\n# New\n\nMore[^n].'),
      ['it > scrivlnk://B'],
    ],
  ])('comes back, where it %s', async (_name, change, found) => {
    const set = await edit([noted, BETA], { compile, change });
    expect(reasons(set)).toEqual([]);
    expect(noteLinksOf(set)).toEqual(found);
  });

  it('is asked of, where its address fits two items', async () => {
    const change = put('docs/a.md', 'this now', '[this](b.md) now');
    const items = [noted, BETA, page('C', 'Gamma', 'b.md')];
    const set = await edit(items, { compile, change, format: wrapped });
    const asked = { file: 'docs/a.md', link: 'b.md', text: 'this', ...EITHER };
    expect(set.unsureLinks).toEqual([asked]);
    expect(set.items).toEqual([]);
    const linkAnswers = [{ ...asked, item: 'C' }];
    const answered = await edit(items, { compile, change, format: wrapped, linkAnswers });
    expect(noteLinksOf(answered)).toEqual(['this > scrivlnk://C', 'here > scrivlnk://B']);
  });

  it('keeps one to an item that the compile leaves out', async () => {
    const text = `One${footnote(`go ${linkTo('X', 'away')} and this now`)}.`;
    const out: ItemSpec = { id: 'X', title: 'Out', include: false };
    const change = put('docs/a.md', 'this now', '[this](b.md) now');
    const items = [page('A', 'Alpha', 'a.md', text), BETA, out];
    const set = await edit(items, { compile, change });
    expect(reasons(set)).toEqual([]);
    expect(noteLinksOf(set)).toEqual(['away > scrivlnk://X', 'this > scrivlnk://B']);
  });

  it('is typed beside a line break and an annotation, which stay', async () => {
    const text = `One${footnote(`see{\\line }this ${annotation('hm')}now`)}.`;
    const change = put('docs/a.md', 'see', '[see](b.md)');
    const set = await edit([page('A', 'Alpha', 'a.md', text), BETA], { compile, change });
    expect(reasons(set)).toEqual([]);
    expect(noteLinksOf(set)).toEqual(['see > scrivlnk://B']);
    const [paragraph] = set.items[0]!.text!.document.paragraphs;
    const note = paragraph!.content.find(({ kind }) => kind === 'footnote');
    const kinds = note?.kind === 'footnote' ? note.content.map(({ kind }) => kind) : [];
    expect(kinds).toEqual(expect.arrayContaining(['link', 'break', 'annotation']));
  });

  it('stays typed words in a linked footnote, of which the compile writes only the words', async () => {
    const text = `One ${field('scrivcmt://C1', 'two')}.`;
    const comment = { id: 'C1', text: 'see this now', footnote: true };
    const change = put('docs/a.md', 'this now', '[this](b.md) now');
    const items = [{ ...page('A', 'Alpha', 'a.md', text), comment }, BETA];
    const set = await edit(items, { compile, change });
    expect(reasons(set)).toEqual([]);
    const [held] = set.items[0]!.text!.document.comments;
    expect(held!.text.paragraphs.map(({ content }) => markupText(content))).toEqual([
      'see [this](b.md) now',
    ]);
  });
});

describe('the pages of a compile', () => {
  it('compare each changed file once, for all the links that go to it', async () => {
    const items = [ALPHA, BETA];
    const model = await readModel(
      await fixtureProject({ format: anchored, compile: LINKS, items }),
    );
    const committed = await committedOf(model, 'docs', {});
    const files = await markedFiles(model, 'targetfile');
    const texts = new Map(
      files.map(({ name, marked }) => [name, marked.text.replace('# Beta', '# Bravo')]),
    );
    const { pages } = await pageMap(
      committed,
      { project: model, read: async () => undefined },
      files,
      { movedTo: new Map(), came: [], newFiles: [], texts },
    );
    const beta = pages.find(({ items: held }) => held.includes('B'))!;
    expect([...beta.changed()]).toEqual([['B', 'bravo']]);
    expect(beta.changed()).toBe(beta.changed());
  });
});

/** Anchored sections that write each item's notes too. */
function withNotes(format: Scrformat) {
  anchored(format);
  const { textSection } = layouts(format);
  textSection.include = { ...textSection.include, notes: true };
}

describe("a link in an item's notes", () => {
  it('goes to its item, or stays out where the item cannot be told', async () => {
    const noted = { ...ALPHA, notes: 'My notes' };
    const written = put('docs/a.md', 'My notes', 'My [here](b.md) notes');
    const set = await edit([noted, BETA], { format: withNotes, change: written });
    expect(reasons(set)).toEqual([]);
    const { project } = await readModel(await fixtureProject({ items: [] }));
    const [read] = readParagraphs(project, set.items[0]!.notes!.document);
    expect(read!.text.map(({ link }) => link)).toContainEqual({ kind: 'document', id: 'B' });
    const other = page('C', 'Gamma', 'b.md');
    const unanchored = multiMarkdown(withNotes);
    const two = await edit([noted, BETA, other], { format: unanchored, change: written });
    expect(two.unsureLinks.map(({ items }) => items)).toEqual([['B', 'C']]);
    expect(two.items).toEqual([]);
  });

  it('goes to a new document of the same edit', async () => {
    const noted = { ...ALPHA, notes: 'My notes' };
    const set = await edit([noted, BETA], {
      format: withNotes,
      change: (files) => {
        put('docs/a.md', 'My notes', 'My [here](b.md#new) notes')(files);
        put('docs/b.md', 'Beta text', 'Beta text\n\n# New\n\nNew text.')(files);
      },
    });
    expect(reasons(set)).toEqual([]);
    const { project } = await readModel(await fixtureProject({ items: [] }));
    const [read] = readParagraphs(project, set.items[0]!.notes!.document);
    const id = set.documents[0]!.item.id;
    expect(read!.text.map(({ link }) => link)).toContainEqual({ kind: 'document', id });
  });
});

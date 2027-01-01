import * as fs from 'node:fs';
import * as promises from 'node:fs/promises';
import * as path from 'node:path';
import { remove } from 'isomorphic-git';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { EXIT } from '@magicians/command-line/exit-codes';
import {
  committed,
  compiledNow,
  draftTitles,
  edit,
  FILED,
  ITEMS,
  lossy,
  paragraphsOf,
  parsed,
  scrivTools,
  trashTitles,
} from '../../test/committed-files.ts';
import { atTerminal, terminalBack, whileAsked } from '../../test/typed-terminal.ts';
import { layouts, LINKS } from '../../test/compile-project.ts';
import { filesOnDisk } from '../../test/memory-node-fs.ts';
import { footnote, link, PARA } from '../../test/rtf-builder.ts';
import type { FixtureOptions } from '../../test/fixture.ts';
import type { ItemSpec } from '../../test/binder-items.ts';
import { stage } from '../../test/disk-repos.ts';
import { bare, wrapped } from '../../test/round-trip.ts';
import { commitFiles } from '@magicians/test-utils/disk-repos';

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);

afterEach(() => {
  terminalBack();
  vi.restoreAllMocks();
});

/** The fixes that a run names, by their words, each with its ID. */
const namedFixes = (stdout: string) =>
  new Map(
    [...stdout.matchAll(/^ {2}--fix (?<id>[0-9a-f]+): (?<words>.*)$/gmu)].map(({ groups }) => [
      groups!.words!,
      groups!.id!,
    ]),
  );

/** The fixture's format, which writes the title of each section. */
const titledSections: FixtureOptions['format'] = (format) => {
  bare(format);
  layouts(format).textSection.titles = {};
};

/** The Trash of a project that a fix can move an item to. */
const TRASH_FOLDER: ItemSpec = { id: 'TRASH', title: 'Trash', type: 'TrashFolder' };

/** A project of three sections, whose file has lost the second one. */
async function lostSection() {
  const items = [...ITEMS, { id: 'C', title: 'Gamma', text: 'Gee words' }];
  const made = await committed(items, {
    fixture: { format: titledSections, topLevel: [TRASH_FOLDER] },
  });
  const text = fs.readFileSync(made.output, 'utf8');
  const beta = text.slice(0, text.indexOf('Beta')).lastIndexOf('\n') + 1;
  const gamma = text.slice(0, text.indexOf('Gamma')).lastIndexOf('\n') + 1;
  fs.writeFileSync(made.output, text.slice(0, beta) + text.slice(gamma));
  return made;
}

/** Runs the uncompile of a project, and prints no path of a file. */
const uncompiled = ({ dir, output }: { dir: string; output: string }, ...options: string[]) =>
  scrivTools('project', 'uncompile', dir, '-o', output, ...options, '--quiet');

/** Two styles that the format writes alike, each between `:::box` and `:::`. */
const BOXES = ['Aside', 'Box'];

/** A project with both styles. */
const boxed: Partial<FixtureOptions> = {
  styles: BOXES.map((name) => ({ name, id: `S-${name}`, type: 'Para' })),
  format: (format) => {
    bare(format);
    format.styles!.push(
      ...BOXES.map((name) => ({
        name,
        id: `F-${name}`,
        type: 'Para',
        prefix: ':::box\n',
        suffix: '\n:::',
      })),
    );
  },
};

/** A paragraph in the box that both styles write. */
const inBox = (words: string) => `:::box\n${words}\n:::`;

/** The questions that a run names, each with its fixes. */
function namedChoices(stdout: string) {
  const choices: { question: string; fixes: { id: string; words: string }[] }[] = [];
  let question = '';
  for (const line of stdout.split('\n')) {
    const fix = /^ {2}--fix (?<id>[0-9a-f]+): (?<words>.*)$/u.exec(line)?.groups;
    if (fix === undefined) {
      question = line;
      continue;
    }
    if (choices.at(-1)?.question !== question) {
      choices.push({ question, fixes: [] });
    }
    choices.at(-1)!.fixes.push({ id: fix.id!, words: fix.words! });
  }
  return choices;
}

/** Runs the uncompile with a fix of each choice that a dry run names, and gives that run. */
async function fixed(
  made: Awaited<ReturnType<typeof committed>>,
  pick: (choice: ReturnType<typeof namedChoices>[number], at: number) => { id: string } | undefined,
) {
  const choices = namedChoices((await uncompiled(made, '--dry-run')).stdout);
  const ids = choices.flatMap((choice, at) => pick(choice, at)?.id ?? []);
  return { choices, ran: await uncompiled(made, '--fix', ids.toReversed().join(',')) };
}

/** Checks that the project compiles to its one file. */
const compilesToFile = async ({ dir, output }: { dir: string; output: string }) =>
  (await compiledNow(dir)) === fs.readFileSync(output, 'utf8');

describe('project uncompile --fix', () => {
  const TRASH = 'Move "Beta" to the Trash.';
  const EXCLUDE = 'Turn Include in Compile off for "Beta".';

  it('names each fix of a change that waits, and changes nothing', async () => {
    const made = await lostSection();
    const ran = await uncompiled(made);
    expect(ran.exit).toBe(EXIT.failed);
    expect(ran.stdout).toContain(
      `${made.output}: the whole section of "Beta" went. Which fix?\n  --fix `,
    );
    expect([...namedFixes(ran.stdout).keys()]).toEqual([TRASH, EXCLUDE]);
    expect(await draftTitles(made.dir)).toEqual(['Alpha', 'Beta', 'Gamma']);
  });

  it.each([
    [TRASH, ['Alpha', 'Gamma'], ['Beta']],
    [EXCLUDE, ['Alpha', 'Beta', 'Gamma'], []],
  ])('makes the fix "%s", and compiles to the file', async (words, titles, trash) => {
    const made = await lostSection();
    const id = namedFixes((await uncompiled(made, '--dry-run')).stdout).get(words)!;
    const ran = await uncompiled(made, '--fix', id);
    expect(ran.exit).toBe(EXIT.done);
    expect(ran.stdout).not.toContain('--fix');
    expect(await draftTitles(made.dir)).toEqual(titles);
    expect(await trashTitles(made.dir)).toEqual(trash);
    expect(await compiledNow(made.dir)).toBe(fs.readFileSync(made.output, 'utf8'));
  });

  it('asks in a terminal for the fix of a section that went', async () => {
    const made = await lostSection();
    atTerminal(true, '1');
    const ran = await uncompiled(made);
    expect(ran.stderr).toContain(
      `${made.output}: the whole section of "Beta" went. Which fix?\n  1. ${TRASH}\n  2. ${EXCLUDE}\n  3. Leave it, and change nothing.\n[1-3] `,
    );
    expect(ran.exit).toBe(EXIT.done);
    expect(await trashTitles(made.dir)).toEqual(['Beta']);
  });

  it('gives each choice in the JSON, with no answer in it', async () => {
    const made = await lostSection();
    const json = await parsed(uncompiled(made, '--json'));
    expect(json.report).toHaveProperty('choices', [
      {
        id: expect.any(String),
        file: made.output,
        question: `${made.output}: the whole section of "Beta" went. Which fix?`,
        leave: 'Leave it, and change nothing.',
        fixes: [
          { id: expect.any(String), kind: 'trash', words: TRASH },
          { id: expect.any(String), kind: 'exclude', words: EXCLUDE },
        ],
      },
    ]);
  });

  it('takes the style of a text that more than one fits', async () => {
    const made = await committed(ITEMS, { fixture: boxed });
    edit(made.output, 'Bee words', 'Bee words\n\n:::box\nBoxed words\n:::');
    const fixes = namedFixes((await uncompiled(made)).stdout);
    expect([...fixes.keys()]).toEqual(['The style "Aside".', 'The style "Box".']);
    const ran = await uncompiled(made, '--fix', fixes.get('The style "Box".')!);
    expect(ran.exit).toBe(EXIT.done);
    expect(await paragraphsOf(made.dir, 'B')).toContainEqual({ style: 'Box', text: 'Boxed words' });
  });

  it('takes the place of a new heading in each of two files', async () => {
    const made = await committed(FILED, { filed: true, fixture: { format: lossy } });
    for (const name of ['a.md', 'b.md']) {
      const file = path.join(made.output, name);
      fs.writeFileSync(file, `${fs.readFileSync(file, 'utf8')}\n\n# NEW PART\n\nNew words\n`);
    }
    const given: string[] = [];
    // A place first, and then the case of the title that it writes, for each of the two.
    for (const start of ['After', '"NEW PART"']) {
      const line = given.length === 0 ? [] : ['--fix', given.join(',')];
      const choices = namedChoices((await uncompiled(made, '--dry-run', ...line)).stdout);
      expect(choices).toHaveLength(2);
      given.push(
        ...choices.map(({ fixes }) => fixes.find(({ words }) => words.startsWith(start))!.id),
      );
    }
    const ran = await uncompiled(made, '--fix', given.toReversed().join(','));
    expect(ran).toMatchObject({ stderr: '', exit: EXIT.done });
    expect(await draftTitles(made.dir)).toEqual(['Alpha', 'NEW PART', 'Beta', 'NEW PART']);
  });

  it('stops on two fixes of one change, and names them', async () => {
    const made = await lostSection();
    const [first, second] = [...namedFixes((await uncompiled(made)).stdout).values()];
    const ran = await uncompiled(made, '--fix', `${first},${second}`);
    expect(ran.exit).toBe(EXIT.usage);
    expect(ran.stderr).toContain(
      `--fix gives one change more than one fix: ${first} and ${second}.`,
    );
    expect(await draftTitles(made.dir)).toEqual(['Alpha', 'Beta', 'Gamma']);
  });

  it('stops on a fix of a change that is gone, and writes nothing of the others', async () => {
    const made = await lostSection();
    const id = namedFixes((await uncompiled(made)).stdout).get(TRASH)!;
    const ran = await uncompiled(made, '--fix', id, '--fix', '0000000000');
    expect(ran.exit).toBe(EXIT.usage);
    expect(ran.stderr).toContain('No change of the files has the fix 0000000000.');
    expect(await draftTitles(made.dir)).toEqual(['Alpha', 'Beta', 'Gamma']);
  });
});

/** A project of sections under Alpha, Beta and Gamma, by the format of `lostSection`. */
const sectioned = (items: ItemSpec[]) =>
  committed(items, { fixture: { format: titledSections, topLevel: [TRASH_FOLDER] } });

/** Titled sections, each with its number in the whole project before its title. */
const numbered: FixtureOptions['format'] = (format) => {
  bare(format);
  layouts(format).textSection.titles = { prefix: { text: '<$n>. ' } };
};

/** Takes the lines of a file out, from the heading `from` to the heading `to`, or to its end. */
function cut(file: string, from: string, to?: string): void {
  const text = fs.readFileSync(file, 'utf8');
  const lineOf = (title: string) => text.slice(0, text.indexOf(title)).lastIndexOf('\n') + 1;
  fs.writeFileSync(
    file,
    text.slice(0, lineOf(from)) + (to === undefined ? '' : text.slice(lineOf(to))),
  );
}

/** The questions of sections that a dry run names, each with the words and the ID of its fixes. */
const sectionsAsked = async (made: Awaited<ReturnType<typeof committed>>) =>
  namedChoices((await uncompiled(made, '--dry-run')).stdout).map(({ question, fixes }) => ({
    question: question.replace(/^.*: /, ''),
    trash: fixes.find(({ words }) => words.startsWith('Move ')),
    exclude: fixes.find(({ words }) => words.startsWith('Turn ')),
  }));

describe('the choices of sections that went from one file', () => {
  const GAMMA: ItemSpec = { id: 'C', title: 'Gamma', text: 'Gee words' };
  const DELTA: ItemSpec = { id: 'D', title: 'Delta', text: 'Dee words' };

  it('come one for each, so that one goes to the Trash and one leaves the compile', async () => {
    const made = await sectioned([...ITEMS, GAMMA, DELTA]);
    cut(made.output, 'Beta', 'Delta');
    const [beta, gamma] = await sectionsAsked(made);
    expect([beta!.question, gamma!.question]).toEqual([
      'the whole section of "Beta" went. Which fix?',
      'the whole section of "Gamma" went. Which fix?',
    ]);
    const ids = [gamma!.exclude!.id, beta!.trash!.id];
    const ran = await uncompiled(made, '--fix', ids.join(','));
    expect(ran.exit).toBe(EXIT.done);
    expect(await draftTitles(made.dir)).toEqual(['Alpha', 'Gamma', 'Delta']);
    expect(await trashTitles(made.dir)).toEqual(['Beta']);
    expect(await compilesToFile(made)).toBe(true);
  });

  it('take one fix, and leave the other section to wait', async () => {
    const made = await sectioned([...ITEMS, GAMMA, DELTA]);
    cut(made.output, 'Beta', 'Delta');
    const [beta] = await sectionsAsked(made);
    const ran = await uncompiled(made, '--fix', beta!.trash!.id);
    expect(ran.exit).toBe(EXIT.failed);
    expect(await draftTitles(made.dir)).toEqual(['Alpha', 'Gamma', 'Delta']);
    expect(ran.stdout).toContain('the whole section of "Gamma" went. Which fix?');
  });

  it('say of the outer one what becomes of a section in it that went too', async () => {
    const made = await sectioned([ITEMS[0]!, { ...ITEMS[1]!, children: [GAMMA] }, DELTA]);
    cut(made.output, 'Beta', 'Delta');
    const [beta, gamma] = await sectionsAsked(made);
    expect(beta!.trash!.words).toBe(
      'Move "Beta" to the Trash. These went too, and each has its own question: "Gamma". Each goes to the Trash only where you pick that for it, and else takes the place of "Beta".',
    );
    const ids = [beta!.trash!.id, gamma!.exclude!.id];
    expect((await uncompiled(made, '--fix', ids.join(','))).exit).toBe(EXIT.done);
    expect(await draftTitles(made.dir)).toEqual(['Alpha', 'Gamma', 'Delta']);
    expect(await trashTitles(made.dir)).toEqual(['Beta']);
    expect(await compilesToFile(made)).toBe(true);
  });

  it('stay where another section is out of the project', async () => {
    const made = await sectioned([...ITEMS, GAMMA, DELTA]);
    cut(made.output, 'Beta', 'Delta');
    expect((await scrivTools('item', 'trash', made.dir, 'id:C', '--quiet')).exit).toBe(EXIT.done);
    expect((await scrivTools('item', 'delete', made.dir, 'id:C', '--yes', '--quiet')).exit).toBe(
      EXIT.done,
    );
    const found = await sectionsAsked(made);
    expect(found.map(({ question }) => question)).toEqual([
      'the whole section of "Beta" went. Which fix?',
    ]);
  });

  it.each([
    ['one', [...ITEMS, GAMMA], 'It changes 1 other compiled file: '],
    ['two', [...ITEMS, GAMMA, DELTA], 'It changes 2 other compiled files, and the first is '],
  ])('name the first of %s other files that a fix changes', async (_, sections, count) => {
    const beta = await askedOfBeta(sections);
    for (const fix of [beta.trash!, beta.exclude!]) {
      expect(fix.words).toContain(count);
      expect(fix.words).toMatch(/c\.md\.$/);
    }
  });

  it('have other IDs where they change other files', async () => {
    const one = await askedOfBeta([...ITEMS, GAMMA]);
    const two = await askedOfBeta([...ITEMS, GAMMA, DELTA]);
    expect(two.trash!.id).not.toBe(one.trash!.id);
    expect(two.exclude!.id).not.toBe(one.exclude!.id);
  });
});

/** The question of Beta, which went from the first of the files that the sections compile to. */
async function askedOfBeta(sections: readonly ItemSpec[]) {
  const items = sections.map((item, at) => ({
    ...item,
    custom: { targetfile: ['a.md', 'a.md', 'c.md', 'd.md'][at]! },
  }));
  const made = await committed(items, {
    filed: true,
    fixture: { format: numbered, topLevel: [TRASH_FOLDER] },
  });
  cut(path.join(made.output, 'a.md'), 'Beta');
  const [beta] = await sectionsAsked(made);
  return beta!;
}

describe('project uncompile, where something changes while a question waits', () => {
  /** A project whose file lost Beta, and what each change is by the file that the command names. */
  const changes: [string, (made: Awaited<ReturnType<typeof lostSection>>) => Promise<string>][] = [
    [
      'an item of the project',
      async ({ dir }) => {
        const file = path.join(dir, 'Files/Data/B/content.rtf');
        edit(file, 'Bee words', 'Bee words, and new ones');
        return file;
      },
    ],
    [
      'the compiled file',
      async ({ output }) => {
        edit(output, 'Gee words', 'Gee words, and new ones');
        return output;
      },
    ],
    [
      'the last commit',
      async ({ output }) => {
        await commitFiles(path.dirname(output), { 'more.txt': 'More' }, 'More');
        return 'the last commit';
      },
    ],
    [
      'the list of the files',
      async ({ dir }) => {
        const file = path.join(dir, 'Files/Data/B/notes.rtf');
        fs.writeFileSync(file, '{\\rtf1 New notes}');
        return file;
      },
    ],
  ];

  it.each(changes)('stops at a change to %s, and writes nothing', async (_, change) => {
    const made = await lostSection();
    let named = '';
    whileAsked(async () => {
      named = await change(made);
    }, '1');
    const ran = await uncompiled(made);
    expect(ran.exit).toBe(EXIT.failed);
    expect(ran.stderr).toContain(
      `The command stopped and wrote nothing, since this changed after the command read it: ${named}. Run the command again.`,
    );
    expect(await draftTitles(made.dir)).toEqual(['Alpha', 'Beta', 'Gamma']);
    expect(await trashTitles(made.dir)).toEqual([]);
  });

  it('names a few of many files, and the number of the others', async () => {
    const made = await lostSection();
    whileAsked(async () => {
      for (const name of 'abcdefg') {
        fs.writeFileSync(path.join(made.dir, `Files/Data/B/${name}.txt`), name);
      }
    }, '1');
    expect((await uncompiled(made)).stderr).toContain('e.txt and 2 more. Run the command again.');
  });
});

/** Two files of the same words, both moved into the folder `in`, with a third copy there. */
async function threeCopies() {
  const twins = FILED.map((item) => ({ ...item, title: '', text: 'The same words' }));
  const made = await committed(twins, { filed: true, fixture: { format: bare } });
  const text = fs.readFileSync(path.join(made.output, 'a.md'), 'utf8');
  await commitFiles(path.dirname(made.output), { 'docs/a.md': text, 'docs/b.md': text }, 'Files');
  fs.mkdirSync(path.join(made.output, 'in'));
  for (const name of ['a.md', 'b.md', 'c.md']) {
    fs.writeFileSync(path.join(made.output, 'in', name), text);
    fs.rmSync(path.join(made.output, name), { force: true });
  }
  for (const filepath of ['docs/a.md', 'docs/b.md']) {
    await remove({ fs: { promises }, dir: path.dirname(made.dir), filepath });
  }
  await stage(path.dirname(made.dir), '.');
  return made;
}
/** Whether a fix says that the file is one that went. */
const isFrom = (made: { output: string }, name: string) => (fix: { words: string }) =>
  fix.words.startsWith(`Yes, it is ${path.join(made.output, name)},`);

describe('the choices of files with the same bytes', () => {
  it.each([false, true])('go in together, in any order (reversed: %s)', async (isReversed) => {
    const made = await threeCopies();
    const choices = namedChoices((await uncompiled(made, '--dry-run')).stdout);
    expect(choices).toHaveLength(3);
    expect(choices[0]!.question).toContain('Each file that went is one new file at most.');
    const ids = [
      choices[0]!.fixes.find(isFrom(made, 'b.md'))!.id,
      choices[1]!.fixes.find(isFrom(made, 'a.md'))!.id,
      choices[2]!.fixes.find(({ words }) => words.startsWith('No, it is a new file.'))!.id,
    ];
    const ran = await uncompiled(made, '--fix', (isReversed ? ids.toReversed() : ids).join(','));
    expect(ran).toMatchObject({ exit: EXIT.done });
    expect(await draftTitles(made.dir)).toHaveLength(3);
    expect(await uncompiled(made, '--dry-run')).toEqual({
      stdout: '',
      stderr: '',
      exit: EXIT.done,
    });
  });

  it('say which answers take the same file', async () => {
    const made = await threeCopies();
    const choices = namedChoices((await uncompiled(made, '--dry-run')).stdout);
    const ids = choices.slice(0, 2).map(({ fixes }) => fixes.find(isFrom(made, 'a.md'))!.id);
    const ran = await uncompiled(made, '--fix', ids.join(','));
    expect(ran.exit).toBe(EXIT.usage);
    const [a, first, second] = ['a.md', 'in/a.md', 'in/b.md'].map((name) =>
      path.join(made.output, name),
    );
    expect(ran.stderr).toContain(`--fix says of both ${first} and ${second} that it is ${a}.`);
  });

  it('name --fix in the advice', async () => {
    const made = await threeCopies();
    const { stderr } = await uncompiled(made, '--dry-run');
    expect(stderr).toContain(
      'To say which it is, run the command in a terminal, without --dry-run, or give the --fix that says it.',
    );
  });
});

/** A link to a file of two items, where the compile links to `last` by its anchor or without. */
async function linked(last: ItemSpec) {
  const items = [...FILED, { ...last, custom: { targetfile: 'b.md' } }];
  const fixture = { format: wrapped, compile: LINKS };
  const made = await committed(items, { filed: true, fixture });
  edit(path.join(made.output, 'a.md'), 'First words', 'First [here](b.md) words');
  return namedChoices((await uncompiled(made, '--dry-run')).stdout).flatMap(({ fixes }) =>
    fixes.map(({ words }) => words),
  );
}

describe('the choice of a link that fits two items', () => {
  it('offers only the item whose link compiles to the file', async () => {
    expect(await linked({ id: 'C', text: 'Gee words' })).toEqual([
      '"C" [C].',
      'None. Keep the link as written.',
    ]);
  });

  it('says what the compile writes for each, where none compiles to the file', async () => {
    expect(await linked({ id: 'C', title: 'Gamma', text: 'Gee words' })).toEqual([
      '"Beta" [B]. The compile then writes b.md#beta.',
      '"Gamma" [C]. The compile then writes b.md#gamma.',
      'None. Keep the link as written.',
    ]);
  });
});

describe('the value of --fix', () => {
  it('takes a comma at the end', async () => {
    const made = await lostSection();
    const [id] = [...namedFixes((await uncompiled(made, '--dry-run')).stdout).values()];
    expect((await uncompiled(made, '--fix', `${id},`)).exit).toBe(EXIT.done);
  });

  it.each(['', ','])('stops where "%s" names no fix', async (value) => {
    const made = await lostSection();
    const ran = await uncompiled(made, `--fix=${value}`);
    expect(ran.exit).toBe(EXIT.usage);
    expect(ran.stderr).toContain('--fix has no value. Give it the ID of a fix.');
  });
});

describe('the choices of texts that several styles fit', () => {
  it('come in one run, one for each text, and take their fixes together', async () => {
    const made = await committed(ITEMS, { fixture: boxed });
    edit(made.output, 'First words', `First words\n\n${inBox('one')}\n\nplain\n\n${inBox('two')}`);
    edit(made.output, 'Bee words', `Bee words\n\n${inBox('three')}`);
    const { choices, ran } = await fixed(made, ({ fixes }, at) => fixes[at % 2]);
    expect(choices.map(({ question }) => question)).toEqual(
      ['one', 'two', 'three'].map(
        (words) =>
          `${made.output}: several styles fit the text "${words}", and none of them wins. Which style does it take?`,
      ),
    );
    expect(ran).toMatchObject({ exit: EXIT.done, stderr: '' });
    expect(await paragraphsOf(made.dir, 'A')).toContainEqual({ style: 'Aside', text: 'one' });
    expect(await paragraphsOf(made.dir, 'A')).toContainEqual({ style: 'Box', text: 'two' });
    expect(await paragraphsOf(made.dir, 'B')).toContainEqual({ style: 'Aside', text: 'three' });
    expect(await compilesToFile(made)).toBe(true);
  });

  it('are named by the change that holds each, and by no other', async () => {
    const made = await committed(ITEMS, { fixture: boxed });
    edit(made.output, 'First words', `Other words\n\n${inBox('one')}\n\nplain\n\n${inBox('two')}`);
    const { stdout } = await uncompiled(made, '--dry-run');
    const waiting = stdout.split('\n').filter((line) => line.includes('cannot map back'));
    expect(
      waiting.map((line) => [...line.matchAll(/the text "(\w+)"/g)].map(([, words]) => words)),
    ).toEqual([['one'], ['one'], ['one'], ['two']]);
  });

  it('are one for a run of paragraphs, and the question says so', async () => {
    const made = await committed(ITEMS, { fixture: boxed });
    edit(made.output, 'Bee words', `Bee words\n\n${inBox('one\n\ntwo')}`);
    const { choices, ran } = await fixed(made, ({ fixes }) => fixes[1]);
    expect(choices.map(({ question }) => question)).toEqual([
      `${made.output}: several styles fit the text "one" and the paragraph after it, and none of them wins. Which style do they take?`,
    ]);
    expect(ran.exit).toBe(EXIT.done);
    expect((await paragraphsOf(made.dir, 'B')).slice(-3)).toEqual([
      { style: 'Box', text: 'one' },
      { style: 'Box', text: '' },
      { style: 'Box', text: 'two' },
    ]);
  });

  it('are one for each of two texts with the same words', async () => {
    const made = await committed(ITEMS, { fixture: boxed });
    edit(
      made.output,
      'First words',
      `First words\n\n${inBox('same')}\n\nplain\n\n${inBox('same')}`,
    );
    edit(made.output, 'Bee words', `Bee words\n\n${inBox('same')}`);
    const { choices, ran } = await fixed(made, ({ fixes }, at) => fixes[at === 1 ? 1 : 0]);
    expect(choices).toHaveLength(3);
    expect(ran.exit).toBe(EXIT.done);
    const styles = (await paragraphsOf(made.dir, 'A')).filter(({ text }) => text === 'same');
    expect(styles.map(({ style }) => style)).toEqual(['Aside', 'Box']);
  });

  it('hold where a text with the same words stays out for another reason', async () => {
    const made = await committed(ITEMS, { fixture: boxed });
    // No item of the project compiles to a heading of this level.
    edit(made.output, 'First words', `First words\n\n### Sub\n\n${inBox('same')}`);
    edit(made.output, 'Bee words', `Bee words\n\n${inBox('same')}`);
    const { stdout } = await uncompiled(made, '--dry-run');
    expect([...namedFixes(stdout).keys()]).toEqual(BOXES.map((name) => `The style "${name}".`));
  });
});

/** A project with two items, whose file can hold a heading at more than one place. */
const flatTitles: Partial<FixtureOptions> = {
  format: (format) => {
    bare(format);
    layouts(format).textSection.titles = { mmdHashCount: 1 };
  },
};

describe('the choices of new headings', () => {
  it('come in one run, and take their fixes together in any order', async () => {
    const made = await committed(ITEMS, { fixture: flatTitles });
    edit(made.output, 'First words', 'First words\n\n# One\n\nOne words\n\n# Two\n\nTwo words');
    edit(made.output, 'Bee words', 'Bee words\n\n# Three\n\nThree words');
    const { choices, ran } = await fixed(made, ({ fixes }) =>
      fixes.find(({ words }) => words.startsWith('After')),
    );
    expect(
      choices.map(({ question }) => /"# (?<title>\w+)"/u.exec(question)!.groups!.title),
    ).toEqual(['One', 'Two', 'Three']);
    expect(ran).toMatchObject({ exit: EXIT.done, stderr: '' });
    expect(await draftTitles(made.dir)).toEqual(['Alpha', 'One', 'Two', 'Beta', 'Three']);
    expect(await compilesToFile(made)).toBe(true);
  });

  it('say of each of two equal headings where it can go', async () => {
    const made = await committed(ITEMS, { fixture: flatTitles });
    edit(made.output, 'Bee words', 'Bee words\n\n# New\n\nfirst\n\n# New\n\nsecond');
    const { stdout } = await uncompiled(made, '--dry-run');
    expect(namedChoices(stdout)).toHaveLength(2);
    expect(stdout).not.toContain("can't be told");
    const { ran } = await fixed(made, ({ fixes }) =>
      fixes.find(({ words }) => words.startsWith('After')),
    );
    expect(ran.exit).toBe(EXIT.done);
    expect(await draftTitles(made.dir)).toEqual(['Alpha', 'Beta', 'New', 'New']);
  });

  it('stop on one that another rules out, and name its change', async () => {
    const made = await committed(ITEMS, { fixture: flatTitles });
    edit(made.output, 'Bee words', 'Bee words\n\n# One\n\nfirst\n\n# Two\n\nsecond');
    const [one, two] = namedChoices((await uncompiled(made, '--dry-run')).stdout);
    const after = one!.fixes.find(({ words }) => words === 'After "Beta".')!;
    const within = two!.fixes.find(({ words }) => words.includes("It can't go there where"))!;
    const ran = await uncompiled(made, '--fix', `${after.id},${within.id}`);
    expect(ran.exit).toBe(EXIT.usage);
    expect(ran.stderr).toContain(
      `The fixes ${within.id} and ${after.id} exclude each other. Leave out one of them. The change of ${within.id}: ${two!.question} The fix: ${within.words} The change of ${after.id}: ${one!.question} The fix: ${after.words}`,
    );
    expect(await draftTitles(made.dir)).toEqual(['Alpha', 'Beta']);
  });

  it('refuse a fix of one of two equal headings once the two change places', async () => {
    const made = await committed(ITEMS, { fixture: flatTitles });
    const [one, two] = ['# New\n\nfirst', '# New\n\nsecond'];
    edit(made.output, 'Bee words', `Bee words\n\n${one}\n\n${two}`);
    const [first] = namedChoices((await uncompiled(made, '--dry-run')).stdout);
    edit(made.output, `${one}\n\n${two}`, `${two}\n\n${one}`);
    const ran = await uncompiled(made, '--fix', first!.fixes[0]!.id);
    expect(ran.exit).toBe(EXIT.usage);
    expect(await draftTitles(made.dir)).toEqual(['Alpha', 'Beta']);
  });
});

/** A made project, whose fix by its first words a dry run names, with that fix taken. */
async function takenBy(made: Awaited<ReturnType<typeof committed>>, start: string) {
  const { ran } = await fixed(made, ({ fixes }) =>
    fixes.find(({ words }) => words.startsWith(start)),
  );
  return ran;
}

/** Compile settings that keep footnotes. */
const withFootnotes: FixtureOptions['compile'] = ({ projectSettings }) => {
  projectSettings.options.removeFootnotes = false;
};

describe('a fix by its ID', () => {
  it('takes two paragraphs as two changes', async () => {
    const was = 'The quick brown fox runs over the lazy dog';
    const made = await committed([{ ...ITEMS[0]!, text: was }, ITEMS[1]!], {
      fixture: { format: bare },
    });
    edit(made.output, was, '<div>html</div>');
    edit(made.output, 'Bee words', 'Bee words\n\nThe quick brown fox jumps over the lazy dog');
    // The paragraph that is HTML now stays out, and the other comes in.
    expect((await takenBy(made, 'No, they are two changes.')).exit).toBe(EXIT.failed);
    const text = await compiledNow(made.dir);
    expect(text).toContain(was);
    expect(text).toContain('fox jumps over');
  });

  it('puts a section of one of many files in the Trash', async () => {
    const gamma: ItemSpec = { id: 'C', title: 'Gamma', text: 'Gee words' };
    const items = [...FILED, { ...gamma, custom: { targetfile: 'b.md' } }];
    const fixture = { format: bare, topLevel: [TRASH_FOLDER] };
    const made = await committed(items, { filed: true, fixture });
    const file = path.join(made.output, 'b.md');
    cut(file, '# Gamma');
    expect(await takenBy(made, 'Move "Gamma" to the Trash.')).toMatchObject({
      stderr: '',
      exit: EXIT.done,
    });
    expect(await trashTitles(made.dir)).toEqual(['Gamma']);
    expect(await draftTitles(made.dir)).toEqual(['Alpha', 'Beta']);
  });

  it.each([
    ['Rename', ['Alpha', 'Bravo'], []],
    ['Move', ['Alpha', 'Bravo'], ['Beta']],
  ])('keeps the footnotes of the file: %s', async (start, titles, trashed) => {
    const beta = { ...ITEMS[1]!, text: `Bee words${footnote('A note')} and more` };
    const fixture = { format: bare, topLevel: [TRASH_FOLDER], compile: withFootnotes };
    const made = await committed([ITEMS[0]!, beta], { fixture });
    edit(made.output, '# Beta\n\nBee words', '# Bravo\n\nOther text');
    const ran = await takenBy(made, start);
    expect(ran).toMatchObject({ stderr: '', exit: EXIT.done });
    expect(await draftTitles(made.dir)).toEqual(titles);
    expect(await trashTitles(made.dir)).toEqual(trashed);
    expect(await compiledNow(made.dir)).toContain('A note');
  });

  it('takes a comment with its text into a new document', async () => {
    const beta: ItemSpec = {
      ...ITEMS[1]!,
      text: `Bee words${PARA}${PARA}A line with ${link('scrivcmt://NOTE', 'a remark')} in it`,
      comment: { id: 'NOTE', text: 'What the remark says' },
    };
    const made = await committed([ITEMS[0]!, beta], { fixture: flatTitles });
    edit(made.output, 'A line with', '# New\n\nA line with');
    expect(await takenBy(made, 'After')).toMatchObject({ stderr: '', exit: EXIT.done });
    expect(await draftTitles(made.dir)).toEqual(['Alpha', 'Beta', 'New']);
    const held = [...filesOnDisk()].filter(([file]) => file.endsWith('content.comments'));
    const texts = held.map(([file, bytes]) => [
      file.includes('/B/'),
      Buffer.from(bytes).toString(),
    ]);
    expect(texts).toEqual([[false, expect.stringContaining('What the remark says')]]);
  });

  it('stops where a file has another name since the question', async () => {
    const made = await committed(
      [...FILED, { id: 'C', title: 'Gamma', text: 'Gee words', custom: { targetfile: 'b.md' } }],
      { filed: true, fixture: { format: bare, topLevel: [TRASH_FOLDER] } },
    );
    cut(path.join(made.output, 'b.md'), '# Gamma');
    whileAsked(async () => {
      fs.renameSync(path.join(made.output, 'b.md'), path.join(made.output, 'c.md'));
    }, '1');
    const ran = await uncompiled(made);
    expect(ran.exit).toBe(EXIT.failed);
    expect(ran.stderr).toContain('The command stopped and wrote nothing');
    expect(ran.stderr).toContain(path.join(made.output, 'c.md'));
    expect(await draftTitles(made.dir)).toEqual(['Alpha', 'Beta', 'Gamma']);
  });
});

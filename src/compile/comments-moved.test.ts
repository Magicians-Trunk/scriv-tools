/** Where a comment goes whose words move, in a project compiled, changed and compiled again. */
import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { inMemory } from '../../test/project-in-memory.ts';
import { bare, noted, roundTrip } from '../../test/round-trip.ts';
import { kept, remarksOf, taken, TRASH } from '../../test/commented-project.ts';
import type { Made } from '../../test/commented-project.ts';
import type { FixtureOptions } from '../../test/fixture.ts';
import { link, PARA } from '../../test/rtf-builder.ts';
import type { Scrformat } from './scrformat.ts';
import { commentText } from '../document/document.ts';
import { markupText } from '../rtf/markup.ts';
import { editLines } from './comment-lines.ts';
import { uncompile } from './uncompile.ts';
import { readUncompile } from '../uncompile/read-uncompile.ts';
import { uncompileChanges } from '../uncompile/uncompile-changes.ts';

const comment = { id: 'C1', text: 'A remark' };
const footnote = { ...comment, footnote: true };
const text = `One here${PARA}${PARA}See ${link('scrivcmt://C1', 'the words')} now`;
const REMARK = 'the words: A remark';
const MOVED = 'See the words now';

/** The file without the commented paragraph, and with `put` in place of the text of Beta. */
const without = (put: string) => (found: string) =>
  found.replace(`\n\n${MOVED}`, '').replace('Bee text', put);

/** Alpha, with the comment, and Beta, each compiled to a file of its own. */
const filed = (
  held: typeof comment,
  compile?: FixtureOptions['compile'],
  format: FixtureOptions['format'] = bare,
) =>
  inMemory(
    [
      { id: 'A', title: 'Alpha', text, comment: held, custom: { targetfile: 'a.md' } },
      { id: 'B', title: 'Beta', text: 'Bee text', custom: { targetfile: 'b.md' } },
    ],
    {
      filed: true,
      format,
      topLevel: [TRASH],
      ...(compile === undefined ? {} : { compile }),
    },
  );

describe('a comment whose words move', () => {
  it('goes with a paragraph to another item', async () => {
    const trip = await roundTrip({
      a: { text, comment },
      change: [/\n\nSee the words now[^]*/, without(`Bee text\n\n${MOVED}`)],
    });
    expect(trip.linked).toEqual([[], [REMARK]]);
    expect(trip.again).toBe(trip.file);
  });

  it('goes into a new document', async () => {
    const trip = await roundTrip({
      a: { text, comment },
      change: [/\n\nSee the words now[^]*/, without(`Bee text\n\n# New\n\n${MOVED}`)],
    });
    expect(trip.remarks).toEqual({ Alpha: [], Beta: [], New: [REMARK] });
    expect(trip.again).toBe(trip.file);
  });

  it('stays linked where its words move in one item', async () => {
    const trip = await roundTrip({
      a: { text, comment },
      change: [`One here\n\n${MOVED}`, `${MOVED}\n\nOne here`],
    });
    expect(trip.linked).toEqual([[REMARK], []]);
  });

  it('goes as a linked footnote into a new document', async () => {
    const trip = await roundTrip({
      a: { text, comment: footnote },
      fixture: { compile: noted },
      change: [
        /\n\nSee the words\[\^fn1\] now[^]*/,
        (found) =>
          found
            .replace('\n\nSee the words[^fn1] now', '')
            .replace('Bee text', 'Bee text\n\n# New\n\nSee the words[^fn1] now'),
      ],
    });
    expect(trip.remarks).toEqual({ Alpha: [], Beta: [], New: [REMARK] });
    expect(trip.again).toBe(trip.file);
  });

  it('goes out where no file has its words, and the report gives its whole text', async () => {
    const trip = await roundTrip({ a: { text, comment }, change: [MOVED, 'See now'] });
    expect(trip.comments).toEqual([]);
    expect(trip.report).toMatchObject({
      commentsOut: [
        'out.md: the comment "A remark" on the words "the words" goes out of the project, since no compiled file has the words.',
      ],
    });
  });

  it('keeps both places as they are where its words fit several', async () => {
    const trip = await roundTrip({
      a: { text, comment },
      change: [/\n\nSee the words now[^]*/, without('Bee the words text\n\nCee the words end')],
    });
    expect(trip.linked).toEqual([[REMARK], []]);
    expect(trip.beta).toEqual(['Bee text']);
  });
});

describe('a comment whose words go to another file', () => {
  it('goes into a new file', async () => {
    const made = await filed(comment);
    made.write(path.join(made.output, 'a.md'), '# Alpha\n\nOne here');
    made.write(path.join(made.output, 'new.md'), `# New\n\n${MOVED}`);
    const { applied } = await taken(made);
    expect(await remarksOf(made)).toEqual({ Alpha: [], Beta: [], New: [REMARK] });
    expect(applied.isWhole).toBe(true);
  });

  it('goes as a linked footnote into a new file', async () => {
    const made = await filed(footnote, noted);
    made.write(path.join(made.output, 'a.md'), '# Alpha\n\nOne here');
    made.write(
      path.join(made.output, 'new.md'),
      '# New\n\nSee the words[^fn1] now\n\n[^fn1]: A remark',
    );
    const { applied } = await taken(made);
    expect(await remarksOf(made)).toEqual({ Alpha: [], Beta: [], New: [REMARK] });
    expect(applied.isWhole).toBe(true);
  });

  it('takes an ID of its own where its old item keeps it in the Trash', async () => {
    const made = await filed(comment);
    made.remove(path.join(made.output, 'a.md'));
    made.write(path.join(made.output, 'b.md'), `# Beta\n\nBee text\n\n${MOVED}`);
    await taken(made);
    const { documents } = await made.model();
    const [old, now] = [await documents.promises.text('A'), await documents.promises.text('B')];
    expect(await remarksOf(made)).toEqual({ Beta: [REMARK] });
    expect(old.comments.map(({ id }) => id)).toEqual(['C1']);
    expect(now.comments.map(({ id }) => id)).not.toContain('C1');
  });

  it('asks which words it is on where they fit several places, with a fix for each', async () => {
    const made = await filed(comment);
    made.write(path.join(made.output, 'a.md'), '# Alpha\n\nOne here');
    made.write(path.join(made.output, 'b.md'), '# Beta\n\nBee the words text\n\nCee the words end');
    const { open } = await uncompileChanges(await readUncompile(made.given));
    expect(open.map(({ question, fixes }) => [question, fixes.map(({ words }) => words)])).toEqual([
      [
        `${path.join(made.output, 'a.md')}: the words "the words" of the comment "A remark" are not where they were, and the files do not show where the comment goes. Which words is it on?`,
        [
          'The words in "Bee the words text", in "Beta".',
          'The words in "Cee the words end", in "Beta".',
          'None of these. Take the comment out.',
        ],
      ],
    ]);
    const { applied } = await taken(made, open[0]!.fixes[1]!.id);
    expect(await remarksOf(made)).toEqual({ Alpha: [], Beta: [REMARK] });
    expect(applied.isWhole).toBe(true);
  });

  it('writes nothing where nobody picks its place', async () => {
    const made = await filed(comment);
    made.write(path.join(made.output, 'a.md'), '# Alpha\n\nOne here');
    made.write(path.join(made.output, 'b.md'), '# Beta\n\nBee the words text\n\nCee the words end');
    const { applied, lines } = await taken(made);
    expect(await remarksOf(made)).toEqual({ Alpha: [REMARK], Beta: [] });
    expect(applied.isWhole).toBe(false);
    expect(lines.join('\n')).toContain('the comment stays on its words');
  });
});

describe('a comment that the compile keeps', () => {
  it('goes with its words, without the text that the compile wrote for it', async () => {
    const trip = await roundTrip({
      a: { text, comment },
      fixture: {
        compile: (settings) => void (settings.projectSettings.options.removeComments = false),
      },
      change: [
        /\n\nSee the words A remark now[^]*/,
        (found) =>
          found
            .replace('\n\nSee the words A remark now', '')
            .replace('Bee text', 'Bee text\n\nSee the words A remark now'),
      ],
    });
    expect(trip.linked).toEqual([[], [REMARK]]);
    expect(trip.beta).toEqual(['Bee text', '', MOVED]);
    expect(trip.again).toBe(trip.file);
  });
});

describe('a comment whose link runs over two paragraphs', () => {
  const linked = link('scrivcmt://C1', 'the words');
  const more = link('scrivcmt://C1', 'and more');
  const two = `One here${PARA}${PARA}See ${linked}${PARA}${PARA}${more} now`;
  const block = 'See the words\n\nand more now';

  it('keeps its link on both where they go to one item', async () => {
    const trip = await roundTrip({
      a: { text: two, comment },
      change: [
        /\n\nSee the words[^]*/,
        (found) => found.replace(`\n\n${block}`, '').replace('Bee text', `Bee text\n\n${block}`),
      ],
    });
    expect(trip.linked).toEqual([[], ['the wordsand more: A remark']]);
    expect(trip.again).toBe(trip.file);
  });

  it('is a comment in each item where they go to two', async () => {
    const trip = await roundTrip({
      a: { text: two, comment },
      more: [{ id: 'C', title: 'Gamma', text: 'Gee text' }],
      change: [
        /\n\nSee the words[^]*/,
        (found) =>
          found
            .replace(`\n\n${block}`, '')
            .replace('Bee text', 'Bee text\n\nSee the words')
            .replace('Gee text', 'Gee text\n\nand more now'),
      ],
    });
    expect(trip.remarks).toEqual({ Alpha: [], Beta: [REMARK], Gamma: ['and more: A remark'] });
  });
});

/** Uncompiles where Alpha lost the footnote and a new file has `text`. */
async function moved(held: string, spec = footnote) {
  const made = await filed(spec, noted);
  made.write(path.join(made.output, 'a.md'), '# Alpha\n\nOne here');
  made.write(path.join(made.output, 'new.md'), `# New\n\n${held}`);
  const { report } = await taken(made);
  return { remarks: await remarksOf(made), out: report.commentsOut };
}

describe('a linked footnote whose words go to a new file', () => {
  it('takes the words that the file has for it', async () => {
    const { remarks } = await moved('See the words[^fn1] now\n\n[^fn1]: A new remark');
    expect(remarks).toEqual({ Alpha: [], Beta: [], New: ['the words: A new remark'] });
  });

  it('goes out where its marker went', async () => {
    const { remarks, out } = await moved(MOVED);
    expect(remarks).toEqual({ Alpha: [], Beta: [], New: [] });
    expect(out).toEqual([expect.stringContaining('its marker after those words')]);
  });

  it('comes in as a footnote of the text where one of its paragraphs went', async () => {
    const { remarks, out } = await moved('See the words[^fn1] now\n\n[^fn1]: One', {
      ...footnote,
      text: `One${PARA}Two`,
    });
    expect(remarks).toEqual({ Alpha: [], Beta: [], New: [] });
    expect(out).toHaveLength(1);
  });
});

/** Each fix of the first choice that waits. */
async function offered(made: Made) {
  const { open } = await uncompileChanges(await readUncompile(made.given));
  return open[0]!.fixes;
}

describe('a comment whose words can be in something new', () => {
  it('waits, with a new document that can hold them', async () => {
    const made = await filed(comment);
    made.write(path.join(made.output, 'a.md'), '# Alpha\n\nOne here');
    made.write(
      path.join(made.output, 'b.md'),
      '# Beta\n\nBee the words text\n\n# New\n\nCee the words end',
    );
    const fixes = await offered(made);
    expect(fixes.map(({ words }) => words)).toEqual([
      'The words in "Bee the words text", in "Beta".',
      'The words in "Cee the words end", in the new document "New".',
      'None of these. Take the comment out.',
    ]);
    await taken(made, fixes[1]!.id);
    expect(await remarksOf(made)).toEqual({ Alpha: [], Beta: [], New: [REMARK] });
  });

  it('waits, with a new file that can hold them', async () => {
    const made = await filed(comment);
    const file = path.join(made.output, 'new.md');
    made.write(path.join(made.output, 'a.md'), '# Alpha\n\nOne here');
    made.write(file, '# New\n\nBee the words text\n\nCee the words end');
    const fixes = await offered(made);
    expect(fixes.map(({ words }) => words)).toEqual([
      `The words in "Bee the words text", in ${file}.`,
      `The words in "Cee the words end", in ${file}.`,
      'None of these. Take the comment out.',
    ]);
    await taken(made);
    expect(await remarksOf(made)).toEqual({ Alpha: [REMARK], Beta: [] });
  });

  it('goes into a cell of a table in a new file', async () => {
    const made = await filed(comment);
    made.write(path.join(made.output, 'a.md'), '# Alpha\n\nOne here');
    made.write(
      path.join(made.output, 'new.md'),
      '# New\n\n| a | b |\n| --- | --- |\n| See the words now | d |\n',
    );
    await taken(made);
    expect(await remarksOf(made)).toEqual({ Alpha: [], Beta: [], New: [REMARK] });
  });
});

describe('a comment of an item that goes whole', () => {
  const LEFT = `# Beta\n\nBee text\n\n${MOVED}`;

  /** One file, whose section Alpha went and whose commented words went to Beta. */
  async function section(kind: string) {
    const made = await inMemory(
      [
        { id: 'A', title: 'Alpha', text, comment },
        { id: 'B', title: 'Beta', text: 'Bee text' },
      ],
      { format: bare, topLevel: [TRASH] },
    );
    made.write(made.output, LEFT);
    const { open } = await uncompileChanges(await readUncompile(made.given));
    const fix = open.flatMap(({ fixes }) => fixes).find((each) => each.kind === kind)!;
    await taken(made, fix.id);
    const { documents } = await made.model();
    const ids = async (id: string) =>
      (await documents.promises.text(id)).comments.map((each) => each.id);
    return { old: await ids('A'), now: await ids('B') };
  }

  it('is in both places, each with an ID of its own', async () => {
    for (const kind of ['trash', 'exclude']) {
      const { old, now } = await section(kind);
      expect(old).toEqual(['C1']);
      expect(now).toHaveLength(1);
      expect(now).not.toContain('C1');
    }
  });
});

describe('a comment of an item whose heading and text changed in place', () => {
  const change = ['# Alpha\n\nOne here', '# Omega\n\nTwo there'] as const;

  it('stays with either fix', async () => {
    const renamed = await roundTrip({
      a: { text, comment },
      fixes: new Map([[0, 'rename']]),
      change,
    });
    expect(renamed.remarks).toEqual({ Omega: [REMARK], Beta: [] });
    const replaced = await roundTrip({
      a: { text, comment },
      fixture: { topLevel: [TRASH] },
      fixes: new Map([[0, 'replace']]),
      change,
    });
    expect(replaced.remarks).toEqual({ Omega: [REMARK], Beta: [] });
  });
});

/** Bare sections, whose format writes a comment by this template. */
const writes = (template: string) => (format: Scrformat) => {
  bare(format);
  format.footnotesAndComments = {
    ...format.footnotesAndComments,
    comments: {
      annotationPrefix: '',
      annotationSuffix: '',
      convertToHtml: false,
      commentFormat: { use: true, template },
    },
  };
};

describe('what the compile writes for a comment', () => {
  it('goes out with the comment where a person took it out', async () => {
    const trip = await roundTrip({
      a: { text, comment },
      fixture: { compile: kept },
      change: [
        /\n\nSee the words A remark now[^]*/,
        (found) =>
          found
            .replace('\n\nSee the words A remark now', '')
            .replace('Bee text', `Bee text\n\n${MOVED}`),
      ],
    });
    expect(trip.linked).toEqual([[], []]);
    expect(trip.report.commentsOut).toHaveLength(1);
  });

  it('is nothing for a footnote that the compile leaves out', async () => {
    const trip = await roundTrip({
      a: { text, comment: footnote },
      change: [/\n\nSee the words now[^]*/, without(`Bee text\n\n${MOVED}`)],
    });
    expect(trip.linked).toEqual([[], [REMARK]]);
  });

  it('goes with its words from both sides of them', async () => {
    const trip = await roundTrip({
      a: { text, comment },
      fixture: { compile: kept, format: writes('(<$cmt>: <$lnk>!)') },
      change: [
        /\n\nSee \(A remark: the words!\) now[^]*/,
        (found) =>
          found
            .replace('\n\nSee (A remark: the words!) now', '')
            .replace('Bee text', 'Bee text\n\nSee (A remark: the words!) now'),
      ],
    });
    expect(trip.linked).toEqual([[], [REMARK]]);
    expect(trip.beta).toEqual(['Bee text', '', MOVED]);
    expect(trip.again).toBe(trip.file);
  });

  it('stays in the text where a placeholder in it takes a value from the whole compile', async () => {
    const made = await filed(comment, kept, writes('<$lnk> [<$n>]'));
    made.remove(path.join(made.output, 'a.md'));
    const file = '# Beta\n\nBee text\n\nSee the words [1] now';
    made.write(path.join(made.output, 'b.md'), file);
    await taken(made);
    expect(await remarksOf(made)).toEqual({ Beta: [] });
    const { project, documents } = await made.model();
    const { paragraphs, comments } = await documents.promises.text('B');
    expect(comments).toEqual([]);
    expect(paragraphs.map(({ content }) => markupText(content))).toContain('See the words [1] now');
    const trash = project.binder.at(-1)!.children.map(({ id }) => id);
    expect(trash).toEqual(['A']);
    expect((await documents.promises.text('A')).comments.map((each) => commentText(each))).toEqual([
      'A remark',
    ]);
  });

  it('goes out of a new file, where the comment goes with its words', async () => {
    const made = await filed(comment, kept);
    made.write(path.join(made.output, 'a.md'), '# Alpha\n\nOne here');
    made.write(path.join(made.output, 'new.md'), '# New\n\nSee the words A remark now');
    await taken(made);
    expect(await remarksOf(made)).toEqual({ Alpha: [], Beta: [], New: [REMARK] });
    const { project, documents } = await made.model();
    const { id } = project.binder[0]!.children.at(-1)!;
    const { paragraphs } = await documents.promises.text(id);
    expect(paragraphs.map(({ content }) => markupText(content))).toContain(MOVED);
  });
});

describe('a comment beside other changes', () => {
  it('goes into a new file beside a link and a footnote of the file', async () => {
    const made = await filed(comment, noted);
    made.write(path.join(made.output, 'a.md'), '# Alpha\n\nOne here');
    made.write(
      path.join(made.output, 'new.md'),
      `# New\n\nA [site](https://site.test) here\n\n${MOVED}[^fn1]\n\n[^fn1]: Own note`,
    );
    await taken(made);
    expect((await remarksOf(made)).New).toEqual([REMARK]);
    const { project, documents } = await made.model();
    const { id } = project.binder[0]!.children.at(-1)!;
    const { paragraphs } = await documents.promises.text(id);
    const words = JSON.stringify(paragraphs);
    expect(words).toContain('Own note');
    expect(words).toContain('https://site.test');
  });

  it('goes to an item beside one whose title alone changed', async () => {
    const trip = await roundTrip({
      a: { text, comment },
      more: [{ id: 'C', title: 'Gamma', text: 'Gee text' }],
      change: [
        /\n\nSee the words now[^]*/,
        (found) => without(`Bee text\n\n${MOVED}`)(found).replace('# Gamma', '# Delta'),
      ],
    });
    expect(trip.remarks).toEqual({ Alpha: [], Beta: [REMARK], Delta: [] });
  });

  it('goes from an item whose heading and other text changed in place', async () => {
    const trip = await roundTrip({
      a: { text, comment },
      fixes: new Map([[0, 'rename']]),
      change: [/# Alpha[^]*/, () => `# Omega\n\nTwo there\n\n# Beta\n\nBee text\n\n${MOVED}`],
    });
    expect(trip.remarks).toEqual({ Omega: [], Beta: [REMARK] });
  });
});

describe('a comment of an item that goes whole, whose words fit several places', () => {
  const SEVERAL = 'Bee the words text\n\nCee the words end';

  it('waits where its file went, with a place in an item that has no title', async () => {
    const made = await inMemory(
      [
        { id: 'A', title: 'Alpha', text, comment, custom: { targetfile: 'a.md' } },
        { id: 'B', title: '', text: 'Bee text', custom: { targetfile: 'b.md' } },
      ],
      { filed: true, format: bare, topLevel: [TRASH] },
    );
    made.remove(path.join(made.output, 'a.md'));
    made.write(path.join(made.output, 'b.md'), SEVERAL);
    const fixes = await offered(made);
    expect(fixes.map(({ words }) => words)).toEqual([
      'The words in "Bee the words text", in "B".',
      'The words in "Cee the words end", in "B".',
      'None of these. Only the old item keeps the comment.',
    ]);
    await taken(made);
    expect(await remarksOf(made)).toMatchObject({ Alpha: [REMARK] });
  });

  it('waits where its section went', async () => {
    const made = await inMemory(
      [
        { id: 'A', title: 'Alpha', text, comment },
        { id: 'B', title: 'Beta', text: 'Bee text' },
      ],
      { format: bare, topLevel: [TRASH] },
    );
    made.write(made.output, `# Beta\n\n${SEVERAL}`);
    const read = await readUncompile(made.given);
    const [section] = (await uncompileChanges(read)).open;
    const trash = section!.fixes.find(({ kind }) => kind === 'trash')!;
    const { open } = await taken(made, trash.id);
    expect(open.map(({ question }) => question)).toEqual([
      expect.stringContaining('Which words is it on?'),
    ]);
    const { documents } = await made.model();
    const { comments } = await documents.promises.text('A');
    expect(comments.map(({ id }) => id)).toEqual(['C1']);
    expect((await remarksOf(made)).Beta).toEqual([]);
  });
});

describe('an uncompile with no trial of the new files', () => {
  it('takes no comment into one', async () => {
    const made = await filed(comment);
    made.write(path.join(made.output, 'a.md'), '# Alpha\n\nOne here');
    made.write(path.join(made.output, 'new.md'), `# New\n\n${MOVED}`);
    const set = await uncompile((await readUncompile(made.given)).input);
    expect(set.newFiles.map((each) => each.comments)).toEqual([undefined]);
    expect(set.commentsOut).toHaveLength(1);
  });
});

describe('the lines that edits add', () => {
  it('has a line for a paragraph of plain text, and none for an edit that adds no text', () => {
    const at = { item: 'A' };
    const lines = editLines([
      { ...at, edit: { kind: 'insert', at: 0, paragraphs: [{ text: 'Plain' }] } },
      { ...at, edit: { kind: 'comment', id: 'C1' } },
    ]);
    expect(lines.map((line) => line.text)).toEqual(['Plain']);
  });
});

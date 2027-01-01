/** Where a comment goes whose words move, in a second ingest of a folder. */
import { describe, expect, it } from 'vite-plus/test';
import { blank, ingested, put, titledTexts } from '../../test/ingested-folder.ts';
import type { Blank } from '../../test/ingested-folder.ts';
import { itemsOf } from '../../test/ingest-again.ts';
import { commentText, plainDocument } from '../document/document.ts';
import { withCommentLinks } from '../compile/comment-lines.ts';
import { markupText } from '../rtf/markup.ts';
import { textLinks } from '../rtf/text-links.ts';
import { readModel } from '../project/model.ts';
import { openInMemory } from '../project/project.ts';
import { saveProject } from '../project/save.ts';

const TWO = { 'a.md': '# A\n\nOne here\n\nSee the words now\n', 'b.md': '# B\n\nBee text\n' };

/** A comment on words of the last item of `a.md`. */
interface Remark {
  words: string;
  id: string;
  says: string;
  footnote?: boolean;
}

const REMARK: Remark = { words: 'the words', id: 'C1', says: 'A remark' };

/** A project that took some files in, with comments on words of the first. */
async function remarked(
  files: Record<string, string> = TWO,
  remarks: readonly Remark[] = [REMARK],
  design?: Parameters<typeof blank>[1],
): Promise<Blank> {
  const project = await blank(files, design);
  await ingested(project);
  const { id: item } = (await itemsOf(project, 'a.md')).at(-1)!;
  const { project: opened, documents } = await readModel(
    await openInMemory(project.dir, project.files),
  );
  const text = await documents.promises.text(item);
  const lines = text.paragraphs.map(({ content }) => markupText(content));
  const places = remarks.map(({ words, id }) => {
    const line = lines.findIndex((each) => each.includes(words));
    const start = lines[line]!.indexOf(words);
    return { line, start, end: start + words.length, id };
  });
  const comments = remarks.map(({ id, says, footnote = false }) => ({
    id,
    color: [1, 1, 0],
    text: plainDocument(says),
    ...(footnote ? { footnote } : {}),
  }));
  const content = { ...withCommentLinks(text, places), comments };
  await saveProject(opened, { documents: new Map([[item, { content }]]) });
  return project;
}

/** The text of the items of a file, one line for each paragraph. */
async function linesIn(project: Blank, name: string): Promise<string[]> {
  const { documents } = await readModel(await openInMemory(project.dir, project.files));
  const found: string[] = [];
  for (const { id } of await itemsOf(project, name)) {
    const { paragraphs } = await documents.promises.text(id);
    found.push(...paragraphs.map(({ content }) => markupText(content)));
  }
  return found;
}

/** Each comment of the items of a file, with the words that link to it. */
async function remarksIn(project: Blank, name: string): Promise<string[]> {
  const { documents } = await readModel(await openInMemory(project.dir, project.files));
  const found: string[] = [];
  for (const { id } of await itemsOf(project, name)) {
    const { paragraphs, comments } = await documents.promises.text(id);
    const words = paragraphs.flatMap(({ content }) =>
      textLinks(content).map(({ start, end }) => markupText(content).slice(start, end)),
    );
    found.push(...comments.map((each) => `${words.join()}: ${commentText(each)}`));
  }
  return found;
}

describe('a comment whose words move, in a second ingest', () => {
  it('goes to the item of another file', async () => {
    const project = await remarked();
    await put(project, {
      'a.md': '# A\n\nOne here\n',
      'b.md': '# B\n\nBee text\n\nSee the words now\n',
    });
    const { result } = await ingested(project);
    expect(await remarksIn(project, 'a.md')).toEqual([]);
    expect(await remarksIn(project, 'b.md')).toEqual(['the words: A remark']);
    expect(result.commentsMoved).toEqual([
      'a.md: the comment "A remark" on the words "the words" goes to "See the words now" in "b", in b.md.',
    ]);
  });

  it('goes into the item of a new file', async () => {
    const project = await remarked();
    await put(project, {
      'a.md': '# A\n\nOne here\n',
      'c.md': '# C\n\nSee the words now\n',
    });
    await ingested(project);
    expect(await remarksIn(project, 'a.md')).toEqual([]);
    expect(await remarksIn(project, 'c.md')).toEqual(['the words: A remark']);
  });

  it('goes out where no file has its words, and the result gives its whole text', async () => {
    const project = await remarked();
    await put(project, { 'a.md': '# A\n\nOne here\n' });
    const { result } = await ingested(project);
    expect(await remarksIn(project, 'a.md')).toEqual([]);
    expect(result.linksOut).toEqual([
      'a.md: the comment "A remark" on the words "the words" goes out of the project, since no compiled file has the words.',
    ]);
  });

  it('stays where its words fit several places', async () => {
    const project = await remarked();
    await put(project, {
      'a.md': '# A\n\nOne here\n',
      'b.md': '# B\n\nBee the words text\n\nCee the words end\n',
    });
    const { result } = await ingested(project);
    expect(await remarksIn(project, 'a.md')).toEqual(['the words: A remark']);
    expect(await remarksIn(project, 'b.md')).toEqual([]);
    expect(result.leftOut.join('\n')).toContain('the comment stays on its words');
  });
  it('goes with another one of its paragraph, each on its words', async () => {
    const paragraph = 'See red and blue now or green then';
    const words = ['red', 'blue', 'green'];
    const remarks = words.map((each, at) => ({ words: each, id: `C${at}`, says: `On ${each}` }));
    for (const footnote of [false, true]) {
      const project = await remarked(
        { 'a.md': `# A\n\nOne here\n\n${paragraph}\n`, 'b.md': '# B\n\nBee text\n' },
        remarks.map((each) => ({ ...each, footnote })),
      );
      const marked = footnote
        ? 'See red[^1] and blue[^2] now or green[^3] then\n\n[^1]: On red\n\n[^2]: On blue\n\n[^3]: On green'
        : paragraph;
      await put(project, { 'a.md': '# A\n\nOne here\n', 'c.md': `# C\n\n${marked}\n` });
      await ingested(project);
      expect(await linesIn(project, 'c.md')).toContain(paragraph);
      const { documents } = await readModel(await openInMemory(project.dir, project.files));
      const { id } = (await itemsOf(project, 'c.md')).at(-1)!;
      const { paragraphs, comments } = await documents.promises.text(id);
      const linked = paragraphs.flatMap(({ content }) =>
        textLinks(content).map(({ start, end }) => markupText(content).slice(start, end)),
      );
      expect(linked).toEqual(words);
      expect(comments.map((each) => commentText(each))).toEqual(remarks.map(({ says }) => says));
    }
  });

  it('waits where its one place has no same word beside it', async () => {
    const project = await remarked(
      { 'a.md': '# A\n\nOne here\n\nCheck the date\n', 'b.md': '# B\n\nBee text\n' },
      [{ words: 'the', id: 'C1', says: 'Which?' }],
    );
    await put(project, {
      'a.md': '# A\n\nOne here\n',
      'b.md': '# B\n\nBee text\n\nOpen the door\n',
    });
    const { result } = await ingested(project);
    expect(await remarksIn(project, 'a.md')).toEqual(['the: Which?']);
    expect(await remarksIn(project, 'b.md')).toEqual([]);
    expect(result.leftOut).toHaveLength(2);
  });

  it('keeps both files as they are where the file with its footnote stays out', async () => {
    const project = await remarked(TWO, [{ ...REMARK, footnote: true }]);
    await put(project, {
      'a.md': '# A\n\nOne here\n',
      'b.md': '# B\n\nBee text\n\nSee the words[^n] now\n\n[^n]: A remark\n',
    });
    const { result } = await ingested(project);
    expect(await remarksIn(project, 'a.md')).toEqual(['the words: A remark']);
    expect(await linesIn(project, 'a.md')).toContain('See the words now');
    expect(await linesIn(project, 'b.md')).not.toContain('See the words now');
    expect(result.leftOut.join('\n')).toContain('a.md:');
    expect(result.leftOut.join('\n')).toContain('b.md: its changes stay out');
  });
});

describe('a comment that moves between two files, where one stays out', () => {
  // The project takes no new text into an item that holds front matter alone.
  const FRONT = '---\nkind: note\n---\n';

  it('stays with its words, and the other file stays out too', async () => {
    const project = await remarked({ ...TWO, 'b.md': FRONT });
    await put(project, {
      'a.md': '# A\n\nOne here\n',
      'b.md': `${FRONT}\nSee the words now\n`,
    });
    const { result } = await ingested(project);
    expect(await remarksIn(project, 'a.md')).toEqual(['the words: A remark']);
    expect(await linesIn(project, 'a.md')).toContain('See the words now');
    expect(result.commentsMoved).toEqual([]);
    expect(result.leftOut).toContain(
      'a.md: its changes stay out, since the comment "A remark" goes with its words from a.md to b.md, and the changes of b.md stay out.',
    );
  });

  it('stays with its words where they went into a new file, which comes in without it', async () => {
    // Where a layout writes titles, an item holds the front matter alone.
    const front = `${FRONT}\n${TWO['a.md']}`;
    const project = await remarked({ ...TWO, 'a.md': front }, [REMARK], titledTexts);
    await put(project, {
      'a.md': `${FRONT}\nStray text\n\n# A\n\nOne here\n`,
      'c.md': '# C\n\nSee the words now\n',
    });
    const { result } = await ingested(project);
    expect(await remarksIn(project, 'a.md')).toContain('the words: A remark');
    expect(await remarksIn(project, 'c.md')).toEqual([]);
    expect(await linesIn(project, 'c.md')).toContain('See the words now');
    expect(result.leftOut).toContain(
      'c.md: it comes in without the comment "A remark", which stays in a.md, since the changes of a.md stay out.',
    );
  });
});

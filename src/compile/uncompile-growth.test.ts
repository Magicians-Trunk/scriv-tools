/** How much an uncompile reads as its project grows, by counts: no clock says it. */
import { beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import type * as Markdown from 'mdast-util-from-markdown';
import { layouts, mmd, titled, withTargetFile } from '../../test/compile-project.ts';
import { fixtureProject } from '../../test/fixture.ts';
import { footnote } from '../../test/rtf-builder.ts';
import type { CompileXml } from './compile-xml.ts';
import { TARGET_FILE_FIELD } from './target-file.ts';
import { SECTIONED_FROM } from '../markdown/sectioned-tree.ts';
import { readModel } from '../project/model.ts';
import type { Mark } from '../rtf/bound-marks.ts';
import { BoundText } from '../rtf/bound-text.ts';
import { compiledChanges } from './compiled-changes.ts';
import type * as CompileFiles from './compile-files.ts';
import { compiledFiles } from './recompile.ts';
import { compileModel } from './compile.ts';
import type { Scrformat } from './scrformat.ts';
import { stylesBackOf } from './styles-back.ts';
import { uncompile } from './uncompile.ts';

/** How many characters the parser of Markdown read. */
const parsed = vi.hoisted(() => ({ characters: 0 }));

vi.mock('mdast-util-from-markdown', async (importOriginal) => {
  const real = await importOriginal<typeof Markdown>();
  return {
    ...real,
    fromMarkdown: (text: string, options: Markdown.Options) => {
      parsed.characters += text.length;
      return real.fromMarkdown(text, options);
    },
  };
});

/** How many files the compiles to many files wrote. */
const written = vi.hoisted(() => ({ files: 0 }));

vi.mock('./compile-files.ts', async (importOriginal) => {
  const real = await importOriginal<typeof CompileFiles>();
  return {
    ...real,
    markedFiles: async (...asked: Parameters<typeof real.markedFiles>) => {
      const files = await real.markedFiles(...asked);
      written.files += files.length;
      return files;
    },
  };
});

const SMALL = 40;
const LARGE = 2 * SMALL;

/** Fewer, where each item has a file of its own: the count of files grows the same at any size. */
const FEW_FILES = 10;

/** The most Markdown for twice the size: a linear growth gives 2, and one with the square up to 4. */
const TWICE = 2.2;

/** The most looks at marks for twice the size, since a search by place takes one step more. */
const TWICE_AND_A_STEP = 2.4;

/**
 * The most Markdown read, in lengths of the file, where every second item of a file of long items
 * changes. It stays below this at the sizes tested. With the larger, one more read of the whole file
 * for each change goes past it.
 */
const FILE_LENGTHS = 6;

/** The words of a short item. */
const FEW_WORDS = 'and some more words '.repeat(20);

/** A long word, since each word costs time to read. */
const LONG_WORD = 'word'.repeat(1024);

/** Words long enough together to be read in sections. */
const LONG_WORDS = `${LONG_WORD} `.repeat(Math.ceil(SECTIONED_FROM / LONG_WORD.length));

/** Titled sections, with no metadata. */
function bare(format: Scrformat) {
  titled(false)(format);
  const { textSection } = layouts(format);
  delete textSection.prefix;
  delete textSection.suffix;
  mmd(format).metadata = [];
}

/** A project of some items, each with words that no other item and no project of another name has. */
async function projectOf(count: number, name: string, words = FEW_WORDS) {
  const items = Array.from({ length: count }, (_, at) => ({
    id: `I${at}`,
    title: `${name} ${at}`,
    text: `Start of ${name} ${at} ${words}end${at}`,
  }));
  return await readModel(await fixtureProject({ format: bare, items }));
}

/** What an uncompile reads of an edit in one item of each `each`, whose items hold these `words`. */
async function reads(count: number, name: string, { each = 10, words = FEW_WORDS } = {}) {
  const committed = await projectOf(count, name, words);
  const read = new Map<string, number>();
  const { promises } = committed.documents;
  const counted = {
    ...committed,
    documents: {
      promises: {
        ...promises,
        text: async (...asked: Parameters<typeof promises.text>) => {
          read.set(asked.join('/'), (read.get(asked.join('/')) ?? 0) + 1);
          return await promises.text(...asked);
        },
      },
    },
  };
  const edited = (await compileModel(committed)).replaceAll(/end(\d+)\b/g, (end, at: string) =>
    Number(at) % each === 0 ? `other${at}` : end,
  );
  parsed.characters = 0;
  const set = await uncompile({
    committed: counted,
    project: await projectOf(count, name, words),
    output: 'out.md',
    read: async () => edited,
  });
  expect(set.items).toHaveLength(count / each);
  return {
    most: Math.max(...read.values()),
    characters: parsed.characters,
    length: edited.length,
  };
}

/** Changes a word of a file's text. */
const WORD = (text: string) => text.replace(/end(\d+)/, 'other$1');

/** The compile writes the footnotes. */
function withFootnotes({ projectSettings }: CompileXml): void {
  projectSettings.options.removeFootnotes = false;
}

/** A project where each of some items compiles to a file of its own. */
async function filedProject(count: number, name: string, tail: string) {
  const items = Array.from({ length: count }, (_, at) => ({
    id: `I${at}`,
    title: `${name} ${at}`,
    text: `Start of ${name} ${at} end${at}${tail}`,
    custom: { targetfile: `f${at}.md` },
  }));
  const options = { format: bare, items, scrivx: withTargetFile, compile: withFootnotes };
  return await readModel(await fixtureProject(options));
}

/** How many files the compiles of an uncompile write, where every file has a change. */
async function filesWritten(
  count: number,
  name: string,
  edit: (text: string) => string,
  tail = '',
): Promise<number> {
  const committed = await filedProject(count, name, tail);
  const files = new Map(
    (await compiledFiles(committed, 'docs', TARGET_FILE_FIELD, {})).map(
      (file) => [file.name, edit(file.marked.text)] as const,
    ),
  );
  written.files = 0;
  const set = await uncompile({
    committed,
    project: await filedProject(count, name, tail),
    output: 'docs',
    read: async (file) => files.get(file),
  });
  expect(set.items.length + set.documents.length).toBe(count);
  return written.files;
}

/** How many times a comparison of a compiled file with a changed copy looks at where a mark is. */
async function markLooks(count: number): Promise<number> {
  const model = await projectOf(count, 'marked');
  const [file] = await compiledFiles(model, 'out.md', undefined, {});
  const { text, marks } = file!.marked;
  let looks = 0;
  const counted = marks.map(
    (mark): Mark =>
      new Proxy(mark, {
        get: (held, key) => {
          looks += key === 'start' ? 1 : 0;
          return Reflect.get(held, key) as unknown;
        },
      }),
  );
  const changed = text.replaceAll(/end(\d*0)\b/g, 'other$1');
  const changes = compiledChanges(
    new BoundText(text, counted),
    changed,
    {},
    await stylesBackOf(model),
  );
  expect(changes).toHaveLength(count / 10);
  return looks;
}

describe('uncompile, as the project grows', () => {
  let fewItems: Awaited<ReturnType<typeof reads>>;
  beforeAll(async () => {
    fewItems = await reads(SMALL, 'small');
  });

  it('reads each document of the committed project once', () => {
    expect(fewItems.most).toBe(1);
  });

  it('reads as much Markdown again for twice the items and twice the edits, not four times', async () => {
    const large = await reads(LARGE, 'large');
    expect(large.characters / fewItems.characters).toBeLessThan(TWICE);
  });

  it('has items long enough to be read in sections', async () => {
    const { documents } = await projectOf(1, 'one', LONG_WORDS);
    const { source } = await documents.promises.text('I0');
    expect(source.length).toBeGreaterThan(SECTIONED_FROM);
  });

  it.each([2, 4])(
    'reads the file a few times at most where %i items are each long enough to be read in sections',
    async (count) => {
      const long = { each: 2, words: LONG_WORDS };
      const { characters, length } = await reads(count, `long of ${count}`, long);
      expect(characters / length).toBeLessThan(FILE_LENGTHS);
    },
  );

  it('looks at twice the marks for twice the items', async () => {
    const small = await markLooks(SMALL);
    const large = await markLooks(LARGE);
    expect(large / small).toBeLessThan(TWICE_AND_A_STEP);
  });

  it.each([
    ['a word', WORD],
    ['a paragraph', (text: string) => `${text}\nA new paragraph.\n`],
    ['a title', (text: string) => text.replace('# ', '# New ')],
    ['a section', (text: string) => `${text}\n# Another of ${text.slice(2, 12)}\n\nWords.\n`],
    ['a word of a file with a footnote', WORD, footnote('A note.')],
  ])(
    'writes twice the files for twice the files with %s that changed',
    async (name, edit, tail = '') => {
      const small = await filesWritten(FEW_FILES, `small ${name}`, edit, tail);
      const large = await filesWritten(2 * FEW_FILES, `large ${name}`, edit, tail);
      expect(large / small).toBeLessThan(TWICE);
    },
  );
});

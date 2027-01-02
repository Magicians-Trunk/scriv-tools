/** What a new paragraph compiles to beside text that something else sets apart, by each import. */
import { describe, expect, it } from 'vite-plus/test';
import { formsOf, made, save } from '../../test/editable-project.ts';
import { again, itemsOf } from '../../test/ingest-again.ts';
import { blank, compiled, ingested, inOwnStyle } from '../../test/ingested-folder.ts';
import type { Blank } from '../../test/ingested-folder.ts';
import { uncompiled } from '../../test/uncompiled-again.ts';
import { plainText } from '../compare/text-compare.ts';
import { readForEditing } from '../edit/editable.ts';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import { openInMemory } from '../project/project.ts';

const FILE = 'a.mdx';
const NEW: WrittenParagraph = { text: [{ text: 'New words.' }] };
const POINTS = 'Some points:\n- one\n- two\n';
/** The compile writes an empty line before each list. */
const APART = 'Some points:\n\n- one\n- two\n';
const IMPORT = "import A from './a'";

/** A project that took a file in. */
async function taken(text: string): Promise<Blank> {
  const project = await inOwnStyle({ [FILE]: text });
  await ingested(project);
  return project;
}

/** The forms of the first item of the file, as the project's files read now. */
async function itemOf(project: Blank) {
  const { id } = (await itemsOf(project, FILE))[0]!;
  const model = await readForEditing(await openInMemory(project.dir, project.files));
  return { id, model, forms: await formsOf(model, [id]) };
}

/** Changes the item's paragraphs by the structured import, and gives the compiled file. */
async function structured(project: Blank, change: (paragraphs: WrittenParagraph[]) => void) {
  const { id, model, forms } = await itemOf(project);
  const paragraphs = structuredClone(forms.structured[0]!.paragraphs);
  change(paragraphs);
  await save(model, made(await forms.paragraphEdits([{ item: id, paragraphs }])));
  return (await compiled(project))[FILE];
}

/** Changes the item by the Markdown import, and gives the compiled file. */
async function markdown(project: Blank, was: string, now: string) {
  const { model, forms } = await itemOf(project);
  expect(forms.markdown).toContain(was);
  await save(model, made(await forms.markdownEdits(forms.markdown.replace(was, now))));
  return (await compiled(project))[FILE];
}

/** Puts paragraphs right after the one with these words. */
const after =
  (words: string, ...added: WrittenParagraph[]) =>
  (paragraphs: WrittenParagraph[]) => {
    const at = paragraphs.findIndex(({ text }) => plainText(text) === words);
    expect(at).toBeGreaterThanOrEqual(0);
    paragraphs.splice(at + 1, 0, ...added);
  };

/** Each place: the file, the words above the new paragraph, and the file with it. */
const PLACES: [place: string, file: string, above: string, now: string][] = [
  [
    'under text right above a list',
    POINTS,
    'Some points:',
    'Some points:\n\nNew words.\n\n- one\n- two\n',
  ],
  [
    'under text right above a list, between other text',
    `Before.\n\nMore.\n\n${POINTS}\nAfter.\n`,
    'Some points:',
    'Before.\n\nMore.\n\nSome points:\n\nNew words.\n\n- one\n- two\n\nAfter.\n',
  ],
  [
    'under an import line',
    `${IMPORT}\n\nSome words.\n`,
    IMPORT,
    `${IMPORT}\n\nNew words.\n\nSome words.\n`,
  ],
  [
    'under an export line',
    'export const a = 1\n\nSome words.\n',
    'export const a = 1',
    'export const a = 1\n\nNew words.\n\nSome words.\n',
  ],
  [
    'between two import lines',
    `${IMPORT}\n\nimport B from './b'\n`,
    IMPORT,
    `${IMPORT}\n\nNew words.\n\nimport B from './b'\n`,
  ],
  [
    'under an import line above a list',
    `${IMPORT}\n\n- one\n`,
    IMPORT,
    `${IMPORT}\n\nNew words.\n\n- one\n`,
  ],
];

describe('a new paragraph', () => {
  it.each(PLACES)('stays its own by the structured import: %s', async (_, file, above, now) => {
    expect(await structured(await taken(file), after(above, NEW))).toBe(now);
  });

  it.each(PLACES)('stays its own by the Markdown import: %s', async (_, file, above, now) => {
    const text = await markdown(await taken(file), above, `${above}\n\nNew words.`);
    expect(text).toBe(now);
  });

  it.each([
    ['one', [NEW], 'New words.'],
    ['two', [NEW, { text: [{ text: 'More.' }] }], 'New words.\n\nMore.'],
  ])('stays its own once the empty paragraph below it goes: %s', async (_, added, words) => {
    const project = await taken(`${IMPORT}\n\nSome words.\n`);
    await structured(project, after(IMPORT, ...added));
    const text = await structured(project, (paragraphs) => {
      const at = paragraphs.findIndex((each) => plainText(each.text) === '');
      expect(at).toBe(added.length + 1);
      paragraphs.splice(at, 1);
    });
    expect(text).toBe(`${IMPORT}\n\n${words}\n\nSome words.\n`);
  });

  it('stays its own between an import line and a heading, in a blank project', async () => {
    const project = await blank({ [FILE]: `${IMPORT}\n\n# T\n\nWords.\n` });
    await ingested(project);
    expect(await structured(project, after(IMPORT, NEW))).toMatch(`${IMPORT}\n\nNew words.\n\n`);
  });

  it('has one empty line under it between two quotes', async () => {
    const text = await structured(await taken('> one\n\n> two\n\nAfter.\n'), after('one', NEW));
    expect(text).toBe('> one\n\nNew words.\n\n> two\n\nAfter.\n');
  });

  it('stays its own at the end of a file of one import', async () => {
    const text = await structured(await taken(`${IMPORT}\n`), after(IMPORT, NEW));
    expect(text?.trimEnd()).toBe(`${IMPORT}\n\nNew words.`);
  });

  it('stays its own over the text right above a list', async () => {
    const text = await structured(await taken(POINTS), (paragraphs) => {
      paragraphs.unshift(NEW);
    });
    expect(text).toBe(`New words.\n\n${APART}`);
  });

  it('stays its own beside other new ones', async () => {
    const two = after('Some points:', NEW, { text: [{ text: 'More.' }] });
    expect(await structured(await taken(POINTS), two)).toBe(
      'Some points:\n\nNew words.\n\nMore.\n\n- one\n- two\n',
    );
  });

  it('stays its own where its words come after it does', async () => {
    const project = await taken(POINTS);
    await structured(project, after('Some points:', { text: [] }));
    const text = await structured(project, (paragraphs) => {
      paragraphs[1]!.text = NEW.text;
    });
    expect(text).toBe('Some points:\n\nNew words.\n\n- one\n- two\n');
  });

  it('leaves the file as it was once it goes', async () => {
    const project = await taken(POINTS);
    const was = (await itemOf(project)).forms.structured[0]!.paragraphs;
    await structured(project, after('Some points:', NEW));
    const text = await structured(project, (paragraphs) => {
      paragraphs.splice(1, 1);
    });
    expect(text).toBe(APART);
    expect((await itemOf(project)).forms.structured[0]!.paragraphs).toEqual(was);
  });

  it.each(PLACES)('leaves the file as it was once its words go: %s', async (_, file, above) => {
    const project = await taken(file);
    await structured(project, after(above, { text: [] }));
    const was = (await itemOf(project)).forms.structured[0]!.paragraphs;
    const words = (text: WrittenParagraph['text']) => (paragraphs: WrittenParagraph[]) => {
      const at = paragraphs.findIndex((each) => plainText(each.text) === above) + 1;
      const { spaceBefore: _before, spaceAfter: _after, ...bare } = paragraphs[at]!;
      paragraphs[at] = { ...bare, text };
    };
    const empty = (await compiled(project))[FILE];
    expect(await structured(project, words(NEW.text))).not.toBe(empty);
    expect(await structured(project, words([]))).toBe(empty);
    expect((await itemOf(project)).forms.structured[0]!.paragraphs).toEqual(was);
  });

  it('leaves the file as it was once words typed in its empty paragraph go', async () => {
    const file = `${IMPORT}\n\n- one\n`;
    const project = await taken(file);
    await structured(project, (paragraphs) => {
      paragraphs[1]!.text = NEW.text;
    });
    const text = await structured(project, (paragraphs) => {
      paragraphs[1] = { text: [] };
    });
    expect(text).toBe(file);
  });

  it('takes the space that the form asks where it fills an empty paragraph', async () => {
    const project = await taken(`${IMPORT}\n\n- one\n`);
    const text = await structured(project, (paragraphs) => {
      paragraphs[1] = { ...NEW, spaceBefore: 0, spaceAfter: null };
    });
    expect(text).toBe(`${IMPORT}\nNew words.\n\n- one\n`);
  });

  it('changes no paragraph beside it', async () => {
    const project = await taken(`${IMPORT}\n\nWords.\n\n${POINTS}`);
    const was = (await itemOf(project)).forms.structured[0]!.paragraphs;
    await structured(project, after(IMPORT, NEW));
    await structured(project, after('Some points:', NEW));
    const now = (await itemOf(project)).forms.structured[0]!.paragraphs;
    expect(now.filter(({ text }) => plainText(text) !== 'New words.')).toEqual(was);
  });
});

const COMMANDS = [
  { command: 'item ingest', run: again },
  { command: 'project uncompile', run: uncompiled },
];

describe.each(COMMANDS)('a new paragraph in a file, by $command', ({ run }) => {
  it.each(PLACES)('comes in, and goes again: %s', async (_, file, __, now) => {
    const project = await taken(file);
    const was = (await compiled(project))[FILE];
    const came = await run(project, { [FILE]: now });
    expect(came).toMatchObject({ leftOut: [], files: { [FILE]: now } });
    expect(await run(project)).toMatchObject({ leftOut: [], changedItems: 0 });
    const went = await run(project, { [FILE]: was! });
    expect(went).toMatchObject({ leftOut: [], files: { [FILE]: was } });
  });
});

describe('beside text right above a list', () => {
  it('a new point goes in the list', async () => {
    const text = await markdown(await taken(POINTS), '* one', '* new\n* one');
    expect(text).toBe('Some points:\n\n- new\n- one\n- two\n');
  });

  it('new code goes in right under it', async () => {
    const now = 'Some points:\n```js\nx\n```';
    const code = '```js\ny\n```\n';
    const text = await markdown(await taken(`${POINTS}\n${code}`), 'Some points:', now);
    expect(text).toBe(`${now}\n\n- one\n- two\n\n${code}`);
  });
});

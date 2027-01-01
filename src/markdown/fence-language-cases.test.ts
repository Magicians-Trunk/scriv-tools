import { describe, expect, it } from 'vite-plus/test';
import {
  compiled,
  FENCED_TS,
  fencedBy,
  markdownOf,
  opened,
  project,
  refusalOf,
  saved,
} from '../../test/fence-languages-project.ts';
import { heldFixture } from '../../test/held-fixture.ts';
import { readForEditing } from '../edit/editable.ts';
import { stockCodeBlock } from '../project/blank/blank-styles.ts';
import { randomIds } from '../project/project-ids.ts';
import { findItem, indexBinder, openInMemory } from '../project/project.ts';
import { listFormats } from '../compile/compile-format.ts';
import { readFormatDesign } from '../compile/format-design.ts';
import { addProjectStyle } from '../compile/format-manage.ts';
import { saveProject } from '../project/save.ts';
import { exportItems } from './item-forms.ts';
import { importItems } from './item-imports.ts';
import { styleRoles } from './style-mapping.ts';
import { styleLanguage } from './fence-languages.ts';

describe("a code fence's language", () => {
  it('may hold the letters A-Z and a-z, the digits 0-9, and + - _ . #', async () => {
    const fixture = project(fencedBy('```\n', '\n```\n'));
    await saved(
      fixture,
      '```c#\nint x;\n```\n\n```c++\nint y;\n```\n\n```Objective-C_2.0\nid z;\n```\n',
    );
    const names = (await readForEditing(await opened(fixture))).project.styles.map(
      ({ name }) => name,
    );
    expect(names).toEqual(
      expect.arrayContaining(['Code Block c#', 'Code Block c++', 'Code Block Objective-C_2.0']),
    );
  });

  it.each(['a@b!c@', 'py\u0663\u0664', 'Ünïcafe\u0301', 'ts title="x"', 'rust,ignore'])(
    'goes in the first line of the block where the fence says more: %s',
    async (words) => {
      const fixture = project(fencedBy('```\n', '\n```\n'));
      const markdown = `\`\`\`${words}\nx\n\n  y\n\`\`\`\n`;
      await saved(fixture, markdown);
      const names = (await opened(fixture)).styles.map(({ name }) => name);
      expect(names).toEqual(expect.arrayContaining(['Code Block with Fence Line', 'Fence Line']));
      expect(names).not.toContain(`Code Block ${words}`);
      expect(await compiled(fixture)).toContain(markdown);
      expect(await markdownOf(fixture)).toBe(markdown);
    },
  );

  it('goes in no first line where the project has a style of that name for other text', async () => {
    const fixture = project(fencedBy('```\n', '\n```\n'));
    const model = await readForEditing(await opened(fixture));
    addProjectStyle(model.project, 'Code Block with Fence Line', 'Para');
    await saveProject(model.project, {});
    expect((await refusalOf(fixture, '```js x\ny\n```\n')).problems).toEqual([
      expect.stringContaining(
        'Its code fence is tagged "js x", and the project\'s "Code Block with Fence Line" style is not one for code in it.',
      ),
    ]);
  });

  it('is refused twice in a row with words after it, which would compile as one fence', async () => {
    const fixture = project(fencedBy('```\n', '\n```\n'));
    expect((await refusalOf(fixture, '```js x\na\n```\n\n```js y\nb\n```\n')).problems).toEqual([
      expect.stringContaining('Two of its code fences with words after their language come one'),
    ]);
  });

  it("is read from a style's name only where the name holds one", () => {
    const roles = styleRoles({ styles: [] });
    expect(styleLanguage('Code Block c#', roles)).toBe('c#');
    expect(styleLanguage('Code Block ts', roles)).toBe('ts');
    expect(styleLanguage('Code Block Ünïcode2', roles)).toBeUndefined();
    expect(styleLanguage('Code Block cafe\u0301', roles)).toBeUndefined();
    expect(styleLanguage('Code Block py\u0663', roles)).toBeUndefined();
    expect(styleLanguage('Code Block py3', roles)).toBe('py3');
    expect(styleLanguage('Code Block a/b', roles)).toBeUndefined();
    expect(styleLanguage('Code Block ', roles)).toBeUndefined();
    expect(styleLanguage('Code Span', roles)).toBeUndefined();
  });
});

/** The check-editor fixture, read once for the file, which Scrivener's own Code Block is in. */
const CHECK_EDITOR = heldFixture('check-editor.scriv');

describe('a format whose Code Block has no fence on a line of its own', () => {
  it('refuses a language, naming the format, and changes nothing', async () => {
    const fixture = project(fencedBy('```text\n', '\n```'));
    const before = (await readForEditing(await opened(fixture))).project.styles;
    expect(await refusalOf(fixture)).toEqual({
      edits: [],
      problems: [
        'A [A].md: The compile format "Fixture Format" writes no fence on a line of its own before its "Code Block" for a language to follow: take the language off the fence to import its code without it.',
      ],
      added: [],
      renames: [],
    });
    expect((await readForEditing(await opened(fixture))).project.styles).toEqual(before);
  });

  it('refuses a fence with no line break after it, saying what to change in the prefix', async () => {
    const fixture = project(fencedBy('~~~', '\n~~~'));
    expect((await refusalOf(fixture, '~~~ts\nlet x;\n~~~\n')).problems).toEqual([
      'A [A].md: The compile format "Fixture Format": its "Code Block" prefix has no line break after the fence, so no language can follow it. In the compile format, add a line break after ~~~ in the "Code Block" style\'s prefix.',
    ]);
  });

  it("refuses a language in the Code Block of Scrivener's own format, as the fixture has it", async () => {
    const editor = await openInMemory(CHECK_EDITOR.dir, CHECK_EDITOR.held());
    const item = findItem(indexBinder(editor.binder), '08A18D14-370A-4182-87D3-961C10E1F631');
    const form = { roles: styleRoles(editor) };
    const { markdown } = await exportItems(await readForEditing(editor), [item], form);
    // The code goes first among the item's own words, after the comment that names it.
    const content = markdown.replace('\n', `\n\n${FENCED_TS}\n`);
    const taken = await importItems(
      await readForEditing(editor),
      [item],
      { file: 'A.md', content },
      form,
    );
    expect(taken.refused).toEqual([
      {
        item: item.id,
        reason:
          'The compile format "CHECK Copy": its "Code Block" prefix has no line break after the fence, so no language can follow it. In the compile format, add a line break after ``` in the "Code Block" style\'s prefix, and one before ``` in its suffix.',
      },
    ]);
  });
});

/** A project with no Code Block style, whose format fences its Code Block. */
async function noCodeBlock() {
  const fixture = project(fencedBy('```\n', '\n```\n'));
  const model = await readForEditing(await opened(fixture));
  model.project.styles = model.project.styles.filter(({ name }) => name !== 'Code Block');
  return { fixture, model };
}

/** Scrivener's own Code Block, but its ID. */
function stock() {
  const { id: _id, next: _next, ...look } = stockCodeBlock(randomIds);
  return look;
}

describe('a project with no Code Block style', () => {
  it("gets one with Scrivener's look, and the language's style after it with the same look", async () => {
    const { fixture, model } = await noCodeBlock();
    await saved(fixture, FENCED_TS, model);
    const { styles } = (await readForEditing(await opened(fixture))).project;
    const code = styles.find(({ name }) => name === 'Code Block')!;
    const made = styles.find(({ name }) => name === 'Code Block ts')!;
    expect(code).toEqual({ ...stock(), id: code.id, next: code.id });
    expect(made).toEqual({ ...stock(), name: 'Code Block ts', id: made.id, next: made.id });
    expect(styles.indexOf(made)).toBe(styles.indexOf(code) + 1);
    expect(await markdownOf(fixture)).toBe(FENCED_TS);
    expect(await compiled(fixture)).toContain(FENCED_TS);
  });

  it("gives code with no language Scrivener's look too, beside one in a language", async () => {
    const { fixture, model } = await noCodeBlock();
    const markdown = '```\nplain\n```\n\n```ts\nlet x;\n```\n';
    await saved(fixture, markdown, model);
    const code = (await readForEditing(await opened(fixture))).project.styles.find(
      ({ name }) => name === 'Code Block',
    )!;
    expect(code).toEqual({ ...stock(), id: code.id, next: code.id });
    expect(await markdownOf(fixture)).toBe(markdown);
  });
});

describe('a format whose Code Block is both fenced and a tab indent', () => {
  it("gives a language's style the fence and the language, but no tab", async () => {
    const fixture = project((style) => {
      style.prefix = '```\n';
      style.suffix = '\n```';
    });
    await saved(fixture, `\`\`\`\nplain\n\`\`\`\n\n${FENCED_TS}`);
    const design = readFormatDesign(
      (await listFormats((await readForEditing(await opened(fixture))).project))[0]!,
    );
    const plain = design.styles.find(({ name }) => name === 'Code Block')!;
    const fenced = design.styles.find(({ name }) => name === 'Code Block ts')!;
    expect(plain).toMatchObject({ id: 'F-CODEBLOCK', prefix: '```\n', suffix: '\n```' });
    expect(design.codeBlockStyle).toBe(plain.id);
    expect(fenced).toEqual({ ...plain, id: fenced.id, name: 'Code Block ts', prefix: '```ts\n' });
    const text = await compiled(fixture);
    expect(text).toContain('\n```ts\nlet x;\n```');
    expect(text).not.toContain('\t```ts');
    expect(text).not.toContain('\tlet x;');
  });
});

describe('code fences one right after the other', () => {
  it('are refused in one language, which would compile as one fence, and change nothing', async () => {
    const fixture = project(fencedBy('```\n', '\n```\n'));
    expect(
      (await refusalOf(fixture, '```ts\nlet x;\n```\n\n```ts\nlet y;\n```\n')).problems,
    ).toEqual([
      'A [A].md: Two of its code fences tagged "ts" come one right after the other. A project keeps their lines in one style, so they would compile as one fence. Join them into one, or put a paragraph between them.',
    ]);
    expect(
      (await readForEditing(await opened(fixture))).project.styles.map(({ name }) => name),
    ).not.toContain('Code Block ts');
    expect(await markdownOf(fixture)).toBe('old\n');
  });

  it('are refused with no language on either', async () => {
    const fixture = project(fencedBy('```\n', '\n```\n'));
    expect((await refusalOf(fixture, '```\nx\n```\n```\ny\n```\n')).problems).toEqual([
      'A [A].md: Two of its code fences with no language come one right after the other. A project keeps their lines in one style, so they would compile as one fence. Join them into one, or put a paragraph between them.',
    ]);
  });

  it('each keep a fence of their own in two languages, or with one in none', async () => {
    const fixture = project(fencedBy('```\n', '\n```\n'));
    const markdown = '```ts\nlet x;\n```\n\n```\nplain\n```\n\n```py\nx = 1\n```\n';
    await saved(fixture, markdown);
    expect(await markdownOf(fixture)).toBe(markdown);
  });

  it('in one language each keep a fence of their own with a paragraph between them', async () => {
    const fixture = project(fencedBy('```\n', '\n```\n'));
    const markdown = '```ts\nlet x;\n```\n\nthen\n\n```ts\nlet y;\n```\n';
    await saved(fixture, markdown);
    expect(await markdownOf(fixture)).toBe(markdown);
    const text = await compiled(fixture);
    expect(text).toContain('```ts\nlet x;\n```');
    expect(text).toContain('```ts\nlet y;\n```');
  });
});

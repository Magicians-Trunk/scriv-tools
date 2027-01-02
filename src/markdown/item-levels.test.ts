import { describe, expect, it } from 'vite-plus/test';
import { formsOf, made, reread, save } from '../../test/editable-project.ts';
import { ingested } from '../../test/ingested-folder.ts';
import type { Blank } from '../../test/ingested-folder.ts';
import { FLAT, NESTED, older, renamed } from '../../test/older-list.ts';
import type { MarkdownStyle } from '../document/markdown-style.ts';
import { draftFolder } from '../project/project.ts';
import { ingestMarkdown } from './ingest.ts';
import { styleRoles } from './style-mapping.ts';

/** The bulleted points of an item, each with its level. */
async function pointsOf(project: Blank, id: string) {
  const forms = await formsOf(await reread(project.dir, project.files), [id]);
  return forms.structured[0]!.paragraphs.flatMap(({ list, text }) =>
    list?.ordered === false ? [`${list.level} ${text.map((each) => each.text).join('')}`] : [],
  );
}

/** Takes the item's text in by its ID, and gives its points with their levels, and what the ingest says. */
async function byId(text: string, markdownStyle?: MarkdownStyle, title = 'a') {
  const { project, item: id } = await older();
  const model = await reread(project.dir, project.files);
  const file = `/in/${title} [${id}].md`;
  await project.files.promises.mkdir('/in', { recursive: true });
  await project.files.promises.writeFile(file, new TextEncoder().encode(text));
  const { edits, left = [] } = await ingestMarkdown(
    model,
    draftFolder(model.project),
    file,
    styleRoles(model.project),
    undefined,
    undefined,
    undefined,
    markdownStyle,
  );
  await save(model, edits);
  return { points: await pointsOf(project, id), left };
}

describe('the levels of a list, in a file that comes in by its item ID', () => {
  it.each([
    ['as the compile writes it', FLAT, ['0 one', '1 inner', '0 two']],
    [
      'with an edit beside the list',
      FLAT.replace('Words', 'More words'),
      ['0 one', '1 inner', '0 two'],
    ],
    [
      'with an edit of an outer point',
      FLAT.replace('two', 'three'),
      ['0 one', '1 inner', '0 three'],
    ],
    [
      'with an edit of the inner point',
      FLAT.replace('inner', 'inner one'),
      ['0 one', '1 inner one', '0 two'],
    ],
    ['without a point', FLAT.replace('* two\n', ''), ['0 one', '1 inner']],
    [
      'with a new point that goes in',
      FLAT.replace('* two', '* two\n    * new'),
      ['0 one', '1 inner', '0 two', '1 new'],
    ],
  ])('keeps the levels of its points, in its file by its ID %s', async (_, text, points) => {
    expect(await byId(text)).toEqual({ points, left: [] });
  });

  it.each(['* new\n* two', '* two\n* new'])(
    'names a new point whose level its file by its ID does not show: %j',
    async (now) => {
      const { points, left } = await byId(FLAT.replace('* two', now));
      expect(points).toContain('0 new');
      expect(points).toContain('1 inner');
      expect(left).toEqual([
        expect.stringMatching(
          /^a \[.*\]\.md: The file can't show the level of the point "new" in the item "a", .* is at level 1 now/,
        ),
      ]);
    },
  );

  it('names a point of an item with no title', async () => {
    const { left } = await byId(FLAT.replace('* two', '* two\n* new'), undefined, '');
    expect(left).toEqual([expect.stringContaining('the point "new" in the item ""')]);
  });

  it('names each changed point beside a new one, as it can be the new one', async () => {
    const { points, left } = await byId(FLAT.replace('* inner\n* two', '* in\n* new\n* last'));
    expect(points).toHaveLength(4);
    expect(left.map((line) => /the point "(.*?)"/.exec(line)?.[1])).toEqual(['in', 'new', 'last']);
  });

  it('names no new point in a list whose levels its file by its ID shows', async () => {
    const { points, left } = await byId(FLAT.replace('Words.', 'Words.\n\n* new'));
    expect({ points, left }).toEqual({ points: ['0 one', '1 inner', '0 two', '0 new'], left: [] });
  });

  it('takes the level that the file shows, where the ingest names the indent', async () => {
    const file = NESTED['a.md'].replace('Words', 'More words');
    const outer = file.replace('    * inner', '* inner');
    const style = { listIndent: '4' } as const;
    expect(await byId(file, style)).toEqual({ points: ['0 one', '1 inner', '0 two'], left: [] });
    expect(await byId(outer, style)).toEqual({ points: ['0 one', '0 inner', '0 two'], left: [] });
  });

  it('keeps the level of an inner point and names it, where another in the file has its indent', async () => {
    const { project, item: id } = await older();
    const forms = await formsOf(await reread(project.dir, project.files), [id]);
    const paragraphs = structuredClone(forms.structured[0]!.paragraphs);
    paragraphs.splice(2, 0, { ...paragraphs[1]!, text: [{ text: 'second' }] });
    const model = await reread(project.dir, project.files);
    const editing = await formsOf(model, [id]);
    await save(model, made(await editing.paragraphEdits([{ item: id, paragraphs }])));
    const file = `/in/a [${id}].md`;
    await project.files.promises.mkdir('/in', { recursive: true });
    const text = '* one\n    * inner\n* second\n* two\n\nMore words.\n\n1. first\n2. second\n';
    await project.files.promises.writeFile(file, new TextEncoder().encode(text));
    const now = await reread(project.dir, project.files);
    const { edits, left } = await ingestMarkdown(
      now,
      draftFolder(now.project),
      file,
      styleRoles(now.project),
    );
    await save(now, edits);
    expect(await pointsOf(project, id)).toEqual(['0 one', '1 inner', '1 second', '0 two']);
    expect(left).toEqual([
      expect.stringMatching(
        /the level of the point "second" in the item "a", .* is at level 2 now/,
      ),
    ]);
  });

  it('keeps the level of the inner item by the rules, for its file by its ID with an edit', async () => {
    const { project, item: id } = await older();
    await renamed(project, id, FLAT.replace('Words', 'More words'));
    await ingested(project);
    expect(await pointsOf(project, id)).toEqual(['0 one', '1 inner', '0 two']);
  });
});

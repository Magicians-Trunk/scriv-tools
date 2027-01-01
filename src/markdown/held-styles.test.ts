/** The styles of the blocks that a list item holds. */
import { describe, expect, it } from 'vite-plus/test';
import { opened, project as fencedProject } from '../../test/fence-languages-project.ts';
import { blank, compiled, ingested, modelOf, ROOT } from '../../test/ingested-folder.ts';
import { listFormats } from '../compile/compile-format.ts';
import { readForEditing } from '../edit/editable.ts';
import { classifyFolder } from './classify-folder.ts';
import { addListBlockStyles } from './held-additions.ts';
import { addHeldFormats, addHeldStyles, withLikes } from './held-formats.ts';
import { heldName, heldStyle, styleIn, styleOutside } from './held-styles.ts';
import { shapeOf } from './paragraph-blocks.ts';
import { styleRoles } from './style-mapping.ts';

describe('the name of a style for list items', () => {
  it.each([
    ['Code Block sh', 1, 'Code Block sh in List'],
    ['Block Quote', 3, 'Block Quote in List 3'],
    [undefined, 2, 'Text in List 2'],
  ])('says the style %s and the level %s', (of, level, name) => {
    expect(heldName(of, level)).toBe(name);
    expect(heldStyle(name)).toEqual({ of, level });
    expect(styleOutside(name)).toBe(of);
  });

  it('gives any other style as the one outside a list', () => {
    expect(styleOutside('Note')).toBe('Note');
    expect(styleOutside(undefined)).toBeUndefined();
  });

  it.each([undefined, 'Code Block', 'in List', 'Note in List 1', 'Note in List 0'])(
    'is not %s',
    (name) => {
      expect(heldStyle(name)).toBeUndefined();
    },
  );

  it('is no such name where a person made it, like no style for a block', () => {
    const roles = {
      headings: {},
      quote: 'Block Quote',
      code: 'Code Block',
      languages: {},
      codeSpan: 'Code Span',
    };
    expect(shapeOf({ style: 'Note in List', text: [] }, roles)).toEqual({ kind: 'paragraph' });
    expect(shapeOf({ style: 'Block Quote in List 2', text: [] }, roles)).toEqual({
      kind: 'quote',
      inList: 2,
    });
  });

  it('comes after the style that it is like, which it needs', () => {
    expect(withLikes(['Code Block sh in List', 'Text in List', 'Note'])).toEqual([
      'Code Block sh',
      'Code Block sh in List',
      'Text in List',
      'Note',
    ]);
  });
});

describe('a format', () => {
  it('has the style as the ingest makes it, with the indent before each line', async () => {
    const { format } = await modelOf(await blank({ 'a.md': 'x\n' }), 'GitHub');
    expect(styleIn(format, 'Text in List 2')).toMatchObject({
      paraPrefix: '        ',
      rawMarkup: false,
    });
    expect(styleIn(format, 'Unknown in List')).toBeUndefined();
    expect(styleIn(format, undefined)).toBeUndefined();
  });

  it('gets no style like one that it lacks, and none that it has', async () => {
    const project = await blank({ 'a.md': '1. a\n\n   > q\n' });
    await ingested(project);
    const { project: now } = await modelOf(project, 'GitHub');
    const found = await listFormats(now);
    const styles = now.styles.length;
    addHeldStyles(now, ['Unknown in List', 'Block Quote in List', 'Note']);
    expect(now.styles).toHaveLength(styles);
    expect(addHeldFormats(found, ['Unknown in List', 'Block Quote in List'])).toEqual([]);
    expect(addHeldFormats(found, ['Text in List 9']).length).toBeGreaterThan(0);
  });

  it('writes no tab before code in a list, where its code style gets one', async () => {
    const { project } = await modelOf(await blank({ 'a.md': 'x\n' }), 'GitHub');
    const [found] = await listFormats(project);
    const { model } = found!;
    const code = { name: 'Tabbed', id: 'TABBED', type: 'Para' } as const;
    model.styles = [...(model.styles ?? []), code];
    model.mmd!.codeBlockStyleId = code.id;
    expect(addHeldFormats([found!], ['Tabbed in List'])).toEqual([found]);
    expect(model.styles.find(({ name }) => name === 'Tabbed in List')).toMatchObject({
      paraPrefix: '    \t',
      rawMarkup: true,
    });
  });

  it('that keeps no style of lists holds a quote in a list', async () => {
    const model = await modelOf(await blank({ 'a.md': '* a\n\n    > q\n\n* b\n' }), 'GitHub');
    const { markdown: _markdown, ...format } = model.format;
    const { files } = await classifyFolder({ ...model, format }, ROOT, styleRoles(model.project));
    expect(files[0]!.constructs.flatMap(({ why }) => why ?? [])).toEqual([]);
  });

  it('that writes text before the first word of a quote holds no quote in a list', async () => {
    const project = await blank({ 'a.md': '* a\n\n    > q\n\n* b\n' });
    const model = await modelOf(project, 'GitHub');
    const quote = model.format.blockQuoteStyle!;
    const styles = new Map(model.format.styles);
    styles.set(quote, { ...styles.get(quote)!, prefix: 'Quote: ' });
    const { files } = await classifyFolder(
      { ...model, format: { ...model.format, styles } },
      ROOT,
      styleRoles(model.project),
      { addsStyles: false },
    );
    expect(files[0]!.constructs.flatMap(({ why }) => why ?? [])).toEqual(['itemFormat']);
  });

  it.each([
    ['a paragraph', '     more\n'],
    ['code', '     ```\n     more\n     ```\n'],
  ])('keeps %s past a number of three digits as raw markup', async (_, block) => {
    const items = Array.from({ length: 100 }, (_item, at) => `${at + 1}. n${at}\n`).join('');
    const project = await blank({ 'a.md': `${items}\n${block}` });
    const { classification } = await ingested(project);
    const whys = classification.files[0]!.constructs.flatMap(({ why }) => why ?? []);
    expect(whys).toEqual(['itemParagraph']);
    expect((await compiled(project))['a.md']).toContain('more');
  });
});

describe('an edit that needs the styles of blocks in a list', () => {
  it('gets those that the project lacks, in the stylesheet and in its formats', async () => {
    const { project } = await modelOf(await blank({ 'a.md': 'x\n' }), 'GitHub');
    const roles = styleRoles(project);
    const names = ['Block Quote in List 2', 'Text in List', 'Unknown'];
    const formats = await addListBlockStyles(project, names, roles);
    const held = project.styles.map(({ name }) => name);
    expect(held).toEqual(expect.arrayContaining(['Block Quote in List 2', 'Text in List']));
    expect(held).not.toContain('Unknown');
    expect(formats.length).toBeGreaterThan(0);
    for (const { model } of formats) {
      expect(model.styles!.map(({ name }) => name)).toContain('Text in List');
    }
    expect(await addListBlockStyles(project, names, roles)).toEqual([]);
  });

  it('gets the style of what a fence says for code that leaves its list', async () => {
    const { project } = await modelOf(await blank({ 'a.md': 'x\n' }), 'GitHub');
    const roles = styleRoles(project);
    const names = ['Code Block with Fence Line', 'Fence Line', 'Text in List'];
    const formats = await addListBlockStyles(project, names, roles);
    expect(project.styles.map(({ name }) => name)).toEqual(expect.arrayContaining(names));
    const [first] = formats;
    expect(new Set(formats.map(({ file }) => file)).size).toBe(formats.length);
    expect(first!.model.styles!.map(({ name }) => name)).toEqual(
      expect.arrayContaining(['Code Block with Fence Line', 'Text in List']),
    );
    expect(await addListBlockStyles(project, names, roles)).toEqual([]);
  });

  it('gets no such style where its format writes no fence', async () => {
    const fixture = fencedProject((style) => {
      style.prefix = '';
      style.suffix = '';
    });
    const model = await readForEditing(await opened(fixture));
    const roles = styleRoles(model.project);
    expect(await addListBlockStyles(model.project, ['Fence Line'], roles)).toEqual([]);
    expect(model.project.styles.map(({ name }) => name)).not.toContain('Fence Line');
  });
});

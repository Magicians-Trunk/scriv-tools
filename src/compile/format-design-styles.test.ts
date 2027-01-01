import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { newId } from '../project/files.ts';
import { readFormatDesign } from './format-design.ts';
import type { LayoutDesign } from './format-design.ts';
import { setFormatDesign } from './format-edit.ts';
import {
  addProjectStyle,
  setSectionTypes,
  setStyleBox,
  setStyleShortcut,
} from './format-manage.ts';
import { readTextAsync } from '../project/files.ts';
import { openInMemory } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import {
  opened,
  formatOf,
  types,
  compiledWith,
  withLayout,
} from '../../test/format-design-project.ts';
import { emptyMetadata } from '../binder/binder-item.ts';

describe('project styles', () => {
  it('adds one, saved with the project, and refuses a name it has', async () => {
    const { dir, files, project } = await opened();
    addProjectStyle(project, 'Aside', 'Para');
    await saveProject(project);
    expect((await openInMemory(dir, files)).styles.map(({ name }) => name)).toContain('Aside');
    expect(() => addProjectStyle(project, 'Aside', 'Para')).toThrow('already has');
  });

  it("gives a style its shortcut's digit, taken from a style that had it, and takes it off", async () => {
    const { dir, files, project } = await opened();
    const digitOf = async (name: string) =>
      (await openInMemory(dir, files)).styles.find((style) => style.name === name)?.shortcut;
    setStyleShortcut(project, 'Heading 1', '3');
    await saveProject(project);
    expect(await digitOf('Heading 1')).toBe('3');
    setStyleShortcut(project, 'Block Quote', '3');
    await saveProject(project);
    expect(await digitOf('Heading 1')).toBeUndefined();
    expect(await digitOf('Block Quote')).toBe('3');
    project.styles.find((style) => style.name === 'Code Span')!.shortcut = '';
    setStyleShortcut(project, 'Block Quote', '');
    await saveProject(project);
    expect(await digitOf('Block Quote')).toBeUndefined();
    expect(await digitOf('Code Span')).toBe('');
  });
});

describe('setStyleBox', () => {
  it('gives a style its highlight box and takes it off, leaving no attribute', async () => {
    const { dir, files, project } = await opened();
    const stylesXml = () => readTextAsync(files.promises, path.join(dir, 'Files', 'styles.xml'));
    setStyleBox(project, 'Heading 1', [0.5, 1, 0.25]);
    await saveProject(project);
    expect(await stylesXml()).toContain('Box="0.5 1.0 0.25"');
    expect(
      (await openInMemory(dir, files)).styles.find((style) => style.name === 'Heading 1')?.box,
    ).toEqual([0.5, 1, 0.25]);
    setStyleBox(project, 'Heading 1', undefined);
    await saveProject(project);
    expect(await stylesXml()).not.toContain('Box=');
  });
});

describe('section types', () => {
  it('adds and renames a type, and picks types by structure', async () => {
    const { dir, files, project } = await opened();
    const id = newId();
    const { definitions, levels } = types(project);
    setSectionTypes(project, {
      definitions: [...definitions, { id, name: 'Added' }],
      levels: { ...levels, files: [id] },
    });
    await saveProject(project);
    const again = (await openInMemory(dir, files)).sectionTypes;
    expect(again.definitions.at(-1)).toEqual({ id, name: 'Added' });
    expect(again.levels.files).toEqual([id]);
  });

  it('takes a removed type out of what the formats chose', async () => {
    const { project } = await opened();
    const { definitions, levels } = types(project);
    const kept = definitions.filter(({ id }) => id !== 'T-HEADING');
    setSectionTypes(project, { definitions: kept, levels });
    const [choices] = project.compileSettings!.formats;
    expect(choices!.sectionLayouts.map(({ typeId }) => typeId)).not.toContain('T-HEADING');
  });

  it('takes a removed type off the items given it by hand, for them or their subdocuments', async () => {
    const { project } = await opened();
    const { definitions, levels } = types(project);
    const [top] = project.binder;
    const deep = top!.children[0]!;
    const other = definitions.find(({ id }) => id !== 'T-HEADING')!.id;
    top!.metadata = {
      ...emptyMetadata(),
      ...top!.metadata,
      custom: {},
      sectionType: { id: other, childDefault: 'T-HEADING' },
    };
    deep.metadata = {
      ...emptyMetadata(),
      ...deep.metadata,
      custom: {},
      sectionType: { id: 'T-HEADING', childDefault: other },
    };
    const kept = definitions.filter(({ id }) => id !== 'T-HEADING');
    setSectionTypes(project, { definitions: kept, levels });
    expect(top!.metadata.sectionType).toEqual({ id: other });
    expect(deep.metadata.sectionType).toEqual({ id: '', childDefault: other });
  });

  it('needs no compile settings', async () => {
    const { project } = await opened();
    project.compileSettings = undefined;
    setSectionTypes(project, types(project));
    expect(project.compileSettings).toBeUndefined();
  });
});

const cased = async (change: Partial<LayoutDesign>) =>
  await compiledWith(withLayout({ titles: true, hashCount: 2, ...change }));

describe('title cases', () => {
  it('writes a title in each case, small capitals as capitals', async () => {
    expect(await cased({ titleCase: 'Uppercase' })).toContain('## FIRST');
    expect(await cased({ titleCase: 'SmallCaps' })).toContain('## FIRST');
    expect(await cased({ titleCase: 'Lowercase' })).toContain('## first');
  });

  it('cases a prefix and suffix, what placeholders there say too', async () => {
    const text = await cased({
      titlePrefix: 'part <$title> ',
      prefixCase: 'Uppercase',
      titleSuffix: ' END',
      suffixCase: 'Lowercase',
    });
    expect(text).toContain('## PART FIRST First end');
  });

  it('reads back as it was typed, and goes back to normal letters', async () => {
    const { project } = await opened();
    const found = await formatOf(project);
    const up = withLayout({ titlePrefix: 'a', prefixCase: 'Uppercase', suffixCase: 'SmallCaps' });
    await setFormatDesign(project, found, up(readFormatDesign(found)));
    expect(readFormatDesign(found).layouts[1]).toMatchObject({
      titlePrefix: 'a',
      prefixCase: 'Uppercase',
      suffixCase: 'SmallCaps',
    });
    const plain = withLayout({ prefixCase: 'Normal', suffixCase: 'Normal' });
    await setFormatDesign(project, found, plain(readFormatDesign(found)));
    expect(found.model.sectionLayouts[1]!.titles?.prefix).toEqual({ text: 'a' });
  });
});

import { describe, expect, it } from 'vite-plus/test';
import { opened } from '../../test/format-design-project.ts';
import { addProjectStyle, setStyleBox, setStyleShortcut } from '../compile/format-manage.ts';
import { readDocumentText } from '../document/document.ts';
import { importStyles, stylesToImport } from './import-styles.ts';
import { openInMemory } from './project.ts';
import { saveProject } from './save.ts';
import { styleDetails } from './style-details.ts';

const RED = [1, 0, 0];

/** A style sample that sets only a tab stop at 36 points, red text and an underline. */
const ADORNED = String.raw`{\rtf1\ansi{\colortbl;\red255\green0\blue0;}\pard\tx720\cf1\ul Sample\par}`;

/**
 * Two projects with the same stock styles, the other's Block Quote boxed in red and with an
 * Aside style of its own, whose next style is Block Quote and whose shortcut is 3.
 */
async function both() {
  const ours = (await opened()).project;
  const { project: theirs } = await opened();
  setStyleBox(theirs, 'Block Quote', RED);
  const aside = addProjectStyle(theirs, 'Aside', 'Para');
  aside.next = theirs.styles.find(({ name }) => name === 'Block Quote')!.id;
  setStyleShortcut(theirs, 'Aside', '3');
  return { ours, theirs };
}

const styleIn = <Style extends { name: string }>(styles: Style[], name: string) =>
  styles.find((style) => style.name === name);

describe('importing styles from another project', () => {
  it('says which styles it would add, and which both have with other formatting', async () => {
    const { ours, theirs } = await both();
    expect(stylesToImport(ours, theirs.styles)).toEqual({
      adding: ['Aside'],
      differing: ['Block Quote'],
    });
    expect(stylesToImport(ours, ours.styles)).toEqual({ adding: [], differing: [] });
  });

  it('takes a style with no font for the same style once a save gave it one', async () => {
    const ours = (await opened()).project;
    const { project, dir, files } = await opened();
    addProjectStyle(ours, 'Plain', 'Char');
    addProjectStyle(project, 'Plain', 'Char');
    await saveProject(project);
    const theirs = await openInMemory(dir, files);
    expect(stylesToImport(ours, theirs.styles)).toEqual({ adding: [], differing: [] });
  });

  it('counts a style whose tab stops or adornments differ as other formatting, and brings them in', async () => {
    const ours = (await opened()).project;
    const { project: theirs } = await opened();
    styleIn(theirs.styles, 'Code Block')!.format = readDocumentText(ADORNED);
    expect(stylesToImport(ours, theirs.styles)).toEqual({ adding: [], differing: ['Code Block'] });
    importStyles(ours, theirs.styles, 'replace');
    await saveProject(ours);
    const read = (await openInMemory(ours.dir, ours.files)).styles;
    expect(styleDetails(styleIn(read, 'Code Block')!)).toMatchObject({
      tabStops: [{ points: 36, alignment: 'left' }],
      underline: true,
      color: '#ff0000',
    });
  });

  it('adds what only the other has, keeping the styles here as they are', async () => {
    const { ours, theirs } = await both();
    const quote = structuredClone(styleIn(ours.styles, 'Block Quote'));
    expect(importStyles(ours, theirs.styles, 'keep')).toEqual(['Aside']);
    await saveProject(ours);
    const read = (await openInMemory(ours.dir, ours.files)).styles;
    expect(styleIn(read, 'Block Quote')).toEqual(quote);
    const aside = read.find(({ name }) => name === 'Aside')!;
    expect(aside.shortcut).toBe('3');
    expect(aside.next).toBe(quote!.id);
  });

  it("replaces one both have with the other's formatting, keeping its own ID and shortcut", async () => {
    const { ours, theirs } = await both();
    setStyleShortcut(ours, 'Block Quote', '5');
    const id = styleIn(ours.styles, 'Block Quote')!.id;
    expect(importStyles(ours, theirs.styles, 'replace')).toEqual(['Block Quote', 'Aside']);
    const quote = ours.styles.find(({ name }) => name === 'Block Quote')!;
    expect(quote).toMatchObject({ id, shortcut: '5', box: RED });
    expect(stylesToImport(ours, theirs.styles)).toEqual({ adding: [], differing: [] });
    const { ours: plain } = await both();
    importStyles(plain, theirs.styles, 'replace');
    expect(plain.styles.find(({ name }) => name === 'Block Quote')!.shortcut).toBeUndefined();
  });

  it('adds one both have beside it, under the next number free, without a shortcut taken here', async () => {
    const { ours, theirs } = await both();
    setStyleShortcut(ours, 'Heading 1', '3');
    addProjectStyle(ours, 'Block Quote 2', 'Para');
    const id = styleIn(ours.styles, 'Block Quote')!.id;
    expect(importStyles(ours, theirs.styles, 'add')).toEqual(['Block Quote 3', 'Aside']);
    const added = ours.styles.find(({ name }) => name === 'Block Quote 3')!;
    expect(added.box).toEqual(RED);
    expect(added.id).not.toBe(id);
    expect(ours.styles.find(({ name }) => name === 'Aside')!.shortcut).toBeUndefined();
  });

  it('leaves a style brought in with no next style where the next it named is not here', async () => {
    const { ours, theirs } = await both();
    const aside = theirs.styles.find(({ name }) => name === 'Aside')!;
    aside.next = 'an ID no style has';
    importStyles(ours, theirs.styles, 'keep');
    expect(ours.styles.find(({ name }) => name === 'Aside')!.next).toBeUndefined();
  });
});

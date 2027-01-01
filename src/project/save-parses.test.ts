import * as path from 'node:path';
import { describe, expect, it, vi } from 'vite-plus/test';
import { heldFixture } from '../../test/held-fixture.ts';
import { projectDocuments } from '../document/document.ts';
import { textBytes } from './files.ts';
import { setItem } from '../binder/binder-edit.ts';
import { flatten, openInMemory } from './project.ts';
import { saveProject } from './save.ts';
import { savedScrivx } from './saved-scrivx.ts';

/** How many RTF documents have been read since the count was last set to 0. */
const parses = vi.hoisted(() => {
  const counter = {
    count: 0,
    counted:
      <T>(read: (source: string) => T) =>
      (source: string) => {
        counter.count += 1;
        return read(source);
      },
  };
  return counter;
});

/** Each project file read as XML since the list was last emptied. */
const scrivxReads = vi.hoisted((): string[] => []);

vi.mock('../xml/xml.ts', async (original) => {
  const real = await original<typeof import('../xml/xml.ts')>();
  return {
    ...real,
    xmlOf: (...args: Parameters<typeof real.xmlOf>) => {
      if (args[2] === 'ScrivenerProject') {
        scrivxReads.push(args[0]);
      }
      return real.xmlOf(...args);
    },
  };
});

vi.mock('../rtf/rich-text-reader.ts', async (original) => {
  const real = await original<typeof import('../rtf/rich-text-reader.ts')>();
  return {
    ...real,
    readRichText: parses.counted(real.readRichText),
    readCutDocument: parses.counted(real.readCutDocument),
  };
});

const { dir, held } = heldFixture('basic.scriv');
const STYLES = path.join(dir, 'Files', 'styles.xml');

/** The basic project in memory, and a document of it with text. */
async function basic() {
  const files = held();
  const project = await openInMemory(dir, files);
  const documents = projectDocuments(dir, files);
  const items = flatten(project.binder);
  const texts = await Promise.all(items.map(({ id }) => documents.promises.text(id)));
  const { id } = items[texts.findIndex(({ paragraphs }) => paragraphs.length > 0)]!;
  return { files, project, documents, id };
}

/** How many RTF documents a save reads. */
async function parsesIn(save: () => Promise<unknown>): Promise<number> {
  parses.count = 0;
  await save();
  return parses.count;
}

describe('RTF read in a save', () => {
  it('is only the text written, saving a document typed in again and again', async () => {
    const { project, documents, id } = await basic();
    const counts: number[] = [];
    for (const typed of ['One.', 'Two.', 'Three.']) {
      const content = await documents.promises.text(id);
      content.paragraphs[0]!.content = [{ kind: 'text', text: typed, format: {} }];
      counts.push(
        await parsesIn(() => saveProject(project, { documents: new Map([[id, { content }]]) })),
      );
    }
    // The first save reads the styles, which every save after it keeps as they were read.
    expect(counts.slice(1)).toEqual([1, 1]);
  });

  it('is none, saving again a project nothing changed in', async () => {
    const { project } = await basic();
    await saveProject(project);
    expect(await parsesIn(() => saveProject(project))).toBe(0);
  });

  it('is the styles file again when it changed since the last save', async () => {
    const { files, project } = await basic();
    await saveProject(project);
    const written = new TextDecoder().decode(await files.promises.readFile(STYLES));
    const [first, ...rest] = written.split('    <Style ');
    await files.writeAll([[STYLES, textBytes([first, ...rest.slice(1)].join('    <Style '))]]);
    expect((await saveProject(project)).written).toContain(STYLES);
  });
});

describe('the project file read in a save', () => {
  it('is none once a save has written it, saving again and again', async () => {
    const { project, documents, id } = await basic();
    scrivxReads.length = 0;
    for (const typed of ['One.', 'Two.', 'Three.']) {
      const content = await documents.promises.text(id);
      content.paragraphs[0]!.content = [{ kind: 'text', text: typed, format: {} }];
      await saveProject(project, { documents: new Map([[id, { content }]]) });
    }
    expect(scrivxReads).toEqual([project.file]);
  });

  it('is the binder as that save wrote it, as reading the file gives it', async () => {
    const { files, project } = await basic();
    const [first] = flatten(project.binder);
    setItem(project, first!, { title: 'Renamed' });
    await saveProject(project);
    setItem(project, first!, { title: 'Renamed again' });
    const { binder } = savedScrivx(project.file, await files.promises.readFile(project.file));
    expect(binder).toEqual((await openInMemory(dir, files)).binder);
    expect(flatten(binder)[0]!.title).toBe('Renamed');
  });

  it('is the file again when it changed on disk since the last save', async () => {
    const { files, project } = await basic();
    await saveProject(project);
    const written = new TextDecoder().decode(await files.promises.readFile(project.file));
    await files.writeAll([[project.file, textBytes(written.replace('<Title>', '<Title>Theirs '))]]);
    scrivxReads.length = 0;
    await saveProject(project);
    expect(scrivxReads).toEqual([project.file]);
  });
});

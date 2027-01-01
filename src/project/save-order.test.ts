import * as path from 'pathe';
import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles } from '../../test/fixture.ts';
import { listFormats } from '../compile/compile-format.ts';
import { setFormatDesign } from '../compile/format-edit.ts';
import { projectDocuments } from '../document/document.ts';
import type { MemoryFiles } from './memory-files.ts';
import { openInMemory } from './project.ts';
import { saveSteps, scrivxLast } from './save-order.ts';
import { saveProject } from './save.ts';
import { textBytes } from './files.ts';

const ITEM = 'A';

/** A project in memory with a synopsis, each write and removal recorded by its path inside it. */
async function recording() {
  const { dir, files: held } = fixtureFiles({ items: [{ id: ITEM, title: 'First', text: 'one' }] });
  await held.writeAll([
    [path.join(dir, 'Files', 'Data', ITEM, 'synopsis.txt'), textBytes('Said in short.')],
  ]);
  const steps: string[] = [];
  const inside = (file: string) => path.relative(dir, file);
  const files: MemoryFiles = {
    ...held,
    writeAll(changes) {
      const made = [...changes];
      steps.push(...made.map(([file, bytes]) => `${bytes ? 'write' : 'remove'} ${inside(file)}`));
      return held.writeAll(made);
    },
  };
  return { dir, files, steps };
}

describe('the order a save writes in', () => {
  it('writes the .scrivx after every other file, and then removes what it no longer points at', async () => {
    const { dir, files, steps } = await recording();
    const project = await openInMemory(dir, files);
    const content = await projectDocuments(dir, files).promises.text(ITEM);
    content.paragraphs[0]!.content = [{ kind: 'text', text: 'Rewritten.', format: {} }];
    const format = (await listFormats(project))[0]!;
    const old = path.relative(dir, format.file);
    const lower = path.basename(format.file, '.scrformat').toLowerCase();
    await setFormatDesign(project, format, { name: lower });
    await saveProject(project, {
      documents: new Map([[ITEM, { content, synopsis: '' }]]),
      formats: [format],
    });
    const scrivx = steps.findIndex((step) => step.endsWith('.scrivx'));
    // A format renamed only in case is removed first: on a disk that ignores case, it is the new one.
    expect(steps[0]).toBe(`remove ${old}`);
    expect(steps.slice(1, scrivx).every((step) => step.startsWith('write '))).toBe(true);
    expect(steps.slice(1, scrivx)).toContain(`write Files/Data/${ITEM}/content.rtf`);
    expect(steps.slice(1, scrivx)).toContain(
      `write ${path.join(path.dirname(old), `${lower}.scrformat`)}`,
    );
    expect(steps.slice(scrivx + 1)).toEqual([`remove Files/Data/${ITEM}/synopsis.txt`]);
  });

  it('puts each .scrivx after the other files, which keep their order', () => {
    const files = [
      ['/p.scriv/p.scrivx', 1],
      ['/p.scriv/Files/a.rtf', 2],
      ['/p.scriv/Files/b.rtf', 3],
    ] as const;
    expect(scrivxLast(files).map(([file]) => path.basename(file))).toEqual([
      'a.rtf',
      'b.rtf',
      'p.scrivx',
    ]);
  });

  it('removes a file renamed only in case first, then writes, then removes the rest', () => {
    const steps = saveSteps(
      [
        ['p.scrivx', 'binder'],
        ['Formats/draft.scrformat', 'new'],
      ],
      ['Files/gone.rtf', 'Formats/Draft.scrformat'],
    );
    expect(steps).toEqual([
      ['Formats/Draft.scrformat', undefined],
      ['Formats/draft.scrformat', 'new'],
      ['p.scrivx', 'binder'],
      ['Files/gone.rtf', undefined],
    ]);
  });
});

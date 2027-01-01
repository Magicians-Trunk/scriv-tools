import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles } from '../../test/fixture.ts';
import { openInMemory } from '../project/project.ts';
import { listFormats, projectFormatFile } from './compile-format.ts';
import {
  formatNameProblem,
  refuseFormatName,
  renameFormat,
  sharesFormatName,
} from './format-naming.ts';

/** A project in memory with the fixture's one format, Fixture Format, and that format. */
async function withFormat() {
  const { dir, files } = fixtureFiles({ items: [] });
  const project = await openInMemory(dir, files);
  return { project, formats: await listFormats(project) };
}

describe('formatNameProblem', () => {
  it('refuses no name', async () => {
    const { project, formats } = await withFormat();
    expect(formatNameProblem(project, ' ', formats)).toBe('A format needs a name.');
  });

  it("refuses another format's name in any case", async () => {
    const { project, formats } = await withFormat();
    expect(formatNameProblem(project, 'fixture format', formats)).toBe(
      'The project already has a format "fixture format".',
    );
  });

  it('takes a name no other format has', async () => {
    const { project, formats } = await withFormat();
    expect(formatNameProblem(project, 'Mine', formats)).toBeUndefined();
  });
});

describe('sharesFormatName', () => {
  it("finds another format's file under a name that goes to it", async () => {
    const { project, formats } = await withFormat();
    expect(sharesFormatName(project, 'Fixture/Format', formats)).toBe(true);
    expect(sharesFormatName(project, 'Mine', formats)).toBe(false);
  });
});

describe('refuseFormatName', () => {
  it('gives the file a name goes to', async () => {
    const { project, formats } = await withFormat();
    expect(refuseFormatName(project, 'Mine', formats)).toBe(projectFormatFile(project, 'Mine'));
  });

  it('stops on a name it refuses', async () => {
    const { project, formats } = await withFormat();
    expect(() => refuseFormatName(project, '', formats)).toThrow('A format needs a name.');
  });
});

describe('renameFormat', () => {
  it('moves the format to the file of its new name, and back', async () => {
    const { project, formats } = await withFormat();
    const [found] = formats;
    const first = found!.file;
    await renameFormat(project, found!, 'Mine');
    expect(found).toMatchObject({
      name: 'Mine',
      file: projectFormatFile(project, 'Mine'),
      renamedFrom: first,
    });
    expect(found!.model.name).toBe('Mine');
    await renameFormat(project, found!, 'Fixture-Format');
    expect(found!.file).toBe(first);
    expect(found!.renamedFrom).toBeUndefined();
  });
});

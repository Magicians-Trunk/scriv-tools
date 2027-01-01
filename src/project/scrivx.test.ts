import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { writtenOn } from '../../test/written-on.ts';
import { scrivxFile, writeScrivx } from './scrivx.ts';
import { flatten } from './project.ts';
import { newUnread, unreadList } from '../xml/xml-codec.ts';
import { parseXml, xmlOf } from '../xml/xml.ts';

const FIXTURES = path.join(import.meta.dirname, '..', '..', 'test', 'fixtures');

const scrivxFiles = fs
  .readdirSync(FIXTURES)
  .filter((name) => name.endsWith('.scriv'))
  .map((name) => {
    const folder = path.join(FIXTURES, name);
    return path.join(
      folder,
      fs.readdirSync(folder).find((file) => file.endsWith('.scrivx'))!,
    );
  });

/** A project file's text, as the model reads it. */
const read = (text: string) => scrivxFile.read(parseXml(text, 'ScrivenerProject')!, newUnread());

describe('scrivxFile and writeScrivx', () => {
  it('write every fixture project file back as Scrivener wrote it, knowing all of it', () => {
    const changed = scrivxFiles.filter((file) => {
      const found = newUnread();
      const project = scrivxFile.read(
        xmlOf(file, fs.readFileSync(file), 'ScrivenerProject'),
        found,
      );
      const written = writeScrivx(project);
      return unreadList(found).length > 0 || written !== fs.readFileSync(file, 'utf8');
    });
    expect(changed).toEqual([]);
  });

  it.each([
    ['', {}],
    [' Notify="No"', { notify: false }],
    [' ShowOverrun="Yes"', { showOverrun: true }],
  ])('keep a document target with these attributes as it is: %s', (attributes, said) => {
    const target = `<Target Type="Characters"${attributes}>500</Target>`;
    const project = read(
      fs
        .readFileSync(scrivxFiles[0]!, 'utf8')
        .replace('</TextSelection>', `</TextSelection>${target}`),
    );
    const [item] = flatten(project.binder).filter(({ textSettings }) => textSettings?.target);
    expect(item!.textSettings!.target).toEqual({ type: 'Characters', count: 500, ...said });
    expect(writeScrivx(project)).toContain(target);
  });

  it('read the device a project file names, and write it back as it is', () => {
    const project = read(fs.readFileSync(scrivxFiles[0]!, 'utf8'));
    const machine = "Ada Lovelace's MacBook Pro";
    const saved = read(writtenOn(project, machine));
    expect(saved).toEqual({ ...project, device: machine });
    expect(read(writeScrivx(saved))).toEqual({ ...project, device: machine });
  });
});

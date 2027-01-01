import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles } from '../../test/fixture.ts';
import { newComment, readDocumentText } from '../document/document.ts';
import type { DocumentText } from '../document/document.ts';
import { documentChecksums } from './document-checksums.ts';
import { latin1Bytes, textBytes, utf8Text } from './files.ts';
import { openInMemory } from './project.ts';
import { readProjectFiles } from './project-files.ts';
import { UnsupportedError } from './unsupported.ts';
import { holdsTheSame, sameProjectFile, writeAnew } from './written-anew.ts';

/** RTF as another program spells it, and with a group that no new write holds. */
const SPELLED =
  '{\\rtf1\\ansi\\ansicpg1252{\\fonttbl\\f0\\fswiss\\fcharset0 Helvetica;\\f1\\fnil Menlo;}{\\colortbl;}\\pard\\plain\\fs24\\f0 WORDS}';
const spelled = (words: string) => SPELLED.replace('WORDS', words);
const NOTED = spelled('{\\footnote A note}');

/** A project whose page and comment another program spelled, and what its files are named. */
async function projectOf(rtf = spelled('One'), others: [string, string][] = []) {
  const { dir, files } = fixtureFiles({ items: [{ id: 'A', title: 'Page', text: 'one' }] });
  const comment = `<?xml version="1.0" encoding="UTF-8"?>\n<Comments Version="1.0">\n    <Comment ID="C1" Color="1.0 1.0 0.0"><![CDATA[${spelled('Aside')}]]></Comment>\n</Comments>\n`;
  const page = path.join(dir, 'Files/Data/A');
  await files.writeAll([
    [path.join(page, 'content.rtf'), latin1Bytes(rtf)],
    [path.join(page, 'content.comments'), textBytes(comment)],
    ...others.map(([file, text]): [string, Uint8Array] => [path.join(dir, file), textBytes(text)]),
  ]);
  return openInMemory(dir, files);
}

/** A project's files by their paths in it. */
const filesOf = ({ dir, files }: Awaited<ReturnType<typeof projectOf>>) =>
  [...files.all()].map(([file, bytes]) => [path.relative(dir, file), bytes] as const);

describe('a project written anew', () => {
  it('holds only files as scriv-tools writes them, with their checksums, and stays so', async () => {
    const project = await projectOf();
    const before = new Map(filesOf(project));
    await writeAnew(project);
    const changed = filesOf(project).filter(([file, bytes]) => before.get(file) !== bytes);
    expect(changed.map(([file]) => file)).toEqual(
      expect.arrayContaining(['Files/Data/A/content.rtf', 'Files/Data/A/content.comments']),
    );
    const { checksums } = await readProjectFiles(project.dir, project.files);
    expect(checksums).toEqual(await documentChecksums(project));
    const once = filesOf(project);
    await writeAnew(project);
    expect(filesOf(project)).toEqual(once);
  });

  it('keeps the new line at the end of a file', async () => {
    const project = await projectOf();
    await writeAnew(project);
    const written = new Map(filesOf(project));
    expect(utf8Text(written.get('Files/Data/A/content.comments')!).text).toMatch(/\n$/);
  });

  it('stops on what a new write would lose, names the file and its item, and changes nothing', async () => {
    const project = await projectOf(NOTED);
    const before = filesOf(project);
    await expect(writeAnew(project)).rejects.toThrow(
      '\\footnote in Files/Data/A/content.rtf, of "Page"',
    );
    expect(filesOf(project)).toEqual(before);
  });

  it.each([
    'Settings/other.xml',
    'Files/Data/A/content.png',
    'Files/Data/A/left.txt',
    'Icons/a.png',
  ])('stops on %s, which scriv-tools does not write, and names it', async (file) => {
    const project = await projectOf(undefined, [[file, 'words']]);
    await expect(writeAnew(project)).rejects.toThrow(UnsupportedError);
    await expect(writeAnew(project)).rejects.toThrow(
      `a new write of ${file}, a file that scriv-tools does not write`,
    );
  });

  it('keeps a comment among the settings of the compile, and leaves a file of one sitting', async () => {
    const plain = await projectOf();
    const settings = utf8Text(new Map(filesOf(plain)).get('Settings/compile.xml')!).text;
    const commented = settings.replace('<CompileSettings>', '$&\n    <!--mine-->');
    const opened = 'A';
    const project = await projectOf(undefined, [
      ['Settings/compile.xml', commented],
      ['Settings/recents.txt', opened],
    ]);
    await writeAnew(project);
    const written = new Map(filesOf(project));
    expect(utf8Text(written.get('Settings/compile.xml')!).text).toBe(commented);
    expect(utf8Text(written.get('Settings/recents.txt')!).text).toBe(opened);
  });

  it('throws what a damaged file throws', async () => {
    const project = await projectOf();
    await project.files.writeAll([
      [path.join(project.dir, 'Files/styles.xml'), textBytes('<Styles>')],
    ]);
    await expect(writeAnew(project)).rejects.toThrow('is not well-formed XML');
  });
});

describe('two project files', () => {
  it('hold the same with another save stamp, and not with another item', async () => {
    const project = await projectOf();
    const [, bytes] = filesOf(project).find(([file]) => file.endsWith('.scrivx'))!;
    const { text } = utf8Text(bytes);
    const stamped = text.replace('Version="2.0"', 'Version="2.0" ModID="OTHER"');
    const retitled = text.replace('<Title>Page</Title>', '<Title>Other</Title>');
    expect(text).not.toBe(retitled);
    expect(sameProjectFile(bytes, textBytes(stamped.replace(/ ModID="(?!OTHER)[^"]*"/, '')))).toBe(
      true,
    );
    expect(sameProjectFile(bytes, textBytes(retitled))).toBe(false);
  });
});

/** A text that another program spelled, with its comments. */
const text = (words: string, comments: DocumentText['comments'] = []) =>
  readDocumentText(spelled(words), [], comments);

describe('two texts that hold the same', () => {
  it('are the same whichever program wrote them, and differ by a word, a style or a comment', () => {
    const anew = readDocumentText(spelled('One').replace('\\plain', ''));
    expect(holdsTheSame(text('One'), anew)).toBe(true);
    expect(holdsTheSame(text('One'), text('Two'))).toBe(false);
    expect(holdsTheSame(text('One'), { ...text('One'), styleIds: ['S'] })).toBe(false);
    const aside = newComment('C', 'Aside', false);
    expect(holdsTheSame(text('One'), text('One', [aside]))).toBe(false);
    expect(holdsTheSame(text('One', [aside]), text('One', [newComment('C', 'Aside', false)]))).toBe(
      true,
    );
    expect(holdsTheSame(text('One', [aside]), text('One', [newComment('C', 'Other', false)]))).toBe(
      false,
    );
  });
});

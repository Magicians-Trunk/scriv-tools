import { expect, it } from 'vite-plus/test';
import { fixtureProject } from '../../test/fixture.ts';
import { projectDocuments } from '../document/document.ts';
import { makeEdits } from './document-edits.ts';
import { readParagraphs } from './edit-pieces.ts';
import { paragraphEdits } from './paragraph-edits.ts';

/** A picture named `shot`, whose file is one byte. */
const shot = (byte: string) =>
  String.raw`{\*\shppict{\pict {\*\nisusfilename shot}\picw1\pich1\picwgoal40\pichgoal40\jpegblip ${byte}}}`;

it('takes out the first of two pictures of one name, which a reader tells apart by their keys', async () => {
  const text = `a${shot('07')}b${shot('08')}c`;
  const project = await fixtureProject({ items: [{ id: 'A', title: 'A', text }] });
  const document = await projectDocuments(project.dir, project.files).promises.text('A');
  const read = () => readParagraphs(project, document, { pictures: true });
  const before = read();
  const [paragraph] = before;
  const [a, first, b, second, c] = paragraph!.text;
  expect([first, second].map((piece) => piece!.text)).toEqual(['shot', 'shot']);
  expect(first!.key).not.toBe(second!.key);
  const gone = [{ ...paragraph!, text: [a!, b!, second!, c!] }];
  await makeEdits(
    project,
    document,
    paragraphEdits('A', before, gone).map(({ edit }) => edit),
  );
  expect(read()[0]!.text.filter(({ note }) => note)).toEqual([second]);
});

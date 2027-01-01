import { expect, it } from 'vite-plus/test';
import { comparedSides } from './compared-sides.ts';
import { sharedRecord } from './shared-record.ts';
import { sharedParts, textRecord } from './text-parts.ts';

const FILE = 'a.md';

const page = (...blocks: string[]) => `${blocks.join('\n\n')}\n`;

/** Which side each place that differs takes, by a record. */
function takes(project: string, file: string, record: string) {
  const { versions, was } = sharedParts(FILE, { project, file }, record, false);
  return comparedSides(versions.project, versions.file, was)
    .filter(({ isAlike }) => !isAlike)
    .map((step) => step.takes);
}

it('keeps each block that both sides share, and the old one at a place that differs', () => {
  const was = textRecord(FILE, page('One.', 'Two.', 'Three.'));
  const file = page('One.', 'Theirs.', 'Trois.');
  const record = sharedRecord(FILE, { project: page('One.', 'Ours.', 'Trois.'), file }, was, false);
  expect(record).toBe(textRecord(FILE, page('One.', 'Two.', 'Trois.')));
  expect(takes(page('One.', 'Ours.', 'Three.'), file, record)).toEqual(['asks', 'project']);
});

it('says of a place with no record that nothing knows the text of before', () => {
  const texts = { project: page('One.', 'Ours.'), file: page('---\na: b\n---', 'One.', 'Theirs.') };
  const record = sharedRecord(FILE, texts, undefined, false);
  expect(record).toMatch(/^\? \w+ \?$/);
  expect(takes(texts.project, texts.file, record)).toEqual(['asks']);
});

it('keeps the front matter that both share, and else that of the record', () => {
  const [one, two] = ['---\na: 1\n---', '---\na: 2\n---'].map((front) => page(front, 'One.'));
  const was = textRecord(FILE, one!);
  expect(sharedRecord(FILE, { project: two!, file: two! }, was, false)).toBe(
    textRecord(FILE, two!),
  );
  expect(sharedRecord(FILE, { project: one!, file: two! }, was, false)).toBe(was);
});

it('keeps the lines of a paragraph that both share', () => {
  const file = page('One.\nTwo.', 'Three.');
  const texts = { project: page('One.\nTwo.', 'Drei.'), file };
  expect(sharedRecord(FILE, texts, textRecord(FILE, file), false)).toBe(textRecord(FILE, file));
});

it('has a part that both sides got since the record, beside one that stays open', () => {
  const texts = { project: page('New.', 'Ours.'), file: page('One.', 'New.') };
  const record = sharedRecord(FILE, texts, textRecord(FILE, page('One.')), false);
  expect(record).toContain(textRecord(FILE, page('New.')).split(' ').at(-1)!);
});

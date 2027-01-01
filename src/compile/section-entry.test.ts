import { describe, expect, it } from 'vite-plus/test';
import { fixtureProject } from '../../test/fixture.ts';
import { ITEMS } from '../../test/compile-project.ts';
import { BoundText } from '../rtf/bound-text.ts';
import { compileInput, readModel } from '../project/model.ts';
import { UnsupportedError } from '../project/unsupported.ts';
import { compileContentsAsync } from './compile-contents.ts';
import { counted } from './note-definitions.ts';
import { inItemAsync, preparedSection, sectionEntry } from './section-entry.ts';

const input = compileInput(await readModel(await fixtureProject({ items: ITEMS })));
const [part, intro] = await compileContentsAsync(input);
const entry = (listed: NonNullable<typeof part>) =>
  sectionEntry(input, listed, counted([]), async (rendered) => rendered.text);

describe('sectionEntry', () => {
  it('renders an item in its layout, with its name and level', async () => {
    const section = await entry(intro!);
    expect(section).toMatchObject({ name: 'Intro', level: 2 });
    expect(section.text.text).toContain('Hello');
  });

  it('gives a folder the layout of its section type', async () => {
    expect((await entry(part!)).layout).toMatchObject({ id: 'L-HEADING', name: 'Heading' });
  });
});

describe('preparedSection', () => {
  it('fills the section with what the finish gives, bound to its item', async () => {
    const section = await entry(intro!);
    const prepared = await preparedSection(input, section, async () => BoundText.of('done'));
    expect(prepared.text.text).toBe('done');
    expect(prepared.lateSuffix).toBeUndefined();
  });
});

/** A run that stops on something unsupported. */
async function unsupported(): Promise<never> {
  throw new UnsupportedError('a thing', 'Take it out.');
}

describe('inItemAsync', () => {
  it('gives what the run gives', async () => {
    expect(await inItemAsync(input, intro!.item, async () => 7)).toBe(7);
  });

  it('names the item an unsupported stop is in', async () => {
    await expect(inItemAsync(input, intro!.item, unsupported)).rejects.toThrow(
      'Unsupported: a thing in "Intro" (INTRO). Take it out.',
    );
  });

  it('passes any other error on as it is', async () => {
    const error = new Error('other');
    const stop = () =>
      inItemAsync(input, intro!.item, async () => {
        throw error;
      });
    await expect(stop()).rejects.toBe(error);
  });
});

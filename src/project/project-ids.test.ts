import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles } from '../../test/fixture.ts';
import { openInMemory } from './project.ts';
import { derivedIds, freeId, randomIds } from './project-ids.ts';
import type { IdSource } from './project-ids.ts';
import { newProjectFromSection } from './section-copy.ts';

/** A version 8 UUID in capitals, as `derivedIds` gives. */
const DERIVED = /^[0-9A-F]{8}-[0-9A-F]{4}-8[0-9A-F]{3}-[89AB][0-9A-F]{3}-[0-9A-F]{12}$/;
/** Any UUID in capitals. */
const UUID = /^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/;

/** When the projects are made. */
const NOW = new Date(2026, 10, 6, 12);

/** The source: a Package folder with two pages. */
async function source() {
  const { dir, files } = fixtureFiles({
    items: [
      {
        id: 'PKG',
        title: 'Package',
        type: 'Folder',
        children: [
          { id: 'INTRO', title: 'Intro', text: 'Words.' },
          { id: 'USAGE', title: 'Usage', text: 'More words.' },
        ],
      },
    ],
  });
  return await openInMemory(dir, files);
}

/** Each file of a project made from the Package section, by its path, with these IDs. */
async function made(ids?: IdSource) {
  const { project } = await newProjectFromSection(
    await source(),
    'PKG',
    '/work',
    'Package',
    'Adas-Mac',
    undefined,
    NOW,
    ids,
  );
  return project.files.all();
}

describe('derivedIds', () => {
  it('gives the same ID for the same seed and the same use, each time', () => {
    const id = derivedIds('PKG')('identifier');
    expect(id).toMatch(DERIVED);
    expect(derivedIds('PKG')('identifier')).toBe(id);
    expect(derivedIds('PKG')('modId')).not.toBe(id);
    expect(derivedIds('OTHER')('identifier')).not.toBe(id);
  });
});

describe('freeId', () => {
  it('gives the same ID for the same seed, and another where one holds it', () => {
    const id = freeId('Code Block js', new Set());
    expect(id).toMatch(DERIVED);
    expect(freeId('Code Block js', new Set(['X']))).toBe(id);
    const next = freeId('Code Block js', new Set([id]));
    expect(next).toMatch(DERIVED);
    expect(next).not.toBe(id);
    expect(freeId('Code Block js', new Set([id, next]))).not.toBe(next);
  });
});

describe('randomIds', () => {
  it('gives a new UUID each time', () => {
    const id = randomIds('identifier');
    expect(id).toMatch(UUID);
    expect(randomIds('identifier')).not.toBe(id);
  });
});

describe('a project made from a section with derived IDs', () => {
  it('is byte for byte the same each time it is made', async () => {
    const one = await made(derivedIds('PKG'));
    const other = await made(derivedIds('PKG'));
    expect([...other.keys()]).toEqual([...one.keys()]);
    expect(
      [...one].filter(([file, bytes]) => !Buffer.from(other.get(file)!).equals(bytes)),
    ).toEqual([]);
  });

  it('takes random IDs by default, so two differ', async () => {
    const scrivx = '/work/Package.scriv/Package.scrivx';
    expect(Buffer.from((await made()).get(scrivx)!).equals((await made()).get(scrivx)!)).toBe(
      false,
    );
  });
});

import { describe, expect, it } from 'vite-plus/test';
import { fixtureProject } from '../../test/fixture.ts';
import { readModel } from '../project/model.ts';
import { compileModel } from './compile.ts';
import type { CompileOptions } from './compile.ts';

/** The compile's metadata block, where the settings name these authors, with an author given or not. */
async function metadataBlock(authors: string[], author?: string) {
  const project = await fixtureProject({
    items: [],
    compile: ({ projectSettings: { metadata } }) => {
      metadata!.authors = authors.map((name) => ({ name }));
    },
  });
  return await compileModel(await readModel(project), author === undefined ? {} : { author });
}

describe('<$author> in a compile', () => {
  it("takes the metadata's first author, as Scrivener's compile does, over the author given", async () => {
    expect(await metadataBlock(['Ann', 'Bo'], 'Ada')).toBe(
      '---\ntitle: Fixture  \nauthor: Ann\n---\n\n',
    );
  });

  it('takes the author given where the metadata names none, as Author Information fills it', async () => {
    expect(await metadataBlock([''], 'Ada')).toBe('---\ntitle: Fixture  \nauthor: Ada\n---\n\n');
    expect(await metadataBlock([], 'Ada')).toBe('---\ntitle: Fixture  \nauthor: Ada\n---\n\n');
  });

  it('is empty when neither the metadata nor the caller names an author', async () => {
    expect(await metadataBlock([''])).toBe('---\ntitle: Fixture  \nauthor:\n---\n\n');
  });
});

/** A document that names the author by forename and surname, where the metadata gives these names. */
async function namesCompiled(
  names: { forename?: string; surname?: string },
  options: CompileOptions,
) {
  const project = await fixtureProject({
    items: [{ id: 'A', title: 'First', text: '<$forename> <$surname> (<$initial>)' }],
    compile: ({ projectSettings: { metadata } }) => {
      Object.assign(metadata!, names);
    },
  });
  return await compileModel(await readModel(project), options);
}

describe('<$forename> and <$surname> in a compile', () => {
  it('take the names given where the metadata has none, as Author Information fills them', async () => {
    expect(await namesCompiled({}, { forename: 'Ada', surname: 'Byron' })).toContain(
      'Ada Byron (A)',
    );
  });

  it("take the metadata's names over the names given", async () => {
    const options = { forename: 'Ada', surname: 'Byron' };
    expect(await namesCompiled({ forename: 'Mary', surname: 'Shelley' }, options)).toContain(
      'Mary Shelley (M)',
    );
    expect(await namesCompiled({ forename: 'Mary' }, options)).toContain('Mary Byron (M)');
  });
});

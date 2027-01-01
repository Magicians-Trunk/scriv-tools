import { describe, expect, it } from 'vite-plus/test';
import type { ItemSpec } from '../../test/binder-items.ts';
import { bareSections } from '../../test/changed-back.ts';
import { LINKS, linkTo, mmd, multiMarkdown, titled } from '../../test/compile-project.ts';
import { fixtureProject } from '../../test/fixture.ts';
import { readModel } from '../project/model.ts';
import { compiledPieces } from './item-compile.ts';
import type { Scrformat } from './scrformat.ts';

/** Bare titled sections, whose links go to GitHub's anchors. */
function anchored(format: Scrformat) {
  titled(false)(format);
  bareSections(format);
  mmd(format).usePandocSyntax = true;
}

const page = (id: string, title: string, targetfile: string, text = 'words'): ItemSpec => ({
  id,
  title,
  text,
  custom: { targetfile },
});

const ITEMS = [
  page('A', 'Alpha', 'a.md', `${linkTo('B', 'one')} ${linkTo('C', 'two')} ${linkTo('D', 'three')}`),
  page('D', 'Delta', 'a.md'),
  page('B', 'Beta', 'docs/b.md'),
  page('C', 'Gamma', 'docs/b.md'),
];

/** The addresses that the compile writes for the links of the first item. */
async function linksOfA(format: (format: Scrformat) => void, field: string | undefined) {
  const model = await readModel(await fixtureProject({ items: ITEMS, format, compile: LINKS }));
  return (await compiledPieces(model, { field })).links.get('A');
}

describe('the addresses that a compile writes for the links of an item', () => {
  it('are those of the files and headings that they go to', async () => {
    expect(await linksOfA(anchored, 'targetfile')).toEqual(
      new Map([
        ['B', 'docs/b.md'],
        ['C', 'docs/b.md#gamma'],
        ['D', '#delta'],
      ]),
    );
  });

  it('are none for links to a label', async () => {
    expect(await linksOfA(multiMarkdown(anchored), undefined)).toBeUndefined();
  });
});

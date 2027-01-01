/**
 * A compile warns of each item that uses a style which the project's list of styles does not have, as
 * a merge can leave it.
 */
import { describe, expect, it } from 'vite-plus/test';
import { linkTo } from '../../test/compile-project.ts';
import { fixtureProject, STYLES } from '../../test/fixture.ts';
import type { FixtureOptions } from '../../test/fixture.ts';
import { codeSpan, PARA } from '../../test/rtf-builder.ts';
import { readModel } from '../project/model.ts';
import { findItem, indexBinder } from '../project/project.ts';
import { compileModel, readText } from './compile.ts';
import type { CompileOptions } from './compile.ts';
import type { CompileWarning } from './compile-contents.ts';

const GONE = 'S-GONE';

/** Text in the style that the list does not have. */
const gone = (words: string) => codeSpan(0, words);

/** The warning of a style that the list does not have, in the item whose ID is its title. */
const unlisted = (item: string, id = GONE): CompileWarning => ({
  message: `"${item}" uses a style that the project's list of styles does not have, so its text compiles in no style. The ID of the style is ${id}. Add the style to the project again, or put the text in another style.`,
  item,
});

/** Two warnings in the order of their items. */
const byItem = (one: CompileWarning, other: CompileWarning) => one.item!.localeCompare(other.item!);

/** The text and the warnings of a compile of a project. */
async function warningsOf(options: FixtureOptions, group?: CompileOptions['group']) {
  const warnings: CompileWarning[] = [];
  const onWarning = (warning: CompileWarning) => void warnings.push(warning);
  const model = await readModel(await fixtureProject(options));
  const text = await compileModel(model, { onWarning, ...(group ? { group } : {}) });
  return { text, warnings };
}

describe('the warning of a style that the list of styles does not have', () => {
  it('names each item that uses it, once for each style', async () => {
    const { text, warnings } = await warningsOf({
      items: [
        { id: 'A', title: 'A', text: `${gone('one')} ${gone('two')}`, styles: [GONE] },
        {
          id: 'B',
          title: 'B',
          text: `${codeSpan(0, 'in')}${PARA}${codeSpan(1, 'out')}${codeSpan(2, 'far')}`,
          styles: [STYLES.codeSpan, GONE, 'S-OTHER'],
        },
        { id: 'C', title: 'C', text: 'none' },
      ],
    });
    expect(text).toContain('one two');
    expect(warnings).toEqual([unlisted('A'), unlisted('B'), unlisted('B', 'S-OTHER')]);
  });

  it('names the document that holds the text, once, when others include it', async () => {
    const { warnings } = await warningsOf({
      items: [
        { id: 'A', title: 'A', text: linkTo('X', '<$include>') },
        { id: 'B', title: 'B', text: linkTo('X', '<$include>') },
      ],
      topLevel: [{ id: 'X', title: 'X', text: gone('one'), styles: [GONE] }],
    });
    expect(warnings).toEqual([unlisted('X')]);
  });

  it('names the document that holds the text where a layout includes it', async () => {
    const { warnings } = await warningsOf({
      items: [{ id: 'A', title: 'A', text: 'one' }],
      topLevel: [{ id: 'X', title: 'X', text: gone('one'), styles: [GONE], section: 'T-HEADING' }],
      format: ({ sectionLayouts }) => {
        const layout = sectionLayouts.find(({ name }) => name === 'Text Section')!;
        layout.titles = { prefix: { text: '<$include:X> ' } };
      },
    });
    expect(warnings).toEqual([unlisted('X')]);
  });

  it('comes from the metadata document, and not from an item outside the compile group', async () => {
    const items = [
      { id: 'M', title: 'Metadata', text: `Subject: ${gone('s')}`, styles: [GONE] },
      { id: 'A', title: 'A', text: gone('one'), styles: [GONE] },
      { id: 'B', title: 'B', text: gone('two'), styles: [GONE] },
    ];
    const metadata = { ...unlisted('Metadata'), item: 'M' };
    expect((await warningsOf({ items })).warnings.toSorted(byItem)).toEqual([
      unlisted('A'),
      unlisted('B'),
      metadata,
    ]);
    const { warnings } = await warningsOf({ items }, { kind: 'selection', ids: ['B'] });
    expect(warnings).toEqual([unlisted('B')]);
  });

  it('comes from one document alone, and needs a caller that hears it', async () => {
    const project = await fixtureProject({
      items: [{ id: 'A', title: 'A', text: gone('one'), styles: [GONE] }],
    });
    const item = findItem(indexBinder(project.binder), 'A');
    const warnings: CompileWarning[] = [];
    const onWarning = (warning: CompileWarning) => void warnings.push(warning);
    const model = await readModel(project);
    expect(await readText(model, item, { onWarning })).toContain('one');
    expect(warnings).toEqual([unlisted('A')]);
    expect(await readText(model, item)).toContain('one');
  });

  it('does not come for a marker that numbers no style of the document', async () => {
    const { warnings } = await warningsOf({
      items: [{ id: 'A', title: 'A', text: codeSpan(4, 'one'), styles: [STYLES.codeSpan] }],
    });
    expect(warnings).toEqual([]);
  });
});

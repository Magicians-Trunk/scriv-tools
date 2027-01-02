import { describe, expect, it } from 'vite-plus/test';
import type { ItemSpec } from '../../test/binder-items.ts';
import { layouts, titled } from '../../test/compile-project.ts';
import { fixtureProject } from '../../test/fixture.ts';
import { annotation, footnote, struck } from '../../test/rtf-builder.ts';
import { binderIndex } from '../project/held-index.ts';
import { readModel } from '../project/model.ts';
import { LEAVES_OUT } from '../steps/runs-back.ts';
import { reasonsHeld } from './held-reasons.ts';
import type { NoMapBack } from './no-map-back.ts';
import type { Scrformat } from './scrformat.ts';

/** A reason of each step that an item has to hold something for, after one that always applies. */
const REASONS: NoMapBack[] = [
  { reason: 'compiles-otherwise' },
  ...LEAVES_OUT.map((option): NoMapBack => ({ reason: 'left-out', option })),
  { reason: 'placeholders' },
];

/** The reasons for changes to an item, without the one that always applies. */
async function held(
  spec: ItemSpec,
  brought: string[] = [],
  format: (format: Scrformat) => void = titled(false),
  hasLayout = true,
) {
  const read = await readModel(await fixtureProject({ items: [{ id: 'A', ...spec }], format }));
  const model = hasLayout
    ? read
    : { ...read, assignment: { ...read.assignment, layouts: new Map() } };
  const item = binderIndex(model.project.binder).byId.get('A')!;
  const [first, ...others] = await reasonsHeld(model, item, brought, REASONS);
  expect(first).toEqual(REASONS[0]);
  return others.map((each) => ('option' in each ? each.option : each.reason));
}

/** Titles with a placeholder before them. */
function numbered(format: Scrformat): void {
  titled(false)(format);
  layouts(format).textSection.titles = { prefix: { text: '<$n> ' } };
}

const ALL = [...LEAVES_OUT, 'placeholders'];
const comment = (isFootnote: boolean) => ({ id: 'N', text: 'n', footnote: isFootnote });

describe('reasonsHeld', () => {
  it.each<[string, ItemSpec, string[]]>([
    ['plain text', { title: 'One', text: 'word' }, []],
    ['no title', { text: 'word' }, []],
    ['an annotation', { text: `word${annotation('n')}` }, ['removeAnnotations']],
    ['an annotation in its notes', { notes: `word${annotation('n')}` }, ['removeAnnotations']],
    ['a comment', { text: 'a word', comment: comment(false) }, ['removeComments']],
    ['a footnote', { text: `word${footnote('n')}` }, ['removeFootnotes']],
    ['a linked footnote', { text: 'a word', comment: comment(true) }, ['removeFootnotes']],
    ['struck text', { text: `word ${struck('n')}` }, ['deleteStruckThrough']],
    ['a placeholder', { text: 'word <$title>' }, ALL],
    ['a placeholder in its synopsis', { synopsis: '<$title>' }, ALL],
  ])('gives the reasons of what the item holds: %s', async (_, spec, reasons) => {
    expect(await held(spec)).toEqual(reasons);
  });

  it('counts a placeholder that a change brings', async () => {
    expect(await held({ text: 'word' }, ['new words'])).toEqual([]);
    expect(await held({ text: 'word' }, ['new <$title>'])).toEqual(ALL);
  });

  it('counts a footnote and struck text that a change brings', async () => {
    expect(await held({ text: 'word' }, ['a[^cf1]'])).toEqual(['removeFootnotes']);
    expect(await held({ text: 'word' }, ['~~a~~'])).toEqual(['deleteStruckThrough']);
  });

  it('counts a placeholder that the layout writes with the title', async () => {
    expect(await held({ text: 'word' }, [], numbered)).toEqual(ALL);
    expect(await held({ text: 'word' }, [], numbered, false)).toEqual([]);
  });
});

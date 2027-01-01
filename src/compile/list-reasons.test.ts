import { describe, expect, it } from 'vite-plus/test';
import { fixtureProject } from '../../test/fixture.ts';
import { readModel } from '../project/model.ts';
import { innerItemReasons } from './list-reasons.ts';

const NESTED = '* one\n    * inner\n* two\n';

/** Why a change to all of a file stays out, where its text is in a list style with these levels. */
async function reasons(markdown: string, lists: string[], style = 'Listed', indent?: '4') {
  const project = await fixtureProject({
    items: [{ id: 'A', title: 'A', text: 'one' }],
    styles: [{ name: 'Listed', id: 'S-LISTED', type: 'Para', lists }],
  });
  const model = await readModel(project);
  if (indent !== undefined) {
    model.format.markdown = { listIndent: indent };
  }
  const change = { part: { kind: 'layout' as const }, now: { start: 0, end: markdown.length } };
  return innerItemReasons(model, markdown, [change], new Set([style])).map(({ why }) => why);
}

describe('why a change to an inner item in a list style stays out', () => {
  it('says that the compile writes it with no indent, and how to keep the indent', async () => {
    expect(await reasons(NESTED, ['{disc}'])).toEqual([expect.stringContaining('--list-indent 4')]);
  });

  it('says nothing where the compile writes each level of the list', async () => {
    expect(await reasons('* one\n* two\n', ['{disc}'])).toEqual([]);
    expect(await reasons(NESTED, ['{disc}', '{circle}'])).toEqual([]);
    expect(await reasons(NESTED, ['{disc}'], 'Listed', '4')).toEqual([]);
  });

  it('says nothing of text in no list style', async () => {
    expect(await reasons(NESTED, ['{disc}'], 'Block Quote')).toEqual([]);
  });
});

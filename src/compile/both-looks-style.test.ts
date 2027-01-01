import { describe, expect, it } from 'vite-plus/test';
import { fixtureProject } from '../../test/fixture.ts';
import type { FixtureOptions } from '../../test/fixture.ts';
import { styleLook } from '../project/project-styles.ts';
import { addBothLooksStyle } from './both-looks-style.ts';
import { findFormatFile } from './compile-format.ts';
import { readFormatDesign } from './format-design.ts';
import type { Scrformat } from './scrformat.ts';

const OWN = {
  name: 'Strong',
  id: 'F-STRONG',
  type: 'Char',
  prefix: '<b>',
  suffix: '</b>',
} as const;

/** The styles of a project and of its format, before and after both get the style. */
async function added(options: Partial<FixtureOptions> = {}) {
  const project = await fixtureProject({
    items: [{ id: 'A', title: 'First', text: 'one' }],
    format: ({ styles }: Scrformat) => void styles!.push(OWN),
    ...options,
  });
  const found = await findFormatFile(project);
  const before = readFormatDesign(found);
  addBothLooksStyle(project, found);
  return { project, before, after: readFormatDesign(found) };
}

describe('the style of bold with italics, for a project from before it', () => {
  it('comes to the project and its format, and leaves the rest of the format', async () => {
    const { project, before, after } = await added();
    const style = project.styles.find(({ name }) => name === 'Strong Emphasis')!;
    expect(styleLook(style)).toMatchObject({ bold: true, italic: true });
    expect(after.styles.at(-1)).toMatchObject({
      name: 'Strong Emphasis',
      type: 'Char',
      prefix: '***',
      suffix: '***',
    });
    expect({ ...after, styles: after.styles.slice(0, -1) }).toEqual(before);
  });

  it('comes only where it is missing', async () => {
    const { project, before, after } = await added({
      styles: [{ name: 'Strong Emphasis', id: 'S-BOTH', type: 'Char' }],
      format: ({ styles }: Scrformat) =>
        void styles!.push({ ...OWN, name: 'Strong Emphasis', prefix: '___', suffix: '___' }),
    });
    expect(project.styles.filter(({ name }) => name === 'Strong Emphasis')).toHaveLength(1);
    expect(after).toEqual(before);
  });
});

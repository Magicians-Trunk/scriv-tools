import { describe, expect, it } from 'vite-plus/test';
import { fixtureProject } from '../../test/fixture.ts';
import { addStylesheetStyle, changeStylesheetStyle } from './list-styles.ts';

describe('a change to a stylesheet style', () => {
  it('changes nothing when its shortcut does not fit, so the style keeps its name', async () => {
    const project = await fixtureProject({ items: [] });
    expect(() =>
      changeStylesheetStyle(project, 'Marked', { name: 'Aside', next: 'Marked', shortcut: '12' }),
    ).toThrow('A shortcut is one digit, or "" for none.');
    const marked = project.styles.find(({ name }) => name === 'Marked');
    expect(marked).toBeDefined();
    expect(marked).not.toHaveProperty('next');
    expect(project.styles.some(({ name }) => name === 'Aside')).toBe(false);
  });

  it('changes nothing when its new name is taken, so the style keeps its next style', async () => {
    const project = await fixtureProject({ items: [] });
    expect(() =>
      changeStylesheetStyle(project, 'Marked', { name: 'Block Quote', next: 'Marked' }),
    ).toThrow('already');
    expect(project.styles.find(({ name }) => name === 'Marked')).not.toHaveProperty('next');
  });
});

describe('a new stylesheet style', () => {
  it('is one for code with words on its fence, by that name', async () => {
    const project = await fixtureProject({ items: [] });
    addStylesheetStyle(project, 'Code Block with Fence Line');
    const names = project.styles.map(({ name }) => name);
    expect(names).toEqual(expect.arrayContaining(['Code Block with Fence Line', 'Fence Line']));
  });
});

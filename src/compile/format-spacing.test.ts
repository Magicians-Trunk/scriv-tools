import { describe, expect, it } from 'vite-plus/test';
import { heldFixture } from '../../test/held-fixture.ts';
import { openInMemory } from '../project/project.ts';
import { plainDocument } from '../document/document.ts';
import { changeLayout } from './layout-changes.ts';
import { setStyleSpacing } from './format-spacing.ts';

/** A project whose format has a layout written with no formatting: "CHECK New Layout". */
const { dir, held } = heldFixture('check-editor.scriv');
const LAYOUT = 'CHECK New Layout';

describe('a layout with no formatting', () => {
  it('refuses an override, having no formatting to override with', async () => {
    await expect(async () =>
      changeLayout(await openInMemory(dir, held()), LAYOUT, { overrideFormatting: true }),
    ).rejects.toThrow(`The layout "${LAYOUT}" has no formatting to override with.`);
  });

  it('refuses spacing, having no text formatting to space', async () => {
    await expect(async () =>
      changeLayout(await openInMemory(dir, held()), LAYOUT, { textSpaceAfter: 240 }),
    ).rejects.toThrow(`The layout "${LAYOUT}" has no text formatting to space.`);
  });
});

describe('a paragraph style with no paragraph in its formatting', () => {
  const refusal = 'The style "Aside" has no paragraph formatting of its own to space.';

  it('refuses spacing, having no formatting at all', () => {
    const style = { name: 'Aside', id: 'A', type: 'Para' };
    expect(() => setStyleSpacing(style, { spaceAfter: 240 })).toThrow(refusal);
  });

  it('refuses spacing, where its sample holds no paragraph to hold it', () => {
    const style = { name: 'Aside', id: 'A', type: 'Para', format: plainDocument('') };
    expect(() => setStyleSpacing(style, { spaceBefore: 120 })).toThrow(refusal);
  });
});

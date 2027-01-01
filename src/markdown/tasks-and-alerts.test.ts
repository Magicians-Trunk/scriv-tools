import { describe, expect, it } from 'vite-plus/test';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import { markdownWithRefused, takeMarkdown } from './markdown-taken.ts';
import { readMarkdownParts } from './markdown-parts.ts';
import { paragraphsMarkdown } from './paragraph-blocks.ts';
import { styleRoles } from './style-mapping.ts';

const ROLES = { ...styleRoles({ styles: [] }), alerts: { Tip: 'TIP', Note: 'NOTE' } };

/** The paragraphs that some Markdown makes of others, as an editor of the Markdown takes them. */
function taken(markdown: string, before: WrittenParagraph[] = []) {
  const shown = readMarkdownParts(paragraphsMarkdown(before, ROLES));
  return takeMarkdown(readMarkdownParts(markdown), before, ROLES, { shown }).paragraphs;
}

const item = (text: string, level = 0): WrittenParagraph => ({
  text: [{ text }],
  list: { ordered: false, level },
});
const styled = (style: string, text: string): WrittenParagraph => ({ style, text: [{ text }] });

describe('a task in the Markdown of a document', () => {
  it('shows its box with no backslash, at each level, and reads back as it was', () => {
    const tasks = [item('[ ] Find the pot'), item('[x] Fill *it*  ', 1), item('[X] ')];
    const markdown = paragraphsMarkdown(tasks, ROLES);
    expect(markdown).toBe('* [ ] Find the pot\n  * [x] Fill \\*it\\*  \n* [X] \n');
    expect(taken(markdown, tasks)).toEqual(tasks);
  });

  it("stands after the project's own mark of a bulleted item", () => {
    const roles = { ...ROLES, listMark: '-' as const };
    const tasks = [item('[ ] Find the pot'), item('Fill it', 1)];
    expect(paragraphsMarkdown(tasks, roles)).toBe('- [ ] Find the pot\n  - Fill it\n');
    const refused = [
      { source: '<div>a</div>', start: 0, end: 12, at: 2, over: [], reason: 'It has no place.' },
    ];
    expect(markdownWithRefused(tasks, roles, refused)).toBe(
      '- [ ] Find the pot\n  - Fill it\n\n<div>a</div>\n',
    );
  });

  it('is only what starts an item: a bracket elsewhere keeps its backslash', () => {
    const words: WrittenParagraph[] = [
      item('Find [ ] the pot'),
      { ...item(''), text: [{ text: 'Now ', bold: true }, { text: '[ ] later' }] },
      { text: [{ text: '[ ] No item' }] },
    ];
    expect(paragraphsMarkdown(words, ROLES)).toBe(
      '* Find \\[ ] the pot\n* **Now** \\[ ] later\n\n\\[ ] No item\n',
    );
  });
});

describe('an alert in the Markdown of a document', () => {
  it('shows the line of its kind, apart from a quote and from another alert', () => {
    const text = [
      styled('Tip', 'Warm it.'),
      styled('Tip', 'Again.'),
      styled(ROLES.quote, 'Said.'),
      styled('Note', 'Look.'),
    ];
    const markdown = paragraphsMarkdown(text, ROLES);
    expect(markdown).toBe(
      '> [!TIP]\n> Warm it.\n\n> [!TIP]\n> Again.\n\n> Said.\n\n> [!NOTE]\n> Look.\n',
    );
    expect(taken(markdown, text)).toEqual(text);
  });

  it('takes the style of the kind that a person types, in any case of its letters', () => {
    expect(taken('> [!tip]\n> Warm **it**.\n')).toMatchObject([
      { style: 'Tip', text: [{ text: 'Warm ' }, { text: 'it' }, { text: '.' }] },
    ]);
    expect(taken('> [!NOTE]\n> **Look.**\n')).toMatchObject([
      { style: 'Note', text: [{ text: 'Look.' }] },
    ]);
    const tip = [styled('Tip', 'Warm it.')];
    expect(taken('> [!NOTE]\n> Warm it.\n', tip)).toEqual([styled('Note', 'Warm it.')]);
    expect(taken('> Warm it.\n', tip)).toEqual([styled(ROLES.quote, 'Warm it.')]);
  });

  it('stays the text of a quote where no style writes its kind', () => {
    const [quote] = taken('> [!DANGER]\n> Hot.\n');
    expect(quote!.style).toBe(ROLES.quote);
    expect(quote!.text.map(({ text }) => text).join('')).toContain('[!DANGER]');
  });
});

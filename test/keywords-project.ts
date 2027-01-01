/**
 * The keywords fixture: a section layout's metadata with the item's keywords, beside a Text custom
 * field. An item with both keywords, one with them in the other order from the project's list,
 * one with none, and one with a keyword filed under another.
 */
import type { ProjectSpec } from './project-builder.ts';

const NOTE_FIELD = { id: 'note', title: 'Note' };

export const keywords: ProjectSpec = {
  title: 'Keywords Fixture',
  customFields: [NOTE_FIELD],
  keywords: [
    { id: '0', title: 'harbour', color: [0.25, 0.5, 0.75], children: [] },
    {
      id: '1',
      title: 'tide',
      color: [0.5, 0.75, 0.25],
      children: [{ id: '2', title: 'ebb', color: [0.75, 0.25, 0.5], children: [] }],
    },
  ],
  formats: [
    {
      name: 'Fixture Keywords',
      id: 'FC000000-0000-4000-8000-000000000001',
      layouts: [
        { name: 'Heading', include: 'Titles="Yes"' },
        { name: 'Text Section with Heading', include: 'Titles="Yes" MetaData="Yes" Text="Yes"' },
      ],
    },
  ],
  items: [
    {
      title: 'In List Order',
      keywords: ['0', '1'],
      custom: { [NOTE_FIELD.id]: 'first' },
      text: 'Both keywords, in the order of the list.',
    },
    {
      title: 'In Reverse Order',
      keywords: ['1', '0'],
      custom: { [NOTE_FIELD.id]: 'second' },
      text: 'Both keywords, in the other order.',
    },
    {
      title: 'No Keywords',
      custom: { [NOTE_FIELD.id]: 'third' },
      text: 'No keyword at all.',
    },
    { title: 'Filed Keyword', keywords: ['2'], text: 'A keyword filed under another.' },
  ],
};

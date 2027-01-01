/** The trials of the placeholders that a document gives. */
import { link } from '../rtf-builder.ts';
import type { PaneTrials, Setup } from '../setting-trial.ts';

/** A custom field of one type. */
const field = (type: 'Checkbox' | 'Date') =>
  ({
    scrivx: (scrivx) =>
      void scrivx.customFields.push({
        id: 'when',
        type,
        title: 'When',
        dateType: 'Short',
      }),
  }) satisfies Setup;

/** A project that lists one keyword. */
const withKeyword: Setup['scrivx'] = (scrivx) => {
  scrivx.keywords = [{ id: 'K', title: 'harbour', color: [0, 0, 0], children: [] }];
};

export const placeholdersItemsTrials = {
  escape: { base: { text: '<$title>' }, text: '\\\\<$title>' },
  nested: { base: { text: '<$n:x>' }, text: '<$n:<$title>:k><$n:<$title>:k>' },
  linked: { base: { text: '<$title>' }, text: link('scrivlnk://DRAFT', '<$title>') },
  'other-capitals': { text: '<$ParentTitle>' },
  'level-title': { text: '<$level1_title>' },
  'level-title-no-spaces': { text: '<$level1_title_no_spaces>' },
  'level-title-in-group': {
    base: {
      items: [
        {
          id: 'P',
          type: 'Folder',
          title: 'P',
          children: [{ id: 'A', title: 'Own', text: '<$level1_title>' }],
        },
      ],
    },
    options: { group: { kind: 'container', id: 'P' } },
  },
  parentposition: {
    items: [
      {
        id: 'P',
        type: 'Folder',
        title: 'P',
        children: [{ id: 'A', title: 'A', text: '<$parentposition>' }],
      },
    ],
  },
  'created-date-pattern': { text: '<$createdDate:yyyy>' },
  'modified-date-pattern': { text: '<$modifiedDate:yyyy>' },
  'custom-text': {
    base: {
      text: '<$custom:Note>',
      scrivx: (scrivx) =>
        void scrivx.customFields.push({ id: 'note', type: 'Text', title: 'Note' }),
    },
    item: { custom: { note: 'mine' } },
  },
  'custom-list': { base: { text: '<$custom:Place>' }, item: { custom: { place: '1' } } },
  'custom-checkbox': { ...field('Checkbox'), text: '<$custom:When>' },
  'custom-date': {
    base: { ...field('Date'), text: '<$custom:When>' },
    item: { custom: { when: '2026-10-05 15:02:00.00000' } },
  },
  'line-count': { text: '<$linecount>' },
  keywords: { base: { item: { keywords: ['K'] }, scrivx: withKeyword }, text: '<$keywords>' },
  'document-target': {
    scrivx: ({ binder }) => {
      for (const item of binder[0]?.children ?? []) {
        item.textSettings = {
          textSelection: [0, 0],
          target: { type: 'Words', notify: false, count: 900 },
        };
      }
    },
    text: '<$docTarget>',
  },
  // Each of these is empty, or the same, in a document that sets none.
  label: { base: { item: { label: '1' } }, text: '<$label>' },
  status: { base: { item: { status: '2' } }, text: '<$status>' },
} satisfies PaneTrials;

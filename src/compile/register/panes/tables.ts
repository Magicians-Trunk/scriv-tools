/** Scrivener's Tables pane. */
import { noEffect } from '../setting-entry.ts';
import type { PaneEntries } from '../setting-entry.ts';

export const tables = {
  stitch: {
    name: 'Stitch together adjacent tables if possible',
    pane: 'Tables',
    at: ['CompileFormat/Tables/StitchTables'],
    state: noEffect('Scrivener writes each table apart in Markdown.'),
    labels: ['Stitch together adjacent tables if possible'],
  },
  'stitch-blank-row': {
    name: 'Insert blank row between stitched-together tables',
    pane: 'Tables',
    at: [
      'CompileFormat/Tables/StitchTables@BlankRowBetween',
      'CompileFormat/Tables/BlankRowBetween',
    ],
    state: noEffect('Scrivener writes each table apart in Markdown.'),
    labels: ['Insert blank row between stitched-together tables'],
  },
  'to-images': {
    name: 'Convert tables to images with maximum width',
    pane: 'Tables',
    at: ['CompileFormat/Tables/ConvertToImages', 'CompileFormat/Tables/ConvertToImages@MaxWidth'],
    state: noEffect('Only word processor files read it.'),
    labels: ['Convert tables to images with maximum width:'],
  },
  'restrict-width': {
    name: 'Restrict width of stitched-together tables to page width',
    pane: 'Tables',
    unread: [
      'CompileFormat/Tables/StitchTables@RestrictWidth',
      'CompileFormat/Tables/RestrictWidth',
    ],
    state: noEffect('It changes the width of a table on a page.'),
    labels: ['Restrict width of stitched-together tables to page width'],
  },
} satisfies PaneEntries;

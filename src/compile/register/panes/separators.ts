/** Scrivener's Separators pane: what goes between two sections. */
import { A_RULE, IN_THE_TEXT, noEffect, NOT_PROVEN, warns, written } from '../setting-entry.ts';
import type { PaneEntries } from '../setting-entry.ts';

/** Where the files hold what this pane sets. */
const LAYOUT = 'CompileFormat/SectionLayouts/Layout';
const SEPARATORS = 'CompileFormat/SeparatorSettings';

/** What no sample shows of each separator. */
const SINGLE_RETURN =
  'No sample shows a single return after a section that ends in an empty line. The compile writes one line break there.';

export const separators = {
  'folder-before': {
    name: 'Separator before sections, folders (default)',
    pane: 'Separators',
    at: [
      `${SEPARATORS}/FolderSeparators/Before`,
      `${SEPARATORS}/FolderSeparators/Before@Type`,
      `${SEPARATORS}/FolderSeparators/Before@Use`,
    ],
    state: written('boundaries', SINGLE_RETURN),
    labels: ['Separator before sections:'],
  },
  'folder-between': {
    name: 'Separator between sections, folders (default)',
    pane: 'Separators',
    at: [
      `${SEPARATORS}/FolderSeparators/Between`,
      `${SEPARATORS}/FolderSeparators/Between@Type`,
      `${SEPARATORS}/FolderSeparators/Between@Use`,
    ],
    state: written('boundaries', SINGLE_RETURN),
    labels: ['Separator between sections:'],
  },
  'folder-after': {
    name: 'Override separator after, folders (default)',
    pane: 'Separators',
    at: [
      `${SEPARATORS}/FolderSeparators/AfterOverride`,
      `${SEPARATORS}/FolderSeparators/AfterOverride@Type`,
      `${SEPARATORS}/FolderSeparators/AfterOverride@Use`,
    ],
    state: written(NOT_PROVEN, SINGLE_RETURN),
    labels: ['Override separator after:'],
  },
  'file-before': {
    name: 'Separator before sections, files (default)',
    pane: 'Separators',
    at: [
      `${SEPARATORS}/TextSeparators/Before`,
      `${SEPARATORS}/TextSeparators/Before@Type`,
      `${SEPARATORS}/TextSeparators/Before@Use`,
    ],
    state: written('boundaries', SINGLE_RETURN),
    labels: ['Separator before sections:'],
  },
  'file-between': {
    name: 'Separator between sections, files (default)',
    pane: 'Separators',
    at: [
      `${SEPARATORS}/TextSeparators/Between`,
      `${SEPARATORS}/TextSeparators/Between@Type`,
      `${SEPARATORS}/TextSeparators/Between@Use`,
    ],
    state: written('boundaries', SINGLE_RETURN),
    labels: ['Separator between sections:'],
  },
  'file-after': {
    name: 'Override separator after, files (default)',
    pane: 'Separators',
    at: [
      `${SEPARATORS}/TextSeparators/AfterOverride`,
      `${SEPARATORS}/TextSeparators/AfterOverride@Type`,
      `${SEPARATORS}/TextSeparators/AfterOverride@Use`,
    ],
    state: written('sitting-1/links-suffix-markers', SINGLE_RETURN),
    labels: ['Override separator after:'],
  },
  'use-default': {
    name: 'Use default separators',
    pane: 'Separators',
    at: [`${LAYOUT}/Separators@UseDefault`],
    state: written('outstanding'),
    labels: ['Use default separators'],
  },
  'layout-before': {
    name: 'Separator before sections, layout',
    pane: 'Separators',
    at: [
      `${LAYOUT}/Separators/Before`,
      `${LAYOUT}/Separators/Before@Type`,
      `${LAYOUT}/Separators/Before@Use`,
    ],
    state: written('outstanding', SINGLE_RETURN),
    labels: ['Separator before sections:'],
  },
  'layout-between': {
    name: 'Separator between sections, layout',
    pane: 'Separators',
    at: [
      `${LAYOUT}/Separators/Between`,
      `${LAYOUT}/Separators/Between@Type`,
      `${LAYOUT}/Separators/Between@Use`,
    ],
    state: written('outstanding', SINGLE_RETURN),
    labels: ['Separator between sections:'],
  },
  'layout-after': {
    name: 'Override separator after, layout',
    pane: 'Separators',
    at: [
      `${LAYOUT}/Separators/AfterOverride`,
      `${LAYOUT}/Separators/AfterOverride@Type`,
      `${LAYOUT}/Separators/AfterOverride@Use`,
    ],
    state: written('outstanding', SINGLE_RETURN),
    labels: ['Override separator after:'],
  },
  placeholders: {
    name: 'Placeholders in a custom separator',
    pane: 'Separators',
    at: [
      `${LAYOUT}/Separators/AfterOverride`,
      `${SEPARATORS}/FolderSeparators/AfterOverride`,
      `${SEPARATORS}/TextSeparators/AfterOverride`,
    ],
    state: warns(
      'The compile leaves the placeholder as it is in the separator, since it cannot fill it in.',
    ),
    noLabel: IN_THE_TEXT,
  },
  'custom-after-run-on': {
    name: 'Custom separator after a suffix run on into a list',
    pane: 'Separators',
    at: [
      `${LAYOUT}/Separators/Before`,
      `${SEPARATORS}/FolderSeparators/Before`,
      `${SEPARATORS}/TextSeparators/Before`,
    ],
    state: warns(
      'The compile writes an empty line before the separator, as Scrivener does before * * *. No sample shows another text there.',
    ),
    noField: 'The field of each custom separator holds its text.',
    noLabel: A_RULE,
  },
  'page-break-elsewhere': {
    name: 'Page break in plain text and LaTeX files',
    pane: 'Separators',
    at: ['CompileFormat/SupportedTypes/Type'],
    state: written(
      NOT_PROVEN,
      "For LaTeX and PDF, the compile writes `\\newpage`{=latex}, which is the text in Scrivener's program. The manual names \\pagebreak. The compile stops on plain text.",
    ),
    noLabel: A_RULE,
  },
  'blank-line': {
    name: 'Blank line separator',
    pane: 'Separators',
    at: [`${LAYOUT}/BlankLineSeparator`],
    state: written('outstanding'),
    labels: ['Blank line separator:'],
  },
  'ignore-styled-blank-lines': {
    name: 'Ignore blank lines using styles',
    pane: 'Separators',
    at: [`${LAYOUT}/BlankLineSeparator@SkipStyles`],
    state: written(NOT_PROVEN),
    labels: ['Ignore blank lines using styles'],
  },
  'ignore-indents': {
    name: 'Ignore indents when centering custom separators',
    pane: 'Separators',
    unread: [
      `${LAYOUT}/Separators/RespectIndents`,
      `${SEPARATORS}/RespectIndents`,
      `${LAYOUT}/Separators/Before@RespectIndents`,
      `${LAYOUT}/Separators/Between@RespectIndents`,
      `${LAYOUT}/Separators/AfterOverride@RespectIndents`,
      `${SEPARATORS}/FolderSeparators/Before@RespectIndents`,
      `${SEPARATORS}/FolderSeparators/Between@RespectIndents`,
      `${SEPARATORS}/FolderSeparators/AfterOverride@RespectIndents`,
      `${SEPARATORS}/TextSeparators/Before@RespectIndents`,
      `${SEPARATORS}/TextSeparators/Between@RespectIndents`,
      `${SEPARATORS}/TextSeparators/AfterOverride@RespectIndents`,
      `${SEPARATORS}@RespectIndents`,
      `${LAYOUT}/Separators@RespectIndents`,
    ],
    state: noEffect('Markdown centers nothing.'),
    labels: ['Ignore indents when centering custom separators'],
  },
  font: {
    name: 'Custom separator font',
    pane: 'Separators',
    at: [`${SEPARATORS}/Font/**`],
    state: noEffect('Markdown has no fonts.'),
    labels: ['Custom separator font:'],
  },
} satisfies PaneEntries;

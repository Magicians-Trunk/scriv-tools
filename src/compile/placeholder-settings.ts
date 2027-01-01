/** Which settings hold a text whose placeholders the compile fills in, as `placeholders.ts` does. */
import type { SettingId } from './register/setting-id.ts';

/**
 * The settings that take placeholders. Of any other text setting, the compile fills in none. It writes
 * those of the author as typed, and nothing of the title of the table of contents.
 */
export const PLACEHOLDER_SETTINGS: ReadonlySet<SettingId> = new Set([
  'footnotes-comments/annotation-markers',
  'footnotes-comments/comment-format',
  'markdown-options/format-metadata',
  'metadata/abbreviated-title',
  'metadata/forename',
  'metadata/markdown-metadata',
  'metadata/surname',
  'replacements/format-with',
  'replacements/project-with',
  'section-layouts/prefix',
  'section-layouts/suffix',
  'section-layouts/title-prefix',
  'section-layouts/title-suffix',
  'separators/blank-line',
  'separators/file-after',
  'separators/file-before',
  'separators/file-between',
  'separators/folder-after',
  'separators/folder-before',
  'separators/folder-between',
  'separators/layout-after',
  'separators/layout-before',
  'separators/layout-between',
  'styles/character-style-prefix',
  'styles/character-style-suffix',
  'styles/paragraph-prefix',
  'styles/paragraph-style-prefix',
  'styles/paragraph-style-suffix',
  'styles/paragraph-suffix',
  'text-layout/document-suffix',
]);

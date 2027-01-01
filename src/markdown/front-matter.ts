/**
 * The front matter at the top of a Markdown file: a metadata block, YAML between two `---` lines,
 * as the compile writes it with Pandoc's syntax. The lines between are front matter only when
 * they read as a mapping, also with empty lines, comments and lists in it. Lines that do not read
 * as YAML are front matter where each starts an entry or carries one on, as the compile's heading
 * anchors read them. Otherwise the first `---` is a thematic break, and the file has no front
 * matter. The `yaml` package reads the lines.
 */
import { isMap, isScalar, parseDocument } from 'yaml';
import type { Scalar } from 'yaml';
import { isMetadataYaml } from '../compile/heading-anchors.ts';

/** The line that opens and closes front matter. */
const FENCE = '---';

/** A Markdown file's front matter. */
export interface MarkdownFrontMatter {
  /**
   * Each top-level field, by its key. A field holds its value as text when the value is a scalar,
   * an empty text when it has no value, and none when its value is a list or a map.
   */
  fields: Map<string, string | undefined>;
  /** Where the Markdown after the front matter starts: 0 with none. */
  end: number;
  /** Why front matter gives no fields: its YAML does not read, by the line of the file. */
  problems: string[];
}

/** No front matter: the Markdown starts at the top. */
const NONE: MarkdownFrontMatter = { fields: new Map(), end: 0, problems: [] };

/**
 * A scalar's value as text: its text, its number, or its true or false. A key with no value has
 * an empty text.
 */
const scalarText = ({ value }: Scalar): string =>
  typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
    ? String(value)
    : '';

/**
 * The front matter at the top of a Markdown file. Lines between two `---` lines that do not read
 * as a YAML mapping are no front matter, and stay Markdown.
 *
 * @param markdown - The file's text.
 * @returns Its fields, where the Markdown after it starts, and why its YAML does not read where
 *   it does not.
 */
export function frontMatter(markdown: string): MarkdownFrontMatter {
  const lines = markdown.split('\n');
  const close = lines.findIndex((line, at) => at > 0 && line.trimEnd() === FENCE);
  const yaml = lines.slice(1, close);
  if (lines[0]?.trimEnd() !== FENCE || close === -1) {
    return NONE;
  }
  const end = Math.min(lines.slice(0, close + 1).join('\n').length + 1, markdown.length);
  // The empty line stands for the fence, so that a problem names the line as the file has it.
  const document = parseDocument(['', ...yaml].join('\n'));
  if (document.errors.length > 0) {
    if (!isMetadataYaml(yaml)) {
      return NONE;
    }
    return { fields: new Map(), end, problems: document.errors.map(({ message }) => message) };
  }
  const { contents } = document;
  if (!isMap(contents)) {
    return NONE;
  }
  const fields = new Map<string, string | undefined>();
  for (const { key, value } of contents.items) {
    if (isScalar(key)) {
      fields.set(scalarText(key), isScalar(value) ? scalarText(value) : undefined);
    }
  }
  return { fields, end, problems: [] };
}

/** A text that is front matter alone, with the line end that it can lack, where Markdown can start. */
export const withLineEnd = (text: string) =>
  frontMatter(text).end === text.length && !text.endsWith('\n') && text !== '' ? `${text}\n` : text;

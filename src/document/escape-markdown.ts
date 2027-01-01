/** The escape of the typed text in a compiled text, once its text steps ran. */
import { readPlaceholders, placeholderText } from '../compile/placeholder-syntax.ts';
import type { SettingId } from '../compile/register/setting-id.ts';
import type { Edit } from '../rtf/bound-edits.ts';
import { ofKind } from '../rtf/bound-marks.ts';
import type { Mark } from '../rtf/bound-marks.ts';
import { BoundText } from '../rtf/bound-text.ts';
import { escapeMarks, lineStartEscaped, marksEscaped } from '../rtf/markdown-escapes.ts';
import type { Escape, EscapedMarks } from '../rtf/markdown-escapes.ts';

/** Whether a mark says only what the escape does to its text. */
const isForEscape = ({ kind }: Mark) => kind === 'typed' || kind === 'line-start';

/**
 * Text with the marks of its typed text escaped, what a replacement wrote there too. What a
 * placeholder wrote is Markdown, so it stays as it is.
 *
 * @param keepsShapers - Marks each escape with the setting that asks for it. Those of a star and an
 *   underscore alone come with no setting.
 */
export function escapeTyped(text: BoundText, keepsShapers = false): BoundText {
  const typed = text.marks.filter(ofKind('typed'));
  if (typed.length === 0) {
    return text;
  }
  const escapes = new Map<number, Escape & Pick<Edit, 'by'>>();
  const by = (setting: SettingId) => (keepsShapers ? { by: { settings: [setting] } } : {});
  for (const { start, end, escaped } of typed) {
    for (const escape of marksEscaped(text.text.slice(start, end), escaped)) {
      const at = start + escape.start;
      const setting = escaped === 'all' ? by('text-to-markdown/escape') : {};
      escapes.set(at, { ...escape, ...setting, start: at, end: at + 1 });
    }
  }
  for (const { start } of text.marks.filter(ofKind('line-start'))) {
    const [line = ''] = text.text.slice(start).split('\n', 1);
    const before = text.text.slice(text.text.lastIndexOf('\n', start - 1) + 1, start);
    const escape = lineStartEscaped(line, before);
    const at = start + (escape?.start ?? 0);
    if (escape && typed.some((mark) => mark.start <= at && at < mark.end)) {
      const setting = by('text-to-markdown/escape-line-start');
      escapes.set(at, { ...escape, ...setting, start: at, end: at + 1 });
    }
  }
  const marks = text.marks.filter((mark) => !isForEscape(mark));
  const edits = [...escapes.values()].toSorted((a, b) => a.start - b.start);
  return new BoundText(text.text, marks).edit(edits);
}

/** The title of an item as the words of a link to it: with the marks escaped that it `escapes`, if any. */
export const writtenTitle = (title: string, escapes?: EscapedMarks): string =>
  escapes
    ? readPlaceholders(title)
        .map((part) =>
          part.kind === 'text' ? escapeMarks(part.text, escapes) : placeholderText(part),
        )
        .join('')
    : title;

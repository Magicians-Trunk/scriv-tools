/**
 * Made-up Markdown files, the same ones for the same seed. Each word of a file is in it once, such as
 * `w12x`, so that a word that goes or comes twice shows.
 */
import { numbers } from './seeded-binders.ts';

/** A word or a placeholder of a made-up file. */
const WORD = /w\d+x|<\$\w+>/g;

/** What can start a heading's text, or a line, and read as a block of its own. */
const STARTS = [
  '',
  '',
  '',
  '1. ',
  '- ',
  '* ',
  '+ ',
  '> ',
  '# ',
  '2024) ',
  '--- ',
  '| ',
  '[a]: ',
  '<b>',
  '`',
  '"',
  '\\* ',
  '~~~ ',
];

/** The kinds of block in a made-up file. */
const BLOCKS = 16;

/** The highest level of a heading in a made-up file. */
const LEVELS = 3;

/** A made-up Markdown file: front matter or none, and up to nine blocks of any kind. */
export function randomMarkdown(seed: number): string {
  const next = numbers(seed);
  let made = 0;
  const word = () => `w${(made += 1)}x`;
  const words = () => Array.from({ length: 1 + next(3) }, word).join(' ');
  const marked = () =>
    [
      () => words(),
      () => `${word()} **${word()}** ${word()}`,
      () => `_${word()}_ ${word()}`,
      () => `${word()} \`${word()}\``,
      () => `[${word()}](a.md) ${word()}`,
      () => `__${word()}__ and *${word()}*`,
      () => `${word()} \\* ${word()} \\_ 1\\. ${word()}`,
      () => `“${word()}” — ${word()}…`,
      () => `${word()} <$n> ${word()}`,
      () => `<$wc>`,
    ][next(10)]!();
  const start = () => {
    const text = STARTS[next(STARTS.length)]!;
    return text === '`' ? `\`${word()}\` ` : text === '<b>' ? `<b>${word()}</b> ` : text;
  };
  const notes: string[] = [];
  const noted = () => {
    // The compile gives a footnote such a label too.
    const label = `${next(2) === 0 ? 'n' : 'cf'}${notes.length + next(2)}${'a'.repeat(notes.length)}`;
    const text = `${word()}[^${label}] ${word()}`;
    notes.push(`[^${label}]: ${next(3) === 0 ? `*${word()}* ` : ''}${words()}`);
    return text;
  };
  const block = () =>
    [
      () => `${'#'.repeat(1 + next(LEVELS))} ${start()}${marked()}`,
      () => `${'#'.repeat(1 + next(LEVELS))} ${words()}`,
      () => `${words()}\n${next(2) === 0 ? '===' : '---'}`,
      () => marked(),
      () => `${marked()}\n${marked()}`,
      () => `- ${marked()}\n- ${marked()}`,
      () => `* ${words()}\n\n* ${words()}\n    * ${words()}`,
      () => `1. ${words()}\n2. ${words()}\n    ${next(2) === 0 ? '1.' : '*'} ${words()}`,
      () =>
        `| ${word()} | ${word()} |\n|---|${next(2) === 0 ? '---' : ':-:'}|\n| ${marked()} | ${word()} |`,
      () => `> ${marked()}\n> ${words()}${next(2) === 0 ? `\n>\n> ${words()}` : ''}`,
      () =>
        `${next(2) === 0 ? '```ts' : '~~~'}\n${words()}\n\n  ${words()}\n`.replace(
          /^(```|~~~)[^]*$/,
          (all, fence: string) => `${all}${fence}`,
        ),
      () => `<div>\n  ${words()}\n</div>`,
      () => `${words()}  \n${words()}`,
      () => noted(),
      () => `[${word()}]: a.md\n${words()}\n${next(2) === 0 ? '===' : '---'}`,
      () => `[${word()}]: a.md\n${next(2) === 0 ? `“${words()}”` : `# ${words()}`}`,
    ][next(BLOCKS)]!();
  const front =
    next(4) === 0
      ? `---\ntitle: ${word()}\n${next(2) === 0 ? `tags:\n  - ${word()}\n` : ''}---\n\n`
      : '';
  const blocks = Array.from({ length: 1 + next(9) }, block);
  let text = front;
  for (const [at, each] of blocks.entries()) {
    text += (at === 0 ? '' : ['\n\n', '\n\n', '\n\n', '\n', '\n\n\n'][next(5)]!) + each;
  }
  text += ['\n', '\n', ''][next(3)]!;
  text += notes.map((note) => `\n\n${note}\n`).join('');
  const ended = next(3) === 0 ? text.replaceAll('\n', '\r\n') : text;
  return next(8) === 0 ? `\uFEFF${ended}` : ended;
}

/** How many times a text holds each word. */
export function wordCounts(text: string): Map<string, number> {
  const counts = new Map<string, number>();
  for (const [word] of text.matchAll(WORD)) {
    counts.set(word, (counts.get(word) ?? 0) + 1);
  }
  return counts;
}

/** The kinds of change that a person makes to a file. */
export const CHANGES = ['word', 'filled', 'added', 'gone', 'moved', 'noted'] as const;

/**
 * A file with a word changed or made a placeholder, a paragraph or a heading added, a block gone, two blocks
 * swapped, or a new footnote with new words, beside a word or in a paragraph of its own.
 */
export function changedMarkdown(
  text: string,
  kind: (typeof CHANGES)[number],
  seed: number,
): string {
  const next = numbers(seed + 1);
  if (kind === 'noted') {
    const note = '[^fresh9]: w90004x w90005x.';
    const words = [...wordCounts(text).keys()].filter((word) => word.startsWith('w'));
    const was = words[next(words.length)]!;
    const noted =
      next(2) === 0
        ? text.replace(was, () => `${was} w90003x[^fresh9]`)
        : `${text.trimEnd()}\n\nw90003x[^fresh9] w90006x.\n`;
    return `${noted.trimEnd()}\n\n${note}\n`;
  }
  if (kind === 'word' || kind === 'filled') {
    const words = [...wordCounts(text).keys()].filter((word) => word.startsWith('w'));
    const was = words[next(words.length)]!;
    return text.replace(was, () => (kind === 'word' ? was.replace('w', 'w9000') : '<$title>'));
  }
  const lineEnd = text.includes('\r\n') ? '\r\n' : '\n';
  const blocks = text.split(lineEnd + lineEnd);
  const at = next(blocks.length);
  if (kind === 'added') {
    blocks.splice(at + 1, 0, `${next(2) === 0 ? '# ' : ''}w90001x w90002x`);
  } else {
    const [gone] = blocks.splice(at, 1);
    if (kind === 'moved') {
      blocks.splice(next(blocks.length + 1), 0, gone!);
    }
  }
  return blocks.join(lineEnd + lineEnd);
}

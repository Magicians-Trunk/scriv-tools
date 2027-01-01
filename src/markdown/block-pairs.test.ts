/** Each kind of block beside each other kind, in both orders, by the rules path. */
import { describe, expect, it } from 'vite-plus/test';
import {
  blank,
  compiled,
  converting,
  fromFolder,
  ingested,
  inOwnStyle,
} from '../../test/ingested-folder.ts';
import { markdownMeaning } from './markdown-meaning.ts';

/** A block of each kind that a project can hold, and HTML, which it can't. */
const BLOCKS = {
  heading: '## Head',
  paragraph: 'Text `c` [l](https://a.example).',
  'bold paragraph': '**Bold** and *italic*',
  'bullet list': '- One\n- Two `c` **b** [l](https://a.example)',
  'nested list': '- One\n  - In\n- Two',
  'numbered list': '1. One\n2. Two',
  'loose list': '- One\n\n- Two',
  'list with a second paragraph': '- One\n\n  More\n- Two',
  code: '```js\nlet x\n```',
  'plain code': '```\nplain\n```',
  table: '| a | b |\n|---|---|\n| c | `x \\| y` |',
  quote: '> quoted text\n>\n> more',
  alert: '> [!NOTE]\n> Noted.',
  html: '<div>x</div>',
} as const;

type BlockName = keyof typeof BLOCKS;

const isBlockName = (name: string): name is BlockName => name in BLOCKS;

const NAMES = Object.keys(BLOCKS).filter(isBlockName);

/** The names of the lists of one kind, which Markdown reads as one list side by side. */
const BULLETS: readonly BlockName[] = [
  'bullet list',
  'nested list',
  'loose list',
  'list with a second paragraph',
];

const areOneList = (one: BlockName, next: BlockName) =>
  (BULLETS.includes(one) && BULLETS.includes(next)) ||
  (one === 'numbered list' && next === 'numbered list');

/** A block with each kind that can stand after it. */
const pairsOf = (one: BlockName) =>
  NAMES.filter((next) => !areOneList(one, next)).map((next) => [one, next] as const);

/** The ways to make a project that take the blocks in. */
const PROJECTS = {
  'a blank project': blank,
  'a project from the folder': fromFolder,
  'a project in the style of the files': inOwnStyle,
  'a project that converts rich text': (texts: Record<string, string>) =>
    fromFolder(texts, converting),
} as const;

type ProjectName = keyof typeof PROJECTS;

const RUNS = [
  ['GitHub', 'a blank project'],
  ['GitHub', 'a project from the folder'],
  ['GitHub', 'a project in the style of the files'],
  ['GitHub', 'a project that converts rich text'],
  ['MultiMarkdown', 'a project from the folder'],
] as const satisfies [string, ProjectName][];

/** The kinds that a format has no form for, beside HTML. */
const RAW_KINDS: Record<(typeof RUNS)[number][0], Partial<Record<BlockName, string>>> = {
  GitHub: { html: 'html' },
  MultiMarkdown: { html: 'html', alert: 'alert' },
};

/** The marks of bold and italic text, and not those of a list. */
const EMPHASIS = /\*+(?=\S)|(?<=\S)\*+/g;

describe.each(RUNS)('two blocks side by side in the %s format, in %s', (format, project) => {
  it.each(NAMES)(
    'come in with their formatting, and mean the same in the compile: %s first',
    async (first) => {
      const pairs = pairsOf(first);
      const files = Object.fromEntries(
        pairs.map(([one, next], at) => [
          `${at}.md`,
          `# H\n\nStart.\n\n${BLOCKS[one]}\n\n${BLOCKS[next]}\n\nEnd.\n`,
        ]),
      );
      const held = await PROJECTS[project](files);
      const { classification } = await ingested(held, format);
      const written = await compiled(held, format);
      const raw = RAW_KINDS[format];
      const converts = project === 'a project that converts rich text';
      expect(classification.files).toHaveLength(pairs.length);
      for (const { file, constructs } of classification.files) {
        const at = Number.parseInt(file, 10);
        const pair = pairs[at]!;
        // The compile would write the number signs of a heading twice where it converts rich text.
        const reasons = constructs
          .filter(({ style, why }) => style.by === 'raw' && !(converts && why === 'hashes'))
          .map(({ why }) => why);
        expect({ pair, reasons }).toEqual({
          pair,
          reasons: pair.flatMap((name) => raw[name] ?? []),
        });
        // The MultiMarkdown format of a new project writes no marks for bold and italic text.
        const means = (markdown: string) =>
          markdownMeaning(format === 'GitHub' ? markdown : markdown.replace(EMPHASIS, ''));
        expect({ pair, means: means(written[file]!) }).toEqual({
          pair,
          means: means(files[file]!),
        });
      }
    },
  );
});

/** Files whose sections stand apart in each way, and projects whose format writes each separator. */
import { listFormats } from '../src/compile/compile-format.ts';
import type { Scrformat } from '../src/compile/scrformat.ts';
import type { Project } from '../src/project/project.ts';
import { saveProject } from '../src/project/save.ts';

type Separator = Scrformat['separatorSettings']['textSeparators']['between'];

/** Each separator that a format can write between two sections, by its name in the table. */
export const SEPARATORS = {
  'a single return': { type: 'Single', text: '' },
  'an empty line': { type: 'Double', text: '' },
  'a page break': { type: 'PageBreak', text: '' },
  '*** on a line': { type: 'Custom', text: '***' },
  '*** with a return before it': { type: 'Custom', text: '\n***' },
  '*** with a return after it': { type: 'Custom', text: '***\n' },
  '*** with a return on each side': { type: 'Custom', text: '\n***\n' },
} satisfies Record<string, Separator>;

/** Which sections a separator goes between. The others keep a single return. */
export const PLACES = [
  'between texts',
  'before texts',
  'between folders',
  'after texts',
  'all',
  'of a layout',
  'after a layout',
] as const;

/** Has the format of a project write a separator at a place, by its name in the table or as it is. */
export async function separated(
  project: Project,
  what: keyof typeof SEPARATORS | Separator,
  place: (typeof PLACES)[number],
): Promise<void> {
  const github = (await listFormats(project)).find((each) => each.name === 'GitHub')!;
  const separator: Separator = typeof what === 'string' ? SEPARATORS[what] : what;
  const single = SEPARATORS['a single return'];
  const isAll = place === 'all';
  const settings = github.model.separatorSettings;
  settings.textSeparators = {
    ...settings.textSeparators,
    before: place === 'before texts' || isAll ? separator : single,
    between: place === 'between texts' || isAll ? separator : single,
    afterOverride: { use: place === 'after texts', ...separator },
  };
  settings.folderSeparators = {
    ...settings.folderSeparators,
    before: place === 'between folders' || isAll ? separator : single,
    between: place === 'between folders' || isAll ? separator : single,
  };
  if (place === 'of a layout' || place === 'after a layout') {
    const isAfter = place === 'after a layout';
    for (const layout of github.model.sectionLayouts) {
      layout.separators = {
        useDefault: false,
        before: isAfter ? single : separator,
        between: isAfter ? single : separator,
        afterOverride: { use: isAfter, ...separator },
      };
    }
  }
  await saveProject(project, { formats: [github] });
}

/** What stands between two sections of a file, by its kind. */
const GAPS = {
  'empty lines': ['\n', '  \n', '\n\n', '\n\n\n'],
  '*** close to a section': ['\n***\n', '\n***\n\n', '\n\n***\n'],
  'a rule apart': ['\n\n***\n\n', '\n\n***\n\n\n', '\n\n----\n\n', '\n\n***\n\n***\n\n'],
};

/** Two sections: headings of the same level and of others, texts, and blocks with a space of their own. */
const PAIRS: readonly [first: string, second: string][] = [
  ['# A\n\nx', '# B\n\ny'],
  ['# A\n\nx', '## B\n\ny'],
  ['# A\n\nx', '###### B\n\ny'],
  ['### A\n\nx', '# B\n\ny'],
  ['# A', '# B'],
  ['x', 'y'],
  ['x', '# B\n\ny'],
  ['# A\n\nx', '* b'],
  ['# A\n\n* a', '# B\n\n* b'],
  ['# A\n\n> a', '# B\n\ny'],
  ['# A\n\n| a |\n| :----- |\n| b |', '# B\n\ny'],
  ['# A\n\n```\na\n```', '# B\n\ny'],
];

const FRONT = '---\ntitle: T\n---';

/** Each file of the table that has one of some gaps, by its name. */
const filesWith = (gaps: readonly string[]): Readonly<Record<string, string>> =>
  Object.fromEntries(
    gaps
      .flatMap((gap) => [
        ...PAIRS.map(([one, two]) => `${one}${gap}${two}\n`),
        `# A\n\nx${gap}# B\n\ny${gap}## C\n\nz\n`,
        `${FRONT}${gap}# A\n\nx\n`,
        `${FRONT}${gap}x\n\n# B\n`,
        `# A\n\nx${gap.trimEnd()}\n`,
        `# A\n\nx${gap}y\n\n# B\n\nz\n`,
      ])
      .map((text, at) => [`${at}.md`, text]),
  );

/** The files of the table, by the kind of their gaps. */
export const FILES = Object.entries(GAPS).map(([kind, gaps]) => [kind, filesWith(gaps)] as const);

/** Projects with an edit of a compiled file for each kind of change that the uncompile takes in. */
import * as path from 'node:path';
import type { ItemSpec } from './binder-items.ts';
import { committed, edit, FILED, ITEMS, lossy } from './committed-files.ts';
import type { scrivTools } from './committed-files.ts';
import { layouts, LINKS } from './compile-project.ts';
import type { FixtureOptions } from './fixture.ts';
import { bare } from './round-trip.ts';
import { PARA } from './rtf-builder.ts';

const GAMMA: ItemSpec = { id: 'C', title: 'Gamma', text: 'Gee words' };
/** Three titled items. */
export const THREE = [...ITEMS, GAMMA];
/** The project's Trash. */
export const TRASH: ItemSpec = { id: 'TRASH', title: 'Trash', type: 'TrashFolder' };

const inCapitals: FixtureOptions['format'] = (format) => {
  bare(format);
  layouts(format).textSection.titles = { titleCase: 'Uppercase' };
};

/** Titled sections, each with its number before its title. */
export const numbered: FixtureOptions['format'] = (format) => {
  bare(format);
  layouts(format).textSection.titles = { prefix: { text: '<$n>. ' } };
};

/** A project whose compile writes one file, with an edit of that file. */
export const oneFile =
  (items: ItemSpec[], format: FixtureOptions['format'], ...edits: [string, string][]) =>
  async () => {
    const made = await committed(items, { fixture: { format, topLevel: [TRASH] } });
    for (const [piece, put] of edits) {
      edit(made.output, piece, put);
    }
    return made;
  };

/** A project whose file lost its second section. */
export const lostBeta = oneFile(THREE, bare, ['# Beta\n\nBee words\n\n', '']);

/** Two styles that the format writes alike, as a box. */
const BOXES = ['Aside', 'Box'];

/** A project where a new paragraph fits two styles. */
async function boxed() {
  const styles = BOXES.map((name) => ({ name, id: `S-${name}`, type: 'Para' as const }));
  const box = { type: 'Para', prefix: ':::box\n', suffix: '\n:::' };
  const made = await committed(THREE, {
    fixture: {
      styles,
      format: (format) => {
        bare(format);
        format.styles!.push(...BOXES.map((name) => ({ ...box, name, id: `F-${name}` })));
      },
    },
  });
  edit(made.output, 'Bee words', 'Bee words\n\n:::box\nIn it\n:::');
  return made;
}

const webLink = (address: string, words: string) =>
  String.raw`{\field{\*\fldinst{HYPERLINK "${address}"}}{\fldrslt ${words}}}`;

/** A project whose compile converts no links, and whose file has a link of its own and a plain one. */
const lostLink = oneFile(
  [
    ITEMS[0]!,
    {
      ...ITEMS[1]!,
      text: `See ${webLink('https://one.test', 'one')} and ${webLink('https://two.test', 'two')}`,
    },
  ],
  bare,
  ['See one', 'See [one](https://one.test)'],
);

/** The kinds of fix that each project takes, in the order to give them. None where nothing waits. */
export const KINDS: [string, string[], () => ReturnType<typeof committed>][] = [
  ['a text', [], oneFile(THREE, bare, ['Bee words', 'Bee sentences'])],
  ['a title', [], oneFile(THREE, bare, ['# Beta', '# Bravo'])],
  ['a new paragraph', [], oneFile(THREE, bare, ['Bee words', 'Bee words\n\nMore words'])],
  ['a new heading', [], oneFile(THREE, bare, ['# Gamma', '# New part\n\nNew words\n\n# Gamma'])],
  [
    'two new headings',
    [],
    oneFile(THREE, bare, ['# Gamma', '# One\n\nNew words\n\n# Two\n\nTwo words\n\n# Gamma']),
  ],
  [
    'a numbered heading',
    [],
    oneFile(THREE, numbered, ['# 3. Gamma', '# 3. New part\n\nNew words\n\n# 4. Gamma']),
  ],
  ['a section that went to the Trash', ['trash'], lostBeta],
  ['a section left out', ['exclude'], lostBeta],
  [
    'a numbered section that went',
    ['trash'],
    oneFile(THREE, numbered, ['# 2. Beta\n\nBee words\n\n# 3.', '# 2.']),
  ],
  ['a rename', ['rename'], oneFile(THREE, bare, ['# Beta\n\nBee words', '# Bravo\n\nOther text'])],
  [
    'a replaced item',
    ['replace'],
    oneFile(THREE, bare, ['# Beta\n\nBee words', '# Bravo\n\nOther text']),
  ],
  [
    'the place of a heading',
    ['heading-place', 'title-case'],
    oneFile(ITEMS, lossy, ['Bee words', 'Bee words\n\n# NEW PART\n\nNew words']),
  ],
  [
    "a title's case",
    ['title-case'],
    oneFile(ITEMS, inCapitals, ['Bee words', 'Bee words\n\n# NEW PART\n\nNew words']),
  ],
  [
    'a link',
    ['link-item'],
    async () => {
      const made = await committed(
        [...FILED, { id: 'C', text: 'Gee words', custom: { targetfile: 'b.md' } }],
        { filed: true, fixture: { format: bare, compile: LINKS } },
      );
      edit(path.join(made.output, 'a.md'), 'First words', 'First [here](b.md) words');
      return made;
    },
  ],
  [
    'a moved paragraph',
    [],
    oneFile(
      [ITEMS[0]!, { ...ITEMS[1]!, text: `Bee words${PARA}${PARA}A whole line that moves` }, GAMMA],
      bare,
      ['Bee words\n\nA whole line that moves', 'Bee words'],
      ['First words', 'First words\n\nA whole line that moves'],
    ),
  ],
  ['a style', ['style'], boxed],
  ['a link that the compile writes as its words', ['link-out'], lostLink],
  [
    'a text that the project edited too',
    [],
    async () => {
      const made = await oneFile(THREE, bare, ['Bee words', 'Bee sentences'])();
      const file = path.join(made.dir, 'Files/Data/A/content.rtf');
      edit(file, 'First words', 'First words of the project');
      return made;
    },
  ],
];

/** The report of a run, as its JSON gives the choices. */
interface Reported {
  report: { choices: { fixes: { id: string; kind: string; words: string }[] }[] };
}

/** The choices that a dry run names. */
export async function choicesOf(
  run: (...options: string[]) => ReturnType<typeof scrivTools>,
  ...given: string[]
) {
  const { stdout } = await run('--dry-run', '--json', ...given);
  const { report }: Reported = JSON.parse(stdout);
  return report.choices;
}

/** The IDs of the first fix of each kind that the choices offer, each asked once the ones before it are given. */
export async function fixesOf(
  run: (...options: string[]) => ReturnType<typeof scrivTools>,
  kinds: string[],
) {
  const given: string[] = [];
  for (const kind of kinds) {
    const choices = await choicesOf(run, ...given);
    const fix = choices.flatMap(({ fixes }) => fixes).find((each) => each.kind === kind)!;
    given.push('--fix', fix.id);
  }
  return given;
}

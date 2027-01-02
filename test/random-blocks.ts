/**
 * Made-up files of Markdown blocks, each edited once: a block goes, comes, moves or changes places
 * with another, over each way that a format and an item set two blocks apart.
 */
import { plainText } from '../src/compare/text-compare.ts';
import { listFormats } from '../src/compile/compile-format.ts';
import { readFormatDesign } from '../src/compile/format-design.ts';
import { setFormatDesign } from '../src/compile/format-edit.ts';
import type { DocumentText } from '../src/document/document.ts';
import { makeEdits } from '../src/edit/document-edits.ts';
import { EditError, isBlank, readParagraphs } from '../src/edit/edit-pieces.ts';
import type { WrittenParagraph } from '../src/edit/paragraph-edits.ts';
import { readItems, shownOf } from '../src/markdown/item-forms.ts';
import { itemEdits } from '../src/markdown/item-edits.ts';
import { styleRoles } from '../src/markdown/style-mapping.ts';
import { openInMemory } from '../src/project/project.ts';
import type { Project } from '../src/project/project.ts';
import { readModel } from '../src/project/model.ts';
import { saveProject } from '../src/project/save.ts';
import { again, itemsOf, taken } from './ingest-again.ts';
import { blank, compiled, modelOf } from './ingested-folder.ts';
import type { Blank } from './ingested-folder.ts';
import { numbers } from './seeded-binders.ts';
import { listItems, listLines, misnumbered } from './list-items.ts';
import { fileTables, holdsTables, projectTables } from './table-cells.ts';
import { uncompiled } from './uncompiled-again.ts';

/** The commands that take a changed file in, each as a function of a test. */
const COMMANDS = { 'item ingest': again, 'project uncompile': uncompiled };

/** The kinds of block, each as its Markdown with four words. */
const BLOCK_TEXTS = {
  words: ([a, b]) => `${a} ${b}`,
  marked: ([a, b]) => `*${a}* ${b}`,
  list: ([a, b]) => `* ${a}\n* ${b}`,
  numbers: ([a, b, c]) => `1. ${a}\n    * ${b}\n2. ${c}`,
  quote: ([a, b]) => `> ${a} ${b}`,
  code: ([a, b]) => `\`\`\`\n${a}\n${b}\n\`\`\``,
  heading: ([a, b]) => `### ${a} ${b}`,
  table: ([a, b, c, d]) => `| ${a} | ${b} |\n| :----- | :----- |\n| ${c} | ${d} |`,
} satisfies Record<string, (words: string[]) => string>;

/** The names of the kinds of block. */
const BLOCKS = ['words', 'marked', 'list', 'numbers', 'quote', 'code', 'heading', 'table'] as const;

/** A form of a table: its Markdown, and that of the compile, where it is another one. */
interface TableForm {
  file: string;
  compiled?: string;
}

/** The rows of a table under its heading row and its alignment row. */
const rowsUnder = (alignments: string, ...rows: string[]) =>
  ['| w9a | w9b |', `| ${alignments} |`, ...rows].join('\n');

const LEFT = ':----- | :-----';

/** The forms of a new table. */
const TABLE_FORMS: readonly TableForm[] = [
  { file: rowsUnder(LEFT, '| w9c | w9d |') },
  { file: rowsUnder('--- | ---', '| w9c | w9d |'), compiled: rowsUnder(LEFT, '| w9c | w9d |') },
  { file: rowsUnder(':-----: | -----:', '| w9c | w9d |', '| w9e | w9f |') },
  {
    file: '|w9a|w9b|\n|:-:|--:|\n|w9c|w9d|',
    compiled: rowsUnder(':-----: | -----:', '| w9c | w9d |'),
  },
  { file: rowsUnder('-----: | :-----', '| **w9c** w9d | *w9e* |') },
  { file: rowsUnder(LEFT, '| [w9c](https://example.com) | `w9d` |') },
  { file: rowsUnder(':-----: | :-----', '|  | w9c |', '| w9d |  |') },
  { file: rowsUnder(LEFT, '| w9c |'), compiled: rowsUnder(LEFT, '| w9c |  |') },
  { file: rowsUnder(':-----: | :-----') },
  { file: '| w9a |\n| -----: |\n| w9b |' },
  {
    file: `${rowsUnder(LEFT, '| w9c | w9d |')}\n\n${rowsUnder(':-----: | :-----', '| w9e | w9f |')}`,
  },
  { file: rowsUnder(LEFT, '| w9c<br>w9d | w9e |') },
  { file: rowsUnder(LEFT, '| `w9c\\|w9d` | w9e |') },
  { file: rowsUnder(LEFT, '| w9c | w9d | w9e |') },
  { file: rowsUnder(LEFT, '| ***w9c*** | w9d |') },
  { file: rowsUnder(LEFT, '| ~~w9c~~ | <b>w9d</b> |') },
];

/** The kinds of edit. */
export const BLOCK_EDITS = [
  'gone',
  'came',
  'moved',
  'swapped',
  'word',
  'listed',
  'tabled',
  'aligned',
  'relisted',
] as const;

/** The block that a file holds at least one of, for an edit that changes such a block. */
const NEEDED: { [Kind in (typeof BLOCK_EDITS)[number]]?: (typeof BLOCKS)[number] } = {
  aligned: 'table',
  relisted: 'list',
};

/** How a format and an item set blocks apart. */
interface Spacing {
  /** Whether the format turns the spacing of a paragraph into empty lines. */
  spaces: boolean;
  /** Whether the compile converts rich text to Markdown. */
  converts?: boolean;
  /** Whether empty paragraphs set the item's blocks apart, and no paragraph has spacing. */
  typed?: boolean;
  /** The empty lines that end the text of the layout, if it has any. */
  suffix?: string;
}

/** Each way that blocks are set apart, by its name. */
export const SPACINGS = {
  spaced: { spaces: true },
  unspaced: { spaces: false },
  'spaced, typed': { spaces: true, typed: true },
  'unspaced, typed': { spaces: false, typed: true },
  'spaced, rich': { spaces: true, converts: true },
  'unspaced, rich': { spaces: false, converts: true },
  'unspaced, suffix': { spaces: false, suffix: '\n\nend' },
} as const satisfies Record<string, Spacing>;

/** The names of the ways that blocks are set apart. */
export const SPACING_NAMES = [
  'spaced',
  'unspaced',
  'spaced, typed',
  'unspaced, typed',
  'spaced, rich',
  'unspaced, rich',
  'unspaced, suffix',
] as const satisfies (keyof typeof SPACINGS)[];

/** What came of one edit. */
export interface BlockResult {
  /** The edit: its seed, its kind and the blocks that it touches. */
  edit: string;
  /**
   * `in` where the project compiles to the file, `lines` where it does but for its empty lines,
   * `named` where a line says why it does not, and `silent` where nothing does. The `lines` of the
   * result can name the empty lines too.
   */
  came: 'in' | 'lines' | 'named' | 'silent';
  was: string;
  now: string;
  /** What the project compiles to after it. */
  gives: string;
  /** How many empty paragraphs the items of the file hold after it. */
  empties: number;
  lines: string[];
  /** The list items whose number in Scrivener is not the one that the file has. */
  misnumbered: string[];
  /** Whether the tables in Scrivener are those of the file, where the edit came in. */
  hasTables: boolean;
}

/** The Markdown of a made-up block, with `at` in each of its words. */
const blockText = (kind: (typeof BLOCKS)[number], at: number) =>
  BLOCK_TEXTS[kind](Array.from('abcd', (letter) => `w${at}${letter}`));

/** Sets the spacing of the GitHub format and the conversion of rich text. */
async function setSpacing(
  made: Project,
  { spaces, converts = false, suffix }: Spacing,
): Promise<void> {
  const github = (await listFormats(made)).find(({ name }) => name === 'GitHub')!;
  const design = readFormatDesign(github);
  const layouts = design.layouts.map((each) => (suffix === undefined ? each : { ...each, suffix }));
  await setFormatDesign(made, github, {
    ...design,
    layouts,
    plainTextConversion: spaces ? 'Para' : 'Off',
  });
  made.compileSettings!.projectSettings.options.convertRichTextToMmd = { convert: converts };
  await saveProject(made, { formats: [github] });
}

/** Paragraphs with no spacing, and an empty one between each two blocks. */
function typedApart(paragraphs: readonly WrittenParagraph[]): WrittenParagraph[] {
  return paragraphs.flatMap((paragraph, at) => {
    const before = paragraphs[at - 1];
    const isOne =
      before === undefined ||
      (paragraph.list !== undefined && before.list !== undefined) ||
      (paragraph.cell !== undefined && before.cell !== undefined) ||
      (paragraph.style !== undefined && paragraph.style === before.style);
    const none = { spaceBefore: 0, spaceAfter: 0 };
    return [...(isOne ? [] : [{ ...none, text: [] }]), { ...paragraph, ...none }];
  });
}

/** Sets the blocks of each item of the file apart by empty paragraphs. */
async function typeApart(project: Blank): Promise<void> {
  const opened = await openInMemory(project.dir, project.files);
  const model = await readModel(opened, 'GitHub');
  const roles = styleRoles(opened);
  const documents = new Map<string, { content: DocumentText }>();
  for (const item of await itemsOf(project, 'a.md')) {
    const [read] = await readItems(model, [item]);
    const asked = [{ item: item.id, paragraphs: typedApart(shownOf(read!, roles)) }];
    const { edits, refused } = await itemEdits(model, [read!], asked, roles);
    if (refused.length > 0) {
      throw new Error(refused[0]!.reason);
    }
    const content = structuredClone(await model.documents.promises.text(item.id));
    await makeEdits(
      opened,
      content,
      edits.map(({ edit }) => edit),
    );
    documents.set(item.id, { content });
  }
  await saveProject(opened, { documents });
}

/** The blocks of a file, and the empty lines after each. */
interface Parts {
  blocks: string[];
  between: string[];
}

/** A compiled file in its blocks, of which no text has an empty line. */
function partsOf(text: string): Parts {
  const parts = text.split(/(\n{2,})/);
  return {
    blocks: parts.filter((_, at) => at % 2 === 0),
    between: parts.filter((_, at) => at % 2 === 1),
  };
}

const joined = ({ blocks, between }: Parts) =>
  blocks.map((block, at) => `${block}${between[at] ?? ''}`).join('');

/** A table with each of its columns lined up another way. */
const realigned = (table: string, next: (below: number) => number) =>
  table.replaceAll(/:?-----:?/g, () => [':-----', ':-----:', '-----:'][next(3)]!);

/** A list with bullets in place of its numbers, and numbers in place of its bullets. */
function relisted(list: string): string {
  let count = 0;
  return list
    .split('\n')
    .map((line) => {
      if (/^\d+\. /.test(line)) {
        count = 0;
        return line.replace(/^\d+\./, '*');
      }
      if (line.startsWith('* ')) {
        count += 1;
        return line.replace('*', `${count}.`);
      }
      return line;
    })
    .join('\n');
}

/**
 * One edit of a compiled file, the same one for the same seed, with what it touches, and the file as
 * a compile writes it.
 */
function edited(
  text: string,
  kind: (typeof BLOCK_EDITS)[number],
  next: (below: number) => number,
): { now: string; written: string; what: string; table: string } {
  // The file's last line end, and the text of its layout, stay where they are.
  const end = /\n*(\n\nend)?$/.exec(text)![0];
  const { blocks, between } = partsOf(text.slice(0, -end.length || undefined));
  const at = next(blocks.length);
  const other = (at + 1 + next(Math.max(1, blocks.length - 1))) % blocks.length;
  let what = `${at}`;
  let written: string[] | undefined;
  let table = '';
  switch (kind) {
    case 'gone':
      blocks.splice(at, 1);
      between.splice(Math.min(at, between.length - 1), 1);
      break;
    case 'came': {
      const block = BLOCKS[next(BLOCKS.length)]!;
      const place = next(blocks.length + 1);
      blocks.splice(place, 0, blockText(block, 9));
      between.splice(Math.min(place, between.length), 0, '\n\n');
      what = `${block} at ${place}`;
      break;
    }
    case 'moved':
      blocks.splice(other, 0, ...blocks.splice(at, 1));
      what = `${at} to ${other}`;
      break;
    case 'swapped':
      [blocks[at], blocks[other]] = [blocks[other]!, blocks[at]!];
      what = `${at} and ${other}`;
      break;
    case 'listed': {
      // Blocks beside each other become the items of one numbered list, with a new item among them.
      const count = 1 + next(3);
      const items = blocks.slice(at, at + count).map((block) => /w\d[a-d]/.exec(block)![0]);
      items.splice(next(items.length + 1), 0, 'w9a');
      blocks.splice(at, count, items.map((item, place) => `${place + 1}. ${item}`).join('\n'));
      between.splice(at, Math.min(count, blocks.length - at) - 1);
      what = `${count} from ${at}`;
      break;
    }
    case 'tabled': {
      const form = next(TABLE_FORMS.length);
      const { file, compiled: gives = file } = TABLE_FORMS[form]!;
      const place = next(blocks.length + 1);
      written = blocks.toSpliced(place, 0, gives);
      table = file;
      blocks.splice(place, 0, file);
      between.splice(Math.min(place, between.length), 0, '\n\n');
      what = `form ${form} at ${place}`;
      break;
    }
    case 'aligned': {
      const place = blocks.findIndex((block) => /^\| /m.test(block));
      blocks[place] = realigned(blocks[place]!, next);
      what = `${place}`;
      break;
    }
    case 'relisted': {
      const list = blocks.findIndex((block) => /^(\*|1\.) /m.test(block));
      blocks[list] = relisted(blocks[list]!);
      what = `${list}`;
      break;
    }
    case 'word':
      blocks[at] = blocks[at]!.replace(/w\d[a-d]/, 'w8x');
      break;
  }
  const whole = (parts: string[]) => `${joined({ blocks: parts, between })}${end}`;
  return { now: whole(blocks), written: whole(written ?? blocks), what, table };
}

/** The lines of a text that hold words or marks, but for the empty lines of a quote. */
const wordLines = (text: string) =>
  text
    .split('\n')
    .filter((line) => !/^>? *$/.test(line))
    .join('\n');

/** What came of an edit, by what the project compiles to after it. */
function cameAs(gives: string, now: string, lines: readonly string[]): BlockResult['came'] {
  if (gives === now) {
    return 'in';
  }
  if (wordLines(gives) === wordLines(now)) {
    return 'lines';
  }
  return lines.length > 0 ? 'named' : 'silent';
}

/** How many empty paragraphs the items of the file hold. */
export async function emptyParagraphs(project: Blank): Promise<number> {
  const model = await modelOf(project, 'GitHub');
  let count = 0;
  for (const { id } of await itemsOf(project, 'a.md')) {
    const read = readParagraphs(model.project, await model.documents.promises.text(id));
    count += read.filter(({ text }) => isBlank(plainText(text))).length;
  }
  return count;
}

/** The items of the project's lists whose number in Scrivener is not the one in the file. */
const wrongNumbers = async (project: Blank) => listLines(misnumbered(await listItems(project)));

/** Makes the project that `blocksTaken` gives a copy of. */
async function takeBlocks(text: string, spacing: Spacing, make: typeof blank): Promise<Blank> {
  const project = await taken({ 'a.md': text }, (made) => setSpacing(made, spacing), make);
  if (spacing.typed) {
    await typeApart(project);
  }
  return project;
}

/** Each project that `blocksTaken` made, by what it made it from. */
const madeProjects = new Map<string, Promise<Blank>>();

/**
 * A project that took a file in once, whose format and item set its blocks apart in this way. Each
 * call gives a copy of its own, and only the first with the same file makes the project. `make` makes
 * the project, a blank one by default.
 */
export async function blocksTaken(
  text: string,
  spacing: Spacing,
  make: typeof blank = blank,
): Promise<Blank> {
  const from = JSON.stringify([text, spacing, make.name]);
  const made = madeProjects.get(from) ?? takeBlocks(text, spacing, make);
  madeProjects.set(from, made);
  const project = await made;
  return { ...project, files: project.files.copy() };
}

/** Takes one made-up file in, edits it once, and takes it in again. */
async function runBlocks(
  seed: number,
  kind: (typeof BLOCK_EDITS)[number],
  spacing: Spacing,
  command: keyof typeof COMMANDS,
): Promise<BlockResult> {
  const next = numbers(seed);
  const kinds = Array.from({ length: 3 + next(3) }, () => BLOCKS[next(BLOCKS.length)]!);
  const needed = NEEDED[kind];
  if (needed !== undefined && !kinds.includes(needed)) {
    kinds[next(kinds.length)] = needed;
  }
  const first = `${kinds.map(blockText).join('\n\n')}\n`;
  const project = await blocksTaken(first, spacing);
  const was = (await compiled(project))['a.md']!;
  const { now, written, what, table } = edited(was, kind, next);
  const edit = `${seed} ${kind} ${what} of ${kinds.join(', ')}`;
  try {
    const result = await COMMANDS[command](project, { 'a.md': now });
    const { leftOut, standing, files } = result;
    const gives = files['a.md']!;
    const lines = [...leftOut, ...standing, ...('otherwise' in result ? result.otherwise : [])];
    const came = cameAs(gives, written, lines);
    const empties = await emptyParagraphs(project);
    return {
      edit,
      came,
      was,
      now,
      gives,
      empties,
      lines,
      misnumbered: await wrongNumbers(project),
      hasTables:
        came === 'named' ||
        holdsTables(await projectTables(project), fileTables(now), fileTables(table)),
    };
  } catch (error) {
    if (error instanceof EditError) {
      const empties = await emptyParagraphs(project);
      const lines = [error.message];
      const named = { edit, came: 'named', was, now, gives: was, empties, lines } as const;
      return { ...named, misnumbered: [], hasTables: true };
    }
    throw error;
  }
}

/**
 * Takes made-up files of blocks in, one project for each, edits each once, and takes it in again.
 *
 * @param from - The first file's seed.
 * @param count - How many files.
 * @param kind - The edit that each file gets.
 * @param spacing - How the format and the item set blocks apart.
 * @param command - What takes the changed file in.
 */
export async function randomBlocks(
  from: number,
  count: number,
  kind: (typeof BLOCK_EDITS)[number],
  spacing: keyof typeof SPACINGS,
  command: keyof typeof COMMANDS,
): Promise<BlockResult[]> {
  const results: BlockResult[] = [];
  for (let seed = from; seed < from + count; seed += 1) {
    results.push(await runBlocks(seed, kind, SPACINGS[spacing], command));
  }
  return results;
}

/**
 * Made-up documents of alerts, quotes, footnotes, links, struck text and placeholders, each taken
 * into a project, compiled, and taken in once more.
 */
import type { Nodes } from 'mdast';
import { compileFiles } from '../src/compile/compile-files.ts';
import { isAlert } from '../src/markdown/meaning-kept.ts';
import { markdownTree } from '../src/markdown/markdown-tree.ts';
import { blank, FIELD, ingested, modelOf } from './ingested-folder.ts';
import type { Blank } from './ingested-folder.ts';
import { plainly } from './plain-ingest.ts';
import { numbers } from './seeded-binders.ts';

/** How a document comes in: with no classification, or by the rules. */
export type Intake = 'plain' | 'rules';

/** What came of one document. */
export interface AlertTrip {
  seed: number;
  text: string;
  /** The document that the compile writes. */
  written: string;
  /** Whether a reader reads the same in both. */
  isSame: boolean;
  /** What the ingest and the compile say of it. */
  said: string[];
  /** What stopped the ingest. */
  stops: string[];
  /** What a second ingest changes, and what the compile writes after it where that is new. */
  again: string[];
}

const FILE = 'a.md';

/** A placeholder, and what the compile fills it in with. */
const PLACEHOLDER = '<$projecttitle>';
const FILLED = 'Book';

/** A made-up document, the same one for the same seed. */
function randomAlerts(seed: number): string {
  const next = numbers(seed);
  let made = 0;
  const word = () => `w${(made += 1)}x`;
  const notes: string[] = [];
  const links: string[] = [];
  const noted = () => {
    if (notes.length === 0 || next(2) === 0) {
      notes.push(`${['n', 'cf', 'fn'][next(3)]}${notes.length + 1}`);
    }
    return `[^${notes[next(notes.length)]}]`;
  };
  const linked = () => {
    if (links.length === 0 || next(2) === 0) {
      links.push(`l${links.length + 1}`);
    }
    return `[${word()}][${links[next(links.length)]}]`;
  };
  const inline = () =>
    [
      word,
      word,
      () => `${word()}${noted()}`,
      linked,
      () => `[${word()}](https://a.example/${word()})`,
      () => `~~${word()}~~`,
      () => `~~${word()} ${PLACEHOLDER}~~`,
      () => `~~${word()} **${word()}**~~`,
      () => `**${word()}**`,
      () => `it's "${word()}"`,
      () => PLACEHOLDER,
      () => `\`${word()}\``,
    ][next(12)]!();
  const line = () => `${word()} ${Array.from({ length: 1 + next(3) }, inline).join(' ')}`;
  const quoted = () => {
    const more = [
      () => '',
      () => `\n> ${line()}`,
      () => `\n>\n> ${line()}`,
      () => `\n>\n> * ${line()}\n> * ${line()}`,
    ][next(4)]!();
    return `> ${line()}${more}`;
  };
  const kinds = ['NOTE', 'TIP', 'WARNING', 'DANGER'];
  const block = () =>
    [
      line,
      line,
      () => `${line()}\n${line()}`,
      () => `## ${line()}`,
      () => `* ${line()}\n* ${line()}`,
      quoted,
      () => `> [!${kinds[next(kinds.length)]}]\n${quoted()}`,
      () => `> [!${kinds[next(kinds.length)]}]\n${quoted()}`,
      () => `> [!${kinds[next(kinds.length)]}]\n>\n${quoted()}`,
    ][next(9)]!();
  const blocks = Array.from({ length: 1 + next(6) }, block);
  const defined = [
    ...notes.map(
      (note) => `[^${note}]: ${word()} ${next(3) === 0 ? `*${word()}* ` : ''}${word()}.`,
    ),
    ...links.map((link) => `[${link}]: https://b.example/${word()}`),
  ];
  return `# ${word()}\n\n${[...blocks, ...defined].join('\n\n')}\n`;
}

/** A word of a made-up document, each of which it holds once. */
const WORD = /w\d+x/g;

/** The words of a document that the compile does not write. */
export function wordsGone({ text, written }: AlertTrip): string[] {
  const kept = new Set(written.match(WORD));
  return [...new Set(text.match(WORD))].filter((word) => !kept.has(word));
}

/** The looks of text, which marks can give it in any order. */
const LOOKS: ReadonlySet<Nodes['type']> = new Set(['strong', 'emphasis', 'delete']);

/** What a reader reads of a document: its words with their looks, and the blocks that hold them. */
function meaning(markdown: string): string[] {
  const { children } = markdownTree(markdown);
  const notes = new Map(
    children.flatMap((node) =>
      node.type === 'footnoteDefinition' ? [[node.identifier, node] as const] : [],
    ),
  );
  const shown = (node: Nodes, looks: readonly string[]): string[] => {
    if (node.type === 'text') {
      const look = looks.toSorted().join('+');
      return node.value.split(/\s+/).flatMap((word) => (word === '' ? [] : [`${word} ${look}`]));
    }
    if (node.type === 'inlineCode') {
      return [`code ${node.value}`];
    }
    const held = node.type === 'footnoteReference' ? notes.get(node.identifier)! : node;
    const inner = 'children' in held ? held.children : [];
    if (LOOKS.has(node.type)) {
      return inner.flatMap((child) => shown(child, [...looks, node.type]));
    }
    const kind = isAlert(node, markdown) ? 'alert' : node.type;
    const address = node.type === 'link' ? ` ${node.url}` : '';
    const words = inner.flatMap((child) => shown(child, looks));
    return [`<${kind}${address}`, ...words, `${kind}>`];
  };
  return children
    .filter(({ type }) => type !== 'footnoteDefinition' && type !== 'definition')
    .flatMap((node) => shown(node, []));
}

/** The file as the compile writes it, and each warning of the compile. */
async function compiledFile(project: Blank, format: string) {
  const warned: string[] = [];
  const { files } = await compileFiles(await modelOf(project, format), FIELD, {
    onWarning: ({ message }) => void warned.push(message),
  });
  return { file: files.find(({ name }) => name === FILE)?.text ?? '', warned };
}

/** Takes the folder in, and gives what stops it, what it says and what it changes. */
async function takenIn(project: Blank, intake: Intake, format: string) {
  if (intake === 'plain') {
    const { problems, edits, added, left = [] } = await plainly(project, format);
    return { stops: problems, said: left, changes: [...added, ...edits.map(({ item }) => item)] };
  }
  try {
    const { result, classification } = await ingested(project, format);
    const { problems, otherwise = [] } = classification.files[0]!;
    const { left = [], leftOut, newItems, changedItems } = result;
    return {
      stops: [],
      said: [...problems, ...otherwise, ...left, ...leftOut],
      changes: newItems + changedItems > 0 ? [`${newItems} new, ${changedItems} changed`] : [],
    };
  } catch (stopped) {
    return { stops: [String(stopped)], said: [], changes: [] };
  }
}

/** Takes one made-up document in, compiles it, and takes it in again. */
export async function alertTrip(seed: number, intake: Intake, format: string): Promise<AlertTrip> {
  const text = randomAlerts(seed);
  const project = await blank({ [FILE]: text });
  const { stops, said } = await takenIn(project, intake, format);
  const trip = { seed, text, stops };
  if (stops.length > 0) {
    return { ...trip, written: '', isSame: false, said, again: [] };
  }
  const { file, warned } = await compiledFile(project, format);
  const second = await takenIn(project, intake, format);
  const after = await compiledFile(project, format);
  return {
    ...trip,
    written: file,
    isSame:
      JSON.stringify(meaning(text.replaceAll(PLACEHOLDER, FILLED))) ===
      JSON.stringify(meaning(file)),
    said: [...said, ...warned],
    again: [...second.stops, ...second.changes, ...(after.file === file ? [] : [after.file])],
  };
}

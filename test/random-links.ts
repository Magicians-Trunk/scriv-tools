/**
 * Made-up files with links in more than one look, each edited once in or beside a link. Words and
 * addresses repeat, and a layout can write a link of its own.
 */
import type { KeptLink } from '../src/markdown/kept-links.ts';
import { again, taken, wrapped } from './ingest-again.ts';
import { uncompiled } from './uncompiled-again.ts';
import { linkedText } from './ingested-folder.ts';
import { numbers } from './seeded-binders.ts';

/** The looks of a word in a file. */
const LOOKS = ['plain', 'plain', 'bold', 'italic', 'code'] as const;

/** A word of a file, its look, and the link that it is in, if any. */
interface LinkedWord {
  text: string;
  look: (typeof LOOKS)[number];
  /** Where the link that it is in goes, if it is in one. */
  link?: string | undefined;
  /** Which link of the project it was in, whatever the edit did. */
  held?: number | undefined;
}

/** A link of a file, with its words. */
const LINK = /\[([^\]]*)\]\(([^)]*)\)/g;

/** A paragraph of a file, as its words. */
type Words = LinkedWord[];

/** The kinds of edit that a person makes in and beside a link. */
export const LINK_EDITS = [
  'word',
  'look',
  'comes',
  'goes',
  'unlinked',
  'linked',
  'relinked',
  'replaced',
  'paragraph',
  'moved',
  'swapped',
] as const;

/**
 * How the links of a file stand: the compile converts them, the compile converts none and the file
 * has them, or the compile converts none and wrote the file.
 */
export const LINK_MODES = ['converted', 'held', 'words'] as const;

/** The commands that take a changed file in, each as a function of a test. */
export const LINK_COMMANDS = { 'item ingest': again, 'project uncompile': uncompiled };

/** What a run of made-up files came to. */
export interface LinkRun {
  /** Each file whose ingest gives other text than the file says, with no line that names it. */
  faults: string[];
  /** How many edits came in. */
  back: number;
  /** How many edits stayed out, each named, with no change to the project. */
  named: string[];
}

const MARKS = { plain: '', bold: '**', italic: '*', code: '`' };

/** Words in runs, each of the words side by side that `key` gives the same. */
function runsOf(words: Words, key: 'look' | 'link'): Words[] {
  const runs: Words[] = [];
  for (const word of words) {
    const last = runs.at(-1);
    if (last && last[0]![key] === word[key]) {
      last.push(word);
    } else {
      runs.push([word]);
    }
  }
  return runs;
}

/** Words of one look, with its marks around them. */
const markedRun = (run: Words) =>
  `${MARKS[run[0]!.look]}${run.map(({ text }) => text).join(' ')}${MARKS[run[0]!.look]}`;

/** Words with their marks. */
const marked = (words: Words) => runsOf(words, 'look').map(markedRun).join(' ');

/** Words of one link as that link, or as they are. */
const linkedRun = (run: Words) =>
  run[0]!.link === undefined ? marked(run) : `[${marked(run)}](${run[0]!.link})`;

/** A paragraph as Markdown: each stretch of words in one link as that link. */
const paragraphText = (words: Words) => runsOf(words, 'link').map(linkedRun).join(' ');

const fileText = (paragraphs: readonly Words[]) =>
  `${paragraphs.map(paragraphText).join('\n\n')}\n`;

/** Words that repeat, so that the words of a link stand at more places than one. */
const COMMON = ['here', 'it', 'go', 'the'] as const;

/** The word that comes in. */
const CAME = 'w9002x';

/** Addresses that repeat. */
const ADDRESSES = ['https://a.test', 'https://b.test', 'https://c.test'] as const;

/** A made-up file, the same after one edit, and the link that its layout writes, if any. */
interface MadeUp {
  was: Words[];
  now: Words[];
  layout: string | undefined;
}

/** Makes a file up, and edits it once, the same ones for the same seed. */
function madeUp(seed: number, kind: (typeof LINK_EDITS)[number]): MadeUp {
  const next = numbers(seed);
  let made = 0;
  let links = 0;
  const name = () => (next(2) === 0 ? COMMON[next(COMMON.length)]! : `w${(made += 1)}x`);
  const address = () => ADDRESSES[next(ADDRESSES.length)]!;
  const word = (link?: string, held?: number): LinkedWord => ({
    text: name(),
    look: LOOKS[next(LOOKS.length)]!,
    link,
    held,
  });
  const plain = () => Array.from({ length: 1 + next(3) }, () => word());
  const linked = () => {
    const [to, held] = [address(), (links += 1)];
    return Array.from({ length: 1 + next(2) }, () => word(to, held));
  };
  const paragraph = () => [
    ...(next(3) === 0 ? [] : plain()),
    ...linked(),
    ...plain(),
    ...(next(2) === 0 ? [...linked(), ...plain()] : []),
  ];
  const was = Array.from({ length: 2 + next(2) }, (_, at) =>
    at > 0 && next(3) === 0 ? plain() : paragraph(),
  );
  const layout = next(3) === 0 ? `[${COMMON[next(COMMON.length)]!}](${address()})` : undefined;
  const now = structuredClone(was);
  const line = next(now.length);
  const words = now[line]!;
  const at = next(words.length);
  const picked = words[at]!;
  const first = now[0]!.find(({ link }) => link !== undefined)!;
  const link = now[0]!.filter(({ held }) => held === first.held);
  switch (kind) {
    case 'word':
      picked.text = 'w9001x';
      break;
    case 'look':
      picked.look = LOOKS.filter((look) => look !== picked.look)[next(3)]!;
      break;
    case 'comes':
      words.splice(at, 0, { ...word(picked.link), held: picked.held, text: CAME });
      break;
    case 'goes':
      words.splice(at, 1);
      now.splice(line, words.length === 0 ? 1 : 0);
      break;
    case 'unlinked':
      link.forEach((each) => (each.link = undefined));
      break;
    case 'linked':
      words.push({ ...word(address()), text: COMMON[next(COMMON.length)]! });
      break;
    case 'relinked':
      // The new link has the place or the words of the one that goes.
      now.at(-1)!.push(next(2) === 0 ? word(first.link) : { ...word(address()), text: first.text });
      link.forEach((each) => (each.link = undefined));
      break;
    case 'replaced':
      link.forEach((each, place) =>
        Object.assign(each, { text: `w800${place}x`, held: undefined }),
      );
      break;
    case 'paragraph':
      now.splice(next(now.length + 1), 0, next(2) === 0 ? plain() : paragraph());
      break;
    case 'moved':
      now.splice(next(now.length), 0, ...now.splice(line, 1));
      break;
    case 'swapped':
      [now[0], now[now.length - 1]] = [now.at(-1)!, now[0]!];
      break;
  }
  return { was, now, layout };
}

/** Whether two lists hold the same texts. */
const same = (one: readonly string[], other: readonly string[]) =>
  one.length === other.length && one.every((text, at) => text === other[at]);

/** A text with each link as its words. */
const asWords = (text: string) => text.replaceAll(LINK, '$1');

/** Each link of a text as its paragraph, how many words are before it, its words and its address. */
const linksIn = (text: string): string[] =>
  text
    .replaceAll(/[*`]/g, '')
    .trim()
    .split(/\n{2,}/)
    .flatMap((paragraph, at) =>
      [...paragraph.matchAll(LINK)].map((match) => {
        const before = asWords(paragraph.slice(0, match.index)).split(' ').length - 1;
        return `${at}/${before}/${match[1]!}/${match[2]!}`;
      }),
    );

/** Where a link goes, of its paragraph, its place, its words and its address. */
const goesTo = (each: string) => each.split('/').slice(3).join('/');

/** Whether a link is a part of one of some others, to the same place. */
function isWithin(link: string, others: readonly string[]): boolean {
  const [paragraph, before, words] = link.split('/');
  const from = Number(before);
  return others.some((other) => {
    const [line, start, all] = other.split('/');
    const at = from - Number(start);
    const own = all!.split(' ').slice(at, at + words!.split(' ').length);
    return (
      line === paragraph && at >= 0 && goesTo(other) === goesTo(link) && own.join(' ') === words
    );
  });
}

/** The links of the project that a file held, by number: their words and their addresses. */
function heldIn(paragraphs: readonly Words[]): Map<number, Pick<KeptLink, 'text' | 'address'>> {
  const found = new Map<number, Pick<KeptLink, 'text' | 'address'>>();
  for (const { text, link, held } of paragraphs.flat()) {
    if (held !== undefined && link !== undefined) {
      const before = found.get(held);
      found.set(held, { text: before ? `${before.text} ${text}` : text, address: link });
    }
  }
  return found;
}

/** What one ingest said of the links. */
interface Said {
  asked: Pick<KeptLink, 'text' | 'address'>[];
  lines: string[];
}

/** Whether the ingest asked about a link, or named it. */
const isSaid = ({ asked, lines }: Said, { text, address }: Pick<KeptLink, 'text' | 'address'>) =>
  asked.some((each) => each.text === text && each.address === address) ||
  lines.some((line) => line.includes(`"${text}" to ${address}`));

/**
 * What is wrong with the links of the project, if anything: each held link is on the words that it
 * was on, and each link that the file has is there. Every other link, or lack of one, was asked
 * about or named.
 */
function wrongLinks({ was, now }: MadeUp, held: string, said: Said, isWords: boolean): string[] {
  const old = heldIn(was);
  const kept = now.map((words) =>
    words.map((word) => ({
      ...word,
      link: word.held === undefined ? undefined : old.get(word.held)?.address,
    })),
  );
  const [there, stay, own] = [held, fileText(kept), isWords ? '' : fileText(now)].map(linksIn);
  const wrong: string[] = [];
  const isLinked = own!.length > 0;
  const beside: string[] = [];
  for (const [number, link] of old) {
    const placed = (isIn: (word: LinkedWord) => boolean): string | undefined =>
      linksIn(
        fileText(
          kept.map((words) =>
            words.map((word) => (isIn(word) ? word : { ...word, link: undefined })),
          ),
        ),
      )[0];
    const place = placed((word) => word.held === number);
    // A word that comes in at the edge of a link can be beside it as well as in it.
    const without = placed((word) => word.held === number && word.text !== CAME);
    beside.push(...(without === undefined ? [] : [without]));
    const isThere = [place, without].some((each) => each !== undefined && there!.includes(each));
    // Two links to one place that come side by side are one link.
    const isJoined = place !== undefined && isWithin(place, own!) && isWithin(place, there!);
    const isGone = isLinked && place !== undefined && !own!.includes(place);
    if (!isJoined && (!isThere || isGone) && !isSaid(said, link)) {
      const isShown = isLinked && place === undefined;
      wrong.push(...(isShown ? [] : [`"${link.text}" to ${link.address} is not at ${place}`]));
    }
  }
  wrong.push(...own!.filter((link) => !there!.includes(link)).map((link) => `${link} is not in`));
  const named = [...old.values()].filter((link) => isSaid(said, link));
  const isKnown = (link: string) =>
    stay!.includes(link) ||
    beside.includes(link) ||
    own!.includes(link) ||
    named.some(({ address }) => link.endsWith(`/${address}`));
  return [...wrong, ...there!.filter((link) => !isKnown(link)).map((link) => `${link} came in`)];
}

/** The lines on the links that stay, which each run says again. */
const keeps = (lines: readonly string[]) =>
  lines.filter((line) => line.includes('keeps the link') && line.includes('as plain words'));

/**
 * Takes made-up files in, one project for each, edits each once, and takes it in again. Then it
 * takes the same file in once more, with no edit.
 *
 * @param from - The first file's seed.
 * @param count - How many files.
 * @param kind - The edit that each file gets.
 * @param mode - How the links of the file stand.
 * @param command - What takes the changed file in.
 */
export async function randomLinks(
  from: number,
  count: number,
  kind: (typeof LINK_EDITS)[number],
  mode: (typeof LINK_MODES)[number],
  command: keyof typeof LINK_COMMANDS = 'item ingest',
): Promise<LinkRun> {
  const takes = LINK_COMMANDS[command];
  const run: LinkRun = { faults: [], back: 0, named: [] };
  for (let seed = from; seed < from + count; seed += 1) {
    const made = madeUp(seed, kind);
    const [before, after] = [fileText(made.was), fileText(made.now)];
    const end = made.layout === undefined ? '' : `\n${made.layout}\n`;
    const inFile = (text: string) => `${mode === 'words' ? asWords(text) : text}${end}`;
    const fault = (what: string, gives: unknown) =>
      run.faults.push(`${seed} ${what}: ${before} -> ${after} gives ${JSON.stringify(gives)}`);
    const project = await taken({ 'a.md': before }, async (blank) => {
      blank.compileSettings!.projectSettings.options.convertLinksToMmd = mode === 'converted';
      if (made.layout !== undefined) {
        await wrapped(blank, { suffix: `\n\n${made.layout}` });
      }
    });
    /** The text of the project with its links, without what the layout writes. */
    const heldText = async () =>
      (await linkedText(project, 'a.md')).slice(0, -end.length || undefined);
    const unedited = await takes(project, { 'a.md': inFile(before) });
    const start = await heldText();
    if (
      !same(linksIn(start), linksIn(before)) ||
      unedited.leftOut.length + unedited.linksOut.length + unedited.changedItems > 0
    ) {
      fault('unchanged', [start, unedited]);
      continue;
    }
    const asked: KeptLink[] = [];
    const result = await takes(
      project,
      { 'a.md': inFile(after) },
      async (link) => {
        asked.push(link);
        return false;
      },
      async (link) => {
        asked.push(link);
        return undefined;
      },
    );
    const lines = [...result.leftOut, ...result.linksOut];
    const text = await heldText();
    const hasWords =
      asWords(text).trim() === asWords(after).trim() ||
      result.files['a.md']!.startsWith(asWords(after).trim());
    const isRefused = result.leftOut.some((line) => !line.includes('the link "'));
    const wrong = isRefused
      ? same(linksIn(text), linksIn(before))
        ? []
        : ['a file that stays out changed the links']
      : [
          ...(mode === 'converted'
            ? text.trim() === after.trim()
              ? []
              : ['the project has other text']
            : wrongLinks(made, text, { asked, lines }, mode === 'words')),
          ...(hasWords ? [] : ['the project has other words']),
        ];
    if (wrong.length > 0) {
      fault('changed', [wrong, text, result.files['a.md'], lines]);
      continue;
    }
    const last = await takes(project, isRefused ? {} : { 'a.md': inFile(after) });
    const isSettled =
      last.changedItems === 0 &&
      (await heldText()) === text &&
      (isRefused || same(keeps(last.leftOut), keeps(result.leftOut)));
    if (!isSettled) {
      fault('the second run', [text, result.leftOut, last.leftOut, await heldText()]);
      continue;
    }
    if (isRefused) {
      run.named.push(`${seed}: ${before} -> ${after} ${lines.join(' ')}`);
    } else {
      run.back += 1;
    }
  }
  return run;
}

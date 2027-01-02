import { expect, it } from 'vite-plus/test';
import { PARA, rtfDocument } from '../../test/rtf-builder.ts';
import { numbers } from '../../test/seeded-binders.ts';
import { readDocumentText } from '../document/document.ts';
import { readParagraphs } from '../edit/edit-pieces.ts';
import { memoryFiles } from '../project/memory-files.ts';
import { mergeDocument } from './document-merge.ts';
import type { Choice } from './document-merge.ts';
import { plainText } from './text-compare.ts';

const PROJECT = { styles: [], files: memoryFiles() };

const END = '|';

/** Words that are all different, so that the versions say of each one whether it went. */
const WORDS = ['ab', 'cd', 'ef', 'gh', 'ij', 'kl', 'mn', 'op'];

type Random = (limit: number) => number;

/** The base, ours and theirs, each as its words and the ends of its paragraphs. */
type Versions = readonly [base: string[], ours: string[], theirs: string[]];

async function merged(versions: Versions, choice?: Choice) {
  const [base, ours, theirs] = versions.map((words) =>
    readDocumentText(
      rtfDocument(
        words
          .join(' ')
          .replaceAll(/ ?\| ?/gu, END)
          .replaceAll(END, PARA),
      ),
    ),
  );
  const { document, conflicts } = await mergeDocument(PROJECT, base!, ours!, theirs!, () => choice);
  const texts = readParagraphs(PROJECT, document).map(({ text }) => plainText(text));
  return {
    words: texts.join(` ${END} `).split(' ').filter(Boolean),
    isConflict: conflicts.length > 0,
  };
}

const isWord = (word: string) => word !== END;

/** A version of some words with words typed, taken away and replaced, and paragraphs split, joined and new. */
function changed(random: Random, base: readonly string[], name: string): string[] {
  const words = [...base];
  for (let change = 0; change < 1 + random(3); change += 1) {
    const at = random(words.length);
    const typed = `${name}${change}`;
    const kind = random(6);
    if (kind === 0) {
      words.splice(at, 0, typed);
    } else if (words[at] === END) {
      words.splice(at, 1);
    } else if (kind === 1) {
      words.splice(at, 1);
    } else if (kind === 2) {
      words.splice(at, 1, typed);
    } else if (kind === 3) {
      const end = words.indexOf(END, at);
      words.splice(end < 0 ? words.length : end, 0, END, typed);
    } else {
      words.splice(at, 0, END);
    }
  }
  return words.slice(words.findIndex(isWord), words.findLastIndex(isWord) + 1);
}

function madeUp(random: Random): Versions {
  const base = WORDS.slice(0, 2 + random(WORDS.length - 1)).flatMap((word, at) =>
    at > 0 && random(4) === 0 ? [END, word] : [word],
  );
  return [base, changed(random, base, 'o'), changed(random, base, 't')];
}

/** What a merge does to the words: one lost, back or there twice, or a typed one past a word beside it. */
function faultsIn([base, ours, theirs]: Versions, merge: readonly string[]): string[] {
  const faults: string[] = [];
  const typed = [...ours, ...theirs].filter((word) => word !== END && !base.includes(word));
  for (const word of new Set([...base, ...typed])) {
    const count = merge.filter((each) => each === word).length;
    const isKept = typed.includes(word) || (ours.includes(word) && theirs.includes(word));
    if (word !== END && count !== (isKept ? 1 : 0)) {
      faults.push(`${word} is there ${count} times`);
    }
  }
  for (const side of [ours, theirs]) {
    const order = side.filter((word) => word !== END && merge.includes(word));
    const places = order.map((word) => merge.indexOf(word));
    if (places.some((place, at) => at > 0 && place < places[at - 1]!)) {
      faults.push('words in another order');
    }
  }
  return faults;
}

const SEEDS = Array.from({ length: 20 }, (_, at) => 20_270_301 + at);

it.each(SEEDS)(
  'loses, moves and brings back no word with no conflict, from seed %i',
  async (seed) => {
    const random = numbers(seed);
    const faults: unknown[] = [];
    for (const [base, ours, theirs] of Array.from({ length: 20 }, () => madeUp(random))) {
      for (const versions of [[base, ours, theirs] as const, [base, theirs, ours] as const]) {
        const { words, isConflict } = await merged(versions);
        const found = isConflict ? [] : faultsIn(versions, words);
        faults.push(...(found.length > 0 ? [{ versions, words, found }] : []));
      }
    }
    expect(faults).toEqual([]);
  },
);

import { describe, expect, it } from 'vite-plus/test';
import { fixtureProject, STYLES } from '../../test/fixture.ts';
import {
  annotation,
  bold,
  BULLET,
  footnote,
  link,
  LIST,
  listItem,
  PARA,
  PLAIN,
  preserved,
  rtfDocument,
  table,
} from '../../test/rtf-builder.ts';
import { numbers } from '../../test/seeded-binders.ts';
import { projectDocuments, readDocumentText } from '../document/document.ts';
import type { Ties } from '../edit/edit-rebase.ts';
import { makeEdits } from '../edit/document-edits.ts';
import { rebaseDocument } from '../edit/document-rebase.ts';
import { readParagraphs } from '../edit/edit-pieces.ts';
import type { ReadParagraph } from '../edit/edit-pieces.ts';
import { memoryFiles } from '../project/memory-files.ts';
import { mergeDocument } from './document-merge.ts';
import type { Choice } from './document-merge.ts';
import { documentFaces } from './paragraph-faces.ts';
import { plainText } from './text-compare.ts';

const PROJECT = { styles: [], files: memoryFiles() };

const CHOICES = [undefined, 'ours', 'theirs'] as const;

type Texts = readonly [base: string, ours: string, theirs: string];

/** Merges three texts of RTF. */
async function merged(texts: Texts, choice?: Choice) {
  const [base, ours, theirs] = texts.map((text) => readDocumentText(rtfDocument(text)));
  const { document, conflicts } = await mergeDocument(PROJECT, base!, ours!, theirs!, () => choice);
  return { paragraphs: readParagraphs(PROJECT, document), conflicts };
}

/** Each version's paragraphs as RTF, for versions with a `|` at each end of a paragraph. */
const broken = ([base, ours, theirs]: Texts): Texts => [
  base.replaceAll('|', PARA),
  ours.replaceAll('|', PARA),
  theirs.replaceAll('|', PARA),
];

const swapped = ([base, ours, theirs]: Texts): Texts => [base, theirs, ours];

/** The words of a merge, with a `|` at each end of a paragraph, and why what it left is in conflict. */
async function wordsOf(texts: Texts, choice?: Choice) {
  const { paragraphs, conflicts } = await merged(broken(texts), choice);
  const words = paragraphs.map(({ text }) => plainText(text)).join('|');
  return [words, conflicts.map(({ reason }) => reason)] as const;
}

/** A paragraph with what it is in and its pieces that are more than text. */
const drawn = ({ text, list, cell }: ReadParagraph) =>
  [
    list ? '* ' : '',
    cell ? `[${cell.column}]` : '',
    ...text.map((piece) => {
      const name = piece.note ?? (piece.bold ? 'bold' : piece.link && 'link');
      return name ? `<${name} ${piece.text}>` : piece.text;
    }),
  ].join('');

const LINE = 'aa bb cc dd ee';

/** Items of one list. */
const listed = (...texts: string[]) =>
  `${LIST}${texts.map((text) => listItem(1, 0, BULLET, text)).join('')}`;

/** Text in a paragraph style, and text in a character style. */
const block = (text: string) => `<$Scr_Ps::0>${text}<!$Scr_Ps::0>`;
const marked = (text: string) => `<$Scr_Cs::1>${text}<!$Scr_Cs::1>`;

describe('a word typed in a paragraph that the other side splits or joins', () => {
  it.each<[string, string, string, string, string]>([
    ['at the end, with a split', LINE, `${LINE} new`, 'aa bb cc|dd ee', 'aa bb cc|dd ee new'],
    ['at the start, with a split', LINE, `new ${LINE}`, 'aa bb cc|dd ee', 'new aa bb cc|dd ee'],
    ['at the end, before a long part', LINE, `${LINE} new`, 'aa|bb cc dd ee', 'aa|bb cc dd ee new'],
    [
      'at the start, before a long part',
      LINE,
      `new ${LINE}`,
      'aa|bb cc dd ee',
      'new aa|bb cc dd ee',
    ],
    ['in the first part', LINE, 'aa new bb cc dd ee', 'aa bb cc|dd ee', 'aa new bb cc|dd ee'],
    ['in the last part', LINE, 'aa bb cc dd new ee', 'aa bb cc|dd ee', 'aa bb cc|dd new ee'],
    ['at the split', LINE, 'aa bb cc new dd ee', 'aa bb cc|dd ee', 'aa bb cc new|dd ee'],
    ['at the end, with two splits', LINE, `${LINE} new`, 'aa bb|cc|dd ee', 'aa bb|cc|dd ee new'],
    ['at the start, with two splits', LINE, `new ${LINE}`, 'aa|bb cc dd|ee', 'new aa|bb cc dd|ee'],
    [
      'at the end, with a split there',
      `${LINE}|ff`,
      `${LINE} new|ff`,
      `${LINE}||ff`,
      `${LINE} new||ff`,
    ],
    [
      'at the start, with a split there',
      `ff|${LINE}`,
      `ff|new ${LINE}`,
      `ff||${LINE}`,
      `ff||new ${LINE}`,
    ],
    [
      'at the end, with a split in a word',
      LINE,
      `${LINE} new`,
      'aa bb cc d|d ee',
      'aa bb cc d|d ee new',
    ],
    [
      'at the end, with like words in both parts',
      'aa bb aa bb',
      'aa bb aa bb new',
      'aa bb|aa bb',
      'aa bb|aa bb new',
    ],
    [
      'at the end, with a split that keeps its space',
      LINE,
      `${LINE} new`,
      'aa bb cc |dd ee',
      'aa bb cc |dd ee new',
    ],
    [
      'at the end, with a split that moves its space',
      LINE,
      `${LINE} new`,
      'aa bb cc| dd ee',
      'aa bb cc| dd ee new',
    ],
    [
      'at the end, with a word that the split side types there',
      LINE,
      `${LINE} new`,
      'aa bb cc|dd more ee',
      'aa bb cc|dd more ee new',
    ],
    [
      'at the end of a part that both split off',
      LINE,
      'aa bb cc|dd ee new',
      'aa bb cc|dd ee',
      'aa bb cc|dd ee new',
    ],
    [
      'at the end, where both type it',
      LINE,
      `${LINE} new`,
      'aa bb cc|dd ee new',
      'aa bb cc|dd ee new',
    ],
    [
      'in place of the word after the split',
      LINE,
      'aa bb cc new ee',
      'aa bb cc|dd ee',
      'aa bb cc|new ee',
    ],
    [
      'in place of the word before the split',
      LINE,
      'aa bb new dd ee',
      'aa bb cc|dd ee',
      'aa bb new|dd ee',
    ],
    [
      'at the end of the first, with a join',
      'aa bb|cc dd',
      'aa bb new|cc dd',
      'aa bb cc dd',
      'aa bb new cc dd',
    ],
    [
      'at the start of the first, with a join',
      'aa bb|cc dd',
      'new aa bb|cc dd',
      'aa bb cc dd',
      'new aa bb cc dd',
    ],
    [
      'in the first, with a join',
      'aa bb|cc dd',
      'aa new bb|cc dd',
      'aa bb cc dd',
      'aa new bb cc dd',
    ],
    [
      'at the start of the second, with a join',
      'aa bb|cc dd',
      'aa bb|new cc dd',
      'aa bb cc dd',
      'aa bb new cc dd',
    ],
    [
      'in the second, with a join',
      'aa bb|cc dd',
      'aa bb|cc new dd',
      'aa bb cc dd',
      'aa bb cc new dd',
    ],
    [
      'at the end of the second, with a join',
      'aa bb|cc dd',
      'aa bb|cc dd new',
      'aa bb cc dd',
      'aa bb cc dd new',
    ],
    [
      'in the first, with a join over a blank paragraph',
      'aa bb||cc dd',
      'aa new bb||cc dd',
      'aa bb cc dd',
      'aa new bb cc dd',
    ],
    [
      'in the first, with a join with no space',
      'aa bb|cc dd',
      'aa new bb|cc dd',
      'aa bbcc dd',
      'aa new bbcc dd',
    ],
    ['as a paragraph after it, with a split', 'aa bb', 'aa bb|new', 'aa|bb', 'aa|bb|new'],
    [
      'nowhere, with a split on each side',
      LINE,
      'aa bb|cc dd ee',
      'aa bb cc dd|ee',
      'aa bb|cc dd|ee',
    ],
    [
      'nowhere, with one split on both sides',
      LINE,
      'aa bb|cc dd ee',
      'aa bb|cc dd ee',
      'aa bb|cc dd ee',
    ],
    ['nowhere, with a split around a word that goes', 'aa bb cc', 'aa|bb|cc', 'aa cc', 'aa||cc'],
  ])('stays between its words: %s', async (_where, base, ours, theirs, result) => {
    for (const choice of CHOICES) {
      expect(await wordsOf([base, ours, theirs], choice)).toEqual([result, []]);
      expect(await wordsOf([base, theirs, ours], choice)).toEqual([result, []]);
    }
  });

  it.each([
    [
      'at the end',
      LINE,
      `${LINE} one`,
      'aa bb cc|dd ee two',
      'aa bb cc|dd ee one',
      'aa bb cc|dd ee two',
    ],
    [
      'at the start',
      LINE,
      `one ${LINE}`,
      'two aa|bb cc dd ee',
      'one aa|bb cc dd ee',
      'two aa|bb cc dd ee',
    ],
    [
      'at a join',
      'aa bb|cc dd',
      'aa bb one|cc dd',
      'aa bb two cc dd',
      'aa bb one cc dd',
      'aa bb two cc dd',
    ],
  ])('is a conflict where both type %s', async (_where, base, one, two, withOne, withTwo) => {
    expect(await wordsOf([base, one, two])).toEqual([withOne, ['words']]);
    expect(await wordsOf([base, two, one])).toEqual([withTwo, ['words']]);
    expect(await wordsOf([base, one, two], 'ours')).toEqual([withOne, []]);
    expect(await wordsOf([base, one, two], 'theirs')).toEqual([withTwo, []]);
  });

  const noted = footnote('a note');
  const over = annotation(`bb${PARA}cc`);

  it.each<[string, Texts, string[]]>([
    [
      'a list item',
      [listed(LINE, 'ff'), listed(`${LINE} new`, 'ff'), listed('aa bb cc', 'dd ee', 'ff')],
      ['* aa bb cc', '* dd ee new', '* ff'],
    ],
    [
      'two list items',
      [listed('aa bb', 'cc dd'), listed('aa bb new', 'cc dd'), listed('aa bb cc dd')],
      ['* aa bb new cc dd'],
    ],
    [
      'bold text',
      [
        `aa ${bold('bb cc dd')} ee`,
        `aa ${bold('bb cc dd new')} ee`,
        `aa ${bold('bb cc')}|${bold('dd')} ee`,
      ],
      ['aa <bold bb cc>', '<bold dd new> ee'],
    ],
    [
      'the text of a comment',
      [
        `aa ${link('scrivcmt://A', 'bb cc dd')} ee`,
        `aa ${link('scrivcmt://A', 'bb cc dd')} ee new`,
        `aa ${link('scrivcmt://A', 'bb cc')}|${link('scrivcmt://A', 'dd')} ee`,
      ],
      ['aa <link bb cc>', '<link dd> ee new'],
    ],
    [
      'text before a note',
      [`aa bb${noted} cc`, `aa bb${noted} cc new`, `aa bb${noted}|cc`],
      [`aa bb<footnote a note>`, 'cc new'],
    ],
    [
      'text right before a note',
      [`aa bb${noted}cc`, `aa bb${noted}cc new`, `aa bb|${noted}cc`],
      ['aa bb', '<footnote a note>cc new'],
    ],
    [
      'text with a note at its end',
      [`aa bb cc${noted}`, `new aa bb cc${noted}`, `aa|bb cc${noted}`],
      ['new aa', 'bb cc<footnote a note>'],
    ],
    [
      'preserved text',
      [
        `aa bb ${preserved('cc')} dd`,
        `aa bb ${preserved('cc')} dd new`,
        `aa bb|${preserved('cc')} dd`,
      ],
      ['aa bb', '<preserved cc> dd new'],
    ],
    [
      'text after a note across paragraphs',
      [`aa ${over} dd ee`, `aa ${over} dd ee new`, `aa ${over} dd|ee`],
      ['aa <annotation bb>', '<annotation cc> dd', 'ee new'],
    ],
  ])('stays between its words in %s', async (_what, texts, result) => {
    for (const choice of CHOICES) {
      for (const sides of [broken(texts), swapped(broken(texts))]) {
        const { paragraphs, conflicts } = await merged(sides, choice);
        expect([paragraphs.map(drawn), conflicts]).toEqual([result, []]);
      }
    }
  });

  it.each<[string, (text: string) => string]>([
    ['a table cell', (text) => `${table([[{ text }, { text: 'z' }]])}${PLAIN}end`],
    ['a footnote', (text) => `xx${footnote(text)} yy`],
  ])('is a conflict in %s that theirs splits', async (_what, inside) => {
    const [base, ours, theirs] = [LINE, `${LINE} new`, `aa bb cc${PARA}dd ee`].map(inside);
    const { paragraphs, conflicts } = await merged([base!, ours!, theirs!]);
    expect(paragraphs).toEqual((await merged([ours!, ours!, ours!])).paragraphs);
    expect(conflicts.length).toBeGreaterThan(0);
  });

  it('goes in the part of a table cell that ours splits', async () => {
    const [base, ours, theirs] = [LINE, `aa bb cc${PARA}dd ee`, `${LINE} new`].map(
      (text) => `${table([[{ text }, { text: 'z' }]])}${PLAIN}end`,
    );
    const { paragraphs, conflicts } = await merged([base!, ours!, theirs!]);
    expect([paragraphs.map(drawn), conflicts]).toEqual([
      ['[0]aa bb cc', '[0]dd ee new', '[1]z', 'end'],
      [],
    ]);
  });
});

describe('a split or a join of styled text that the other side types in', () => {
  /** How a merge has each paragraph: its style, how it stands to the one before, and its text. */
  async function styled(texts: Texts) {
    const items = broken(texts).map((text, at) => {
      const id = `D${at}`;
      return { id, title: id, text, styles: [STYLES.codeBlock, STYLES.marked] };
    });
    const project = await fixtureProject({ items });
    const { promises } = projectDocuments(project.dir, project.files);
    const [base, ours, theirs] = await Promise.all(items.map(({ id }) => promises.text(id)));
    const { document, conflicts } = await mergeDocument(project, base!, ours!, theirs!);
    const faces = documentFaces(project, document).map(({ read, edge }) => [
      read.style,
      edge,
      read.text.map((piece) => (piece.style ? `<${piece.text}>` : piece.text)).join(''),
    ]);
    return [faces, conflicts.map(({ reason }) => reason)] as const;
  }

  it.each<[string, Texts, (string | undefined)[][]]>([
    [
      'one block',
      [`${block('aa bb')}|End`, `${block('aa bb new')}|End`, `${block('aa|bb')}|End`],
      [
        ['Code Block', undefined, 'aa'],
        ['Code Block', 'joined', 'bb new'],
        [undefined, undefined, 'End'],
      ],
    ],
    [
      'two blocks',
      [`${block('aa bb')}|End`, `${block('aa bb new')}|End`, `${block('aa')}|${block('bb')}|End`],
      [
        ['Code Block', undefined, 'aa'],
        ['Code Block', 'apart', 'bb new'],
        [undefined, undefined, 'End'],
      ],
    ],
    [
      'two lines of a block in one',
      [`${block('aa|bb')}|End`, `${block('aa new|bb')}|End`, `${block('aa bb')}|End`],
      [
        ['Code Block', undefined, 'aa new bb'],
        [undefined, undefined, 'End'],
      ],
    ],
    [
      'text in a style on both sides of the split',
      [
        `aa ${marked('bb cc')} dd`,
        `aa ${marked('bb cc')} dd new`,
        `aa ${marked('bb')}|${marked('cc')} dd`,
      ],
      [
        [undefined, undefined, 'aa <bb>'],
        [undefined, undefined, '<cc> dd new'],
      ],
    ],
    [
      'a split before a style',
      [`aa ${marked('bb')} cc`, `aa ${marked('bb')} cc new`, `aa|${marked('bb')} cc`],
      [
        [undefined, undefined, 'aa'],
        [undefined, undefined, '<bb> cc new'],
      ],
    ],
    [
      'a split after a style',
      [`aa ${marked('bb')} cc`, `new aa ${marked('bb')} cc`, `aa ${marked('bb')}|cc`],
      [
        [undefined, undefined, 'new aa <bb>'],
        [undefined, undefined, 'cc'],
      ],
    ],
  ])('keeps the styles: %s', async (_what, texts, faces) => {
    expect(await styled(texts)).toEqual([faces, []]);
    expect(await styled(swapped(texts))).toEqual([faces, []]);
  });

  it('is a conflict where theirs joins two blocks', async () => {
    const [base, ours] = [
      `${block('aa')}|${block('bb')}|End`,
      `${block('aa new')}|${block('bb')}|End`,
    ];
    const [faces, reasons] = await styled([base, ours, `${block('aa bb')}|End`]);
    expect(faces).toEqual((await styled([ours, ours, ours]))[0]);
    expect(new Set(reasons)).toEqual(new Set(['words']));
  });
});

describe('a conflict beside a split or a join', () => {
  const [one, other] = ['Bring the old map to camp.', 'Bring the old map to town.'];

  it.each<[string, Texts, object]>([
    [
      'words after a split',
      ['aa bb|cc dd', 'aa new bb|cc one', 'aa|bb|cc two'],
      { paragraph: 1, start: 3, end: 5 },
    ],
    [
      'words in the last part of a split',
      ['aa bb cc', 'aa bb one', 'aa|bb two'],
      { paragraph: 0, start: 6, end: 8 },
    ],
    [
      'words after a join',
      ['aa bb|cc dd', 'aa new bb|cc one', 'aa bb cc two'],
      { paragraph: 1, start: 3, end: 5 },
    ],
    [
      'a note in the last part of a split',
      [
        `xx|aa bb${footnote('a note')}`,
        `xx|new aa bb${footnote('one note')}`,
        `xx|aa|bb${footnote('two notes')}`,
      ],
      { paragraph: 1 },
    ],
    [
      'a paragraph after a split',
      ['aa bb|cc', `new aa bb|${one}|cc`, `aa|bb|${other}|cc`],
      { first: 1, count: 0 },
    ],
    [
      'a paragraph between the parts of a split',
      ['aa bb|cc', `aa|${one}|bb|cc`, `aa|${other}|bb|cc`],
      { first: 1, count: 0 },
    ],
    [
      'a paragraph at the end',
      ['aa bb', `new aa bb|${one}`, `aa|bb|${other}`],
      { first: 1, count: 0 },
    ],
  ])('has its place in the base: %s', async (_what, texts, place) => {
    const { conflicts } = await merged(broken(texts));
    expect(conflicts.map(({ edit }) => edit)).toMatchObject([place]);
  });

  it('has the first of two paragraphs, where the change of ours is in both that theirs joins', async () => {
    const { conflicts } = await merged(broken(['aa bb|cc dd', 'aa one|dd', 'aa bb two cc dd']));
    expect(conflicts.map(({ over }) => over)).toMatchObject([{ paragraph: 0, start: 3, end: 5 }]);
  });

  it('has the place of a comment, which is in no paragraph', async () => {
    const [base, ours, theirs] = [
      ['aa bb', 'a comment'],
      ['new aa bb', 'one comment'],
      [`aa${PARA}bb`, 'two comments'],
    ].map(([text, comment]) => ({
      ...readDocumentText(rtfDocument(text!)),
      comments: [{ id: 'A', color: [1, 1, 0], text: readDocumentText(rtfDocument(comment!)) }],
    }));
    const { conflicts } = await mergeDocument(PROJECT, base!, ours!, theirs!);
    expect(conflicts).toMatchObject([{ reason: 'comment', edit: { kind: 'comment', id: 'A' } }]);
  });
});

/** The words of ours with the edits that a rebase of theirs gives, and the conflicts. */
async function rebased(texts: Texts, ties?: Ties) {
  const [base, ours, theirs] = await Promise.all(
    broken(texts).map(async (text) => {
      const project = await fixtureProject({ items: [{ id: 'A', title: 'A', text }] });
      return { project, documents: projectDocuments(project.dir, project.files) };
    }),
  );
  const versions = { base: base!, ours: ours!, theirs: theirs! };
  const { edits, conflicts } = await rebaseDocument(versions, 'A', 'content', ties);
  const document = await ours!.documents.promises.text('A');
  await makeEdits(ours!.project, document, edits);
  const read = readParagraphs(ours!.project, document);
  return [read.map(({ text }) => plainText(text)).join('|'), conflicts];
}

describe('a rebase of one document', () => {
  it('moves a split over a word that ours typed at the end, as edits to ours', async () => {
    const texts = [LINE, `${LINE} new`, 'aa bb cc|dd ee'] as const;
    expect(await rebased(texts)).toEqual(['aa bb cc|dd ee new', []]);
  });

  it.each([
    ['after', 'before', `${LINE}|News.|ff`, 'aa bb one|two dd ee|News.|ff'],
    ['before', 'after', `News.|${LINE}|ff`, 'News.|aa bb one|two dd ee|ff'],
  ] as const)(
    'adds a paragraph %s the parts of one that ours split in place of a word',
    async (_where, ties, theirs, result) => {
      const texts = [`${LINE}|ff`, 'aa bb one|two dd ee|ff', theirs] as const;
      expect(await rebased(texts, ties)).toEqual([result, []]);
    },
  );
});

/** The words of a base, in order. */
const WORDS = ['ab', 'cd', 'ef', 'gh', 'ij', 'kl', 'mn', 'op', 'qr', 'st', 'uv', 'wx'];

const END = '|';

const isTyped = (word: string) => /\d/u.test(word);

const tokensIn = (text: string) => text.split(/ |(\|)/u).filter(Boolean);

const isOwn = (word: string) => word !== END && !isTyped(word);

/** The words of a text that `keeps` lets through, in order. */
const only = (text: string, keeps: (word: string) => boolean) => tokensIn(text).filter(keeps);

/**
 * Where a typed word stands: the words of the base beside it, and whether a paragraph ends between it and
 * each of them.
 */
function placeOf(text: string, typed: string) {
  const tokens = tokensIn(text);
  const at = tokens.indexOf(typed);
  const before = tokens.slice(0, at).findLastIndex(isOwn);
  const after = tokens.findIndex((word, place) => place > at && isOwn(word));
  const sides = [tokens.slice(before + 1, at), tokens.slice(at, after < 0 ? undefined : after)];
  return {
    beside: [tokens[before], tokens[after]],
    ends: sides.map((side) => side.includes(END)),
  };
}

/** The words of the base that a paragraph ends after. */
const endsIn = (text: string) =>
  new Set(
    text
      .split(END)
      .slice(0, -1)
      .map((_, at, all) => only(all.slice(0, at + 1).join(' '), isOwn).at(-1)),
  );

/** A version of a text with words typed, and paragraphs split and joined, at random. */
function changed(random: (limit: number) => number, base: string, name: string): string {
  const tokens = tokensIn(base);
  for (let change = 0; change < 3; change += 1) {
    const at = random(tokens.length + 1);
    const beside = [tokens[at - 1], tokens[at]];
    if (random(2) === 0) {
      tokens.splice(at, 0, `${name}${change}`);
    } else if (tokens[at] === END) {
      tokens.splice(at, 1);
    } else if (beside.every((word) => word !== undefined && isOwn(word))) {
      tokens.splice(at, 0, END);
    }
  }
  return tokens.join(' ').replaceAll(' | ', END);
}

/** Made-up versions of a text of one to three paragraphs. */
function madeUp(random: (limit: number) => number): Texts {
  const words = WORDS.slice(0, 2 + random(WORDS.length - 1));
  const base = words.reduce((text, word) => `${text}${random(4) === 0 ? END : ' '}${word}`);
  return [base, changed(random, base, 'o'), changed(random, base, 't')];
}

/** What a merge of made-up texts does to the rule, or nothing where it holds. */
function brokenBy([base, ours, theirs]: Texts, text: string, isWhole: readonly [boolean, boolean]) {
  const found: string[] = [];
  if (only(text, isOwn).join(' ') !== only(base, isOwn).join(' ')) {
    found.push('the words of the base');
  }
  for (const [at, side] of [ours, theirs].entries()) {
    for (const word of only(side, isTyped)) {
      if (!tokensIn(text).includes(word)) {
        found.push(...(isWhole[at] ? [`${word} is gone`] : []));
        continue;
      }
      const [place, was] = [placeOf(text, word), placeOf(side, word)];
      // Where a paragraph ends there in both, the word is on the same side of the end.
      const isEnd = [place, was].every(({ ends }) => ends.includes(true));
      const isMoved = isEnd && place.ends.join() !== was.ends.join();
      found.push(...(isMoved || place.beside.join() !== was.beside.join() ? [word] : []));
    }
  }
  const ends = [base, ours, theirs, text].map(endsIn);
  for (const word of only(base, isOwn).slice(0, -1)) {
    const [was, mine, other, now] = ends.map((each) => each.has(word));
    found.push(...(now === (mine === was ? other : mine) ? [] : [`the end after ${word}`]));
  }
  return found;
}

it('keeps each typed word between its words in made-up paragraphs', async () => {
  const random = numbers(20_270_101);
  const faults: unknown[] = [];
  for (let round = 0; round < 400; round += 1) {
    const texts = madeUp(random);
    const [, left] = await wordsOf(texts);
    for (const choice of CHOICES) {
      const [text, reasons] = await wordsOf(texts, choice);
      // Only a conflict leaves out a word, and only one of the side that gave way.
      const isSettled = left.length === 0;
      const isWhole = [isSettled || choice !== 'theirs', isSettled || choice === 'theirs'] as const;
      const found = brokenBy(texts, text, isWhole);
      if (found.length > 0 || (choice && reasons.length > 0)) {
        faults.push({ texts, choice, text, found, reasons });
      }
    }
  }
  expect(faults).toEqual([]);
});

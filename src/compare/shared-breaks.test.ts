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
import { withSharedBreaks } from './shared-breaks.ts';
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

/** The versions with the splits and the joins of both sides, as the merge shares them. */
function shared(texts: Texts) {
  const [base, ours, theirs] = broken(texts).map((each) => {
    const text = readDocumentText(rtfDocument(each));
    return { text, faces: documentFaces(PROJECT, text) };
  });
  return withSharedBreaks({ base: base!, ours: ours!, theirs: theirs! });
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

/** Text at a header level. */
const level = (at: number, text: string) => `<$Scr_H::${at}>${text}<!$Scr_H::${at}>`;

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
    ['at the split, where both type it', 'aa bb', 'aa new bb', 'aa|new bb', 'aa|new bb'],
    [
      'at the split, where both type a like sentence',
      'One here. Three here.',
      'One here. Two here. Three here.',
      'One here.|Two here. Three here.',
      'One here.|Two here. Three here.',
    ],
    ['in a paragraph that both split and type in', 'aa bb', 'aa|new bb', 'aa|new bb', 'aa|new bb'],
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
  ])('stays between its words: %s', async (_where, base, ours, theirs, result) => {
    for (const choice of CHOICES) {
      expect(await wordsOf([base, ours, theirs], choice)).toEqual([result, []]);
      expect(await wordsOf([base, theirs, ours], choice)).toEqual([result, []]);
    }
  });

  it.each<[string, ...Texts]>([
    ['a word, where theirs splits', LINE, 'aa bb cc new dd ee', 'aa bb cc|dd ee'],
    ['a word, where theirs splits a short part off', LINE, 'aa new bb cc dd ee', 'aa|bb cc dd ee'],
    ['a sentence', 'He left. she stayed.', 'He left. Suddenly she stayed.', 'He left.|she stayed.'],
    ['one word on each side of the split', 'aa bb cc dd', 'aa bb one|cc dd', 'aa bb|one cc dd'],
    ['a new paragraph, where theirs splits', 'aa bb', 'aa one bb', 'aa|two|bb'],
    ['a paragraph, where each side splits', 'aa bb', 'aa|one|bb', 'aa|two|bb'],
    [
      'a word beside paragraphs of its own',
      'aa bb|cc dd',
      'aa new bb|cc dd',
      'aa|bb|one two|cc dd',
    ],
  ])('is a conflict where a split has two places for it: %s', async (_what, base, ours, theirs) => {
    for (const [mine, other] of [
      [ours, theirs],
      [theirs, ours],
    ] as const) {
      const [text, reasons] = await wordsOf([base, mine, other]);
      expect(text).toBe(mine);
      expect(new Set(reasons)).toEqual(new Set(['words']));
      expect(await wordsOf([base, mine, other], 'ours')).toEqual([mine, []]);
      expect(await wordsOf([base, mine, other], 'theirs')).toEqual([other, []]);
    }
  });

  it.each<[string, ...Texts]>([
    [
      'a join across a paragraph that the other side wrote on a blank line',
      'First one.||Second one.',
      'First one.|A whole new paragraph.|Second one.',
      'First one. Second one.',
    ],
    ['a join beside a new paragraph', 'ab cd|ef gh', 'ab cd|new words|ef|gh', 'ab cd ef gh'],
    ['a split beside a word that went', 'ab cd ef gh', 'ab|ef gh', 'ab cd|ef gh'],
    [
      'two joins, with a paragraph that went',
      'First one.|Second one.|Third one.',
      'Second one. Third one.',
      'First one. Second one.|Third one.',
    ],
    [
      'two joins, with words that went',
      'ab cd ef gh|ij kl mn op|qr st uv wx',
      'ab cd ef gh|ij kl mn st uv wx',
      'ab cd ef gh ij kl mn op qr st uv wx',
    ],
    [
      'a join beside a split at a word that went',
      'ab cd ef gh|ij kl|mn op|qr st',
      'cd ef gh|ij kl mn op qr st',
      'ab|cd ef gh|ij kl mn op|qr st',
    ],
    [
      'a split of a paragraph that the other side wrote anew',
      'Bring the old map to the camp at night',
      'We know that map is a fake',
      'Bring the old map|to the camp at night',
    ],
    [
      'a join of two paragraphs where both took one of two like words',
      'Go on. Go on.|Go on and on',
      'Go on. Go on. Go on and',
      'Go on.|Go on and on',
    ],
  ])('stays a conflict: %s', async (_what, base, ours, theirs) => {
    for (const texts of [[base, ours, theirs] as const, [base, theirs, ours] as const]) {
      const [, reasons] = await wordsOf(texts);
      expect(reasons).not.toEqual([]);
      expect(shared(texts)).toBeUndefined();
    }
  });

  it('is shared nowhere in a stretch with a join across a new paragraph', async () => {
    const texts = ['ab cd|ef gh', 'ab|cd|new words|ef gh', 'ab cd ef gh'] as const;
    expect(await wordsOf(texts)).toEqual(['ab|cd|new words ef gh', []]);
    expect(shared(texts)).toBeUndefined();
    expect(shared([texts[0], texts[2], texts[1]])).toBeUndefined();
  });

  it.each<[string, ...Texts, string]>([
    [
      'one word',
      'map old the|the old',
      'new map old the|old',
      'map old the one|the old',
      'new map old the one|old',
    ],
    [
      'a like word, gone before an end and typed after it',
      'old camp|camp camp the river',
      'old|camp camp camp the river',
      'old camp new|camp camp the',
      'old new|camp camp camp the',
    ],
    [
      'a sentence',
      'She said no. No.|No. She left.',
      'She said yes.|No. She left now.',
      'She said no. No.|Well, No. She left.',
      'She said yes.|Well, No. She left now.',
    ],
  ])('is none where no side splits or joins: %s', async (_what, base, ours, theirs, result) => {
    for (const texts of [[base, ours, theirs] as const, [base, theirs, ours] as const]) {
      expect(await wordsOf(texts)).toEqual([result, []]);
      expect(shared(texts)).toBeUndefined();
    }
  });

  it('is none in paragraphs with too many words to compare', () => {
    const long = Array.from({ length: 2100 }, (_, at) => `w${at}`).join(' ');
    expect(shared([long, `${long} new`, long.replace(' w9 ', '|w9 ')])).toBeUndefined();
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
      'at the split',
      'aa bb cc dd',
      'aa bb one cc dd',
      'aa bb|two cc dd',
      'aa bb|one cc dd',
      'aa bb|two cc dd',
    ],
    [
      'the first word after a split',
      'aa bb cc dd ee',
      'aa one bb cc dd ee',
      'aa|two bb cc dd ee',
      'aa|one bb cc dd ee',
      'aa|two bb cc dd ee',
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

  it('leaves no empty link where the other side splits right beside a link', async () => {
    const linked = link('https://a.example', 'bb');
    for (const [theirs, links] of [
      [`aa|${linked} cc`, [0, 1]],
      [`aa ${linked}|cc`, [1, 0]],
    ] as const) {
      const [base, ours, other] = broken([`aa ${linked} cc`, `aa ${linked} cc new`, theirs]).map(
        (text) => readDocumentText(rtfDocument(text)),
      );
      const { document, conflicts } = await mergeDocument(PROJECT, base!, ours!, other!);
      expect(conflicts).toEqual([]);
      const held = document.paragraphs.map(({ content }) =>
        content.filter(({ kind }) => kind === 'link'),
      );
      expect(held.map(({ length }) => length)).toEqual(links);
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

describe('a paragraph that one side changed beside a split in conflict', () => {
  const BASE = 'aa bb cc|dd ee ff gg|hh';
  const SPLIT = 'dd ee|ff gg';

  it.each<[string, Texts, string]>([
    [
      'above it',
      [BASE, `aa bb cc|dd ee mine|ff gg|hh`, `aa bb cc new|${SPLIT}|hh`],
      'aa bb cc new|dd ee mine|ff gg|hh',
    ],
    [
      'above it, with new paragraphs at the split',
      [BASE, 'aa bb cc|dd ee mine|more mine|last|ff gg|hh', `aa bb cc new|${SPLIT}|hh`],
      'aa bb cc new|dd ee mine|more mine|last|ff gg|hh',
    ],
    [
      'below it, with new paragraphs at the split',
      [
        'aa bb cc dd|ee ff gg|hh',
        'aa bb mine|more mine|last|cc dd|ee ff gg|hh',
        'aa bb|cc dd|ee ff gg new|hh',
      ],
      'aa bb mine|more mine|last|cc dd|ee ff gg new|hh',
    ],
    [
      'above it, with a new paragraph between the two',
      [BASE, 'aa bb cc|own|dd ee mine|more|ff gg|hh', `aa bb cc new|${SPLIT}|hh`],
      'aa bb cc new|own|dd ee mine|more|ff gg|hh',
    ],
  ])('merges: %s', async (_what, texts, words) => {
    for (const choice of [undefined, 'ours', 'both'] as const) {
      expect((await wordsOf(texts, choice))[0]).toBe(words);
    }
  });
});

describe('a paragraph that one side alone changed, next to paragraphs in conflict', () => {
  const BASE = 'w0 w1 w2 w3|w4 w5 w6 w7|w8 w9 w10 w11|w12 w13 w14 w15';

  it.each<[string, Texts, string]>([
    [
      'below a split where the other side took the last word',
      [
        BASE,
        'w0 w1|w2 w3|w4 w5 w6 o1|w8 w9 w10 o2|w12 w13 w14 w15',
        'w0 w1 t0|w2 w3|w4 w5 t1|w6 w7|w8 w9|w10 w11|w12 w13 w14 w15 only',
      ],
      'w0 w1|w2 w3|w4 w5 w6 o1|w8 w9 w10 o2|w12 w13 w14 w15 only',
    ],
    [
      'above a split, and below a paragraph that both changed',
      [
        BASE,
        'w0 w1 w2 w3|w4 w5 w6 o1|w8 w9 w10 w11|w12 o3|w13 w14 w15',
        'w0 w1 w2 w3|w4 t1 w6 w7|w8 w9 w10 w11 only|w12|w13 w14 w15',
      ],
      'w0 w1 w2 w3|w4 t1 w6 o1|w8 w9 w10 w11 only|w12 o3|w13 w14 w15',
    ],
  ])('merges: %s', async (_what, texts, words) => {
    const [merge, reasons] = await wordsOf(texts);
    expect(merge).toBe(words);
    expect(reasons).not.toEqual([]);
  });
});

describe('a choice of both at a split where one side alone typed', () => {
  const BASE = 'aa bb cc|dd ee ff gg|hh';

  it.each<[string, Texts, string]>([
    [
      'with a new paragraph of the other side above it',
      [BASE, 'aa bb cc|dd ee mine|ff gg|hh', 'aa bb cc|new|dd ee|ff gg|hh'],
      'aa bb cc|new|dd ee mine|ff gg|hh',
    ],
    [
      'with a new paragraph of the other side below it',
      [BASE, 'aa bb cc|dd ee|mine ff gg|hh', 'aa bb cc|dd ee|ff gg|new|hh'],
      'aa bb cc|dd ee|mine ff gg|new|hh',
    ],
    [
      'with new paragraphs at the split',
      [BASE, 'aa bb cc|dd ee mine|more mine|last|ff gg|hh', 'aa bb cc new|dd ee|ff gg|hh'],
      'aa bb cc new|dd ee mine|more mine|last|ff gg|hh',
    ],
    [
      'that the other side alone made, with a new paragraph below it',
      [BASE, 'aa bb cc|dd ee mine ff gg|hh', 'aa bb cc|dd ee|ff gg|new|hh'],
      'aa bb cc|dd ee mine|ff gg|new|hh',
    ],
  ])('has the text of both: %s', async (_what, texts, words) => {
    expect(await wordsOf(texts, 'both')).toEqual([words, []]);
    expect(await wordsOf(swapped(texts), 'both')).toEqual([words, []]);
  });

  it('stays a conflict with no choice', async () => {
    const [, reasons] = await wordsOf([
      BASE,
      'aa bb cc|dd ee mine|ff gg|hh',
      'aa bb cc|new|dd ee|ff gg|hh',
    ]);
    expect(reasons).not.toEqual([]);
  });
});

describe('a conflict beside a split or a join', () => {
  const [one, other] = ['Bring the old map to camp.', 'Bring the old map to town.'];

  it.each<[string, Texts, object]>([
    [
      'words after a split',
      ['aa bb|cc dd', 'new aa bb|cc one', 'aa|bb|cc two'],
      { paragraph: 1, start: 3, end: 5 },
    ],
    [
      'words in the last part of a split',
      ['aa bb cc', 'aa bb cc one', 'aa|bb cc two'],
      { paragraph: 0, start: 8, end: 8 },
    ],
    [
      'words after a join',
      ['aa bb|cc dd', 'new aa bb|cc dd one', 'aa bb cc dd two'],
      { paragraph: 1, start: 5, end: 5 },
    ],
    [
      'a paragraph after a split',
      ['aa bb|cc', `new aa bb|${one}|cc`, `aa|bb|${other}|cc`],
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

  it('is beside the paragraph that one side splits, where the second part has its own alignment', async () => {
    const texts = broken(['xx|aa bb cc dd', 'xx|aa bb cc dd new', String.raw`xx|aa bb|\qc cc dd`]);
    const typed = { paragraph: 1, start: 11, end: 11 };
    const part = { first: 2, count: 0 };
    expect((await merged(texts)).conflicts).toMatchObject([
      { reason: 'removed', edit: part, over: typed },
    ]);
    expect((await merged(swapped(texts))).conflicts).toMatchObject([
      { reason: 'removed', edit: typed, over: part },
    ]);
  });

  it('has the one paragraph of the base, where both parts of a split get another level', async () => {
    const { conflicts } = await merged(
      broken(['xx|aa bb', `xx|${level(1, 'new aa bb')}`, `xx|${level(2, 'aa|bb')}`]),
    );
    expect(conflicts.map(({ edit }) => edit)).toMatchObject([
      { kind: 'style', paragraph: 1 },
      { kind: 'style', paragraph: 1 },
    ]);
  });

  it('has the first of two paragraphs, where a link is over both that one side joins', async () => {
    const [mine, others] = ['https://one.example', 'https://two.example'];
    const { conflicts } = await merged(
      broken([
        'aa bb|cc dd',
        `new aa ${link(mine, 'bb')}|${link(mine, 'cc')} dd`,
        `aa ${link(others, 'bb cc')} dd`,
      ]),
    );
    expect(conflicts).toMatchObject([
      {
        edit: { paragraph: 0, start: 3, end: 5 },
        over: { paragraph: 1, start: 0, end: 2 },
      },
    ]);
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
      .map((_, at, all) => only(all.slice(0, at + 1).join(' '), isOwn).at(-1)!),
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

/** Whether a typed word of one version stands in a merge between its words, with no end but its own. */
function isInPlace(text: string, side: string, word: string, isSettled: boolean) {
  const [place, was] = [placeOf(text, word), placeOf(side, word)];
  const isCut = place.ends.some((ends, at) => ends && !was.ends[at]);
  return place.beside.join() === was.beside.join() && !(isSettled && isCut);
}

/** What a merge with no conflict does to the rule, or nothing where it holds. */
function brokenBy([base, ours, theirs]: Texts, text: string) {
  const found: string[] = [];
  for (const side of [ours, theirs]) {
    const typed = only(side, isTyped);
    found.push(...typed.filter((word) => !isInPlace(text, side, word, true)));
  }
  const ends = [base, ours, theirs, text].map(endsIn);
  for (const word of only(base, isOwn).slice(0, -1)) {
    const [was, mine, other, now] = ends.map((each) => each.has(word));
    found.push(...(now === (mine === was ? other : mine) ? [] : [`the end after ${word}`]));
  }
  return found;
}

/** What one side's choice for each conflict does to the rule: that side has each of its words and ends. */
function brokenByChoice([base, ours, theirs]: Texts, text: string, choice: Choice) {
  const side = choice === 'ours' ? ours : theirs;
  const [was, mine, now] = [base, side, text].map(endsIn);
  return [
    ...only(side, isTyped).filter((word) => !isInPlace(text, side, word, false)),
    ...[...mine!].filter((word) => !was!.has(word) && !now!.has(word)),
  ];
}

/** The items of a list in parts of one size, each with its number, as a test for each part takes them. */
const inParts = <T>(all: readonly T[], size: number): [number, T[]][] =>
  Array.from({ length: Math.ceil(all.length / size) }, (_, at) => [
    at + 1,
    all.slice(at * size, (at + 1) * size),
  ]);

/** Makes a number of things from the numbers of one seed. */
function madeFrom<T>(seed: number, length: number, make: (random: (limit: number) => number) => T) {
  const random = numbers(seed);
  return Array.from({ length }, () => make(random));
}

it.each(inParts(madeFrom(20_270_101, 400, madeUp), 20))(
  'keeps each typed word between its words in made-up paragraphs, part %i',
  async (_part, all) => {
    const faults: unknown[] = [];
    for (const texts of all) {
      const [merge, left] = await wordsOf(texts);
      const found = left.length > 0 ? [] : brokenBy(texts, merge);
      for (const choice of ['ours', 'theirs'] as const) {
        const [text, reasons] = await wordsOf(texts, choice);
        const isBase = only(text, isOwn).join(' ') === only(texts[0], isOwn).join(' ');
        found.push(...reasons, ...(isBase ? [] : ['the words of the base']));
        found.push(...brokenByChoice(texts, text, choice));
      }
      faults.push(...(found.length > 0 ? [{ texts, merge, found }] : []));
    }
    expect(faults).toEqual([]);
  },
);

/** A word of a made-up text, or an end of a paragraph. Two like words are two items. */
interface Item {
  word: string;
}

const LIKE = ['the', 'old', 'map', 'and'];

const textOf = (items: readonly Item[]) =>
  items
    .map(({ word }) => word)
    .join(' ')
    .replaceAll(/ ?\| ?/gu, END);

/** An end after the last word starts no paragraph. */
const withoutLastEnds = (items: readonly Item[]) =>
  items.slice(0, items.findLastIndex(({ word }) => word !== END) + 1);

const anyOf = (random: (limit: number) => number): Item => ({ word: LIKE[random(LIKE.length)]! });

/**
 * A version of a text with words typed and taken away, paragraphs split and joined, and new ones put in.
 * With `isStill`, no paragraph is split, joined or new.
 */
function rewritten(
  random: (limit: number) => number,
  base: readonly Item[],
  name: string,
  isStill: boolean,
): Item[] {
  const items = [...base];
  for (let change = 0; change < 2; change += 1) {
    const at = random(items.length + 1);
    const kind = random(isStill ? 2 : 6);
    const typed = { word: `${name}${change}` };
    const beside = [items[at - 1], items[at + 1]];
    // Which of two like words went, or which of two ends, no text shows.
    const isAlone = beside.every((each) => each?.word !== items[at]?.word);
    const isJoin =
      beside.every((each) => each && each.word !== END && base.includes(each)) &&
      beside[0]!.word !== beside[1]!.word;
    if (kind === 0) {
      items.splice(at, 0, typed);
    } else if (items[at]?.word === END) {
      items.splice(at, !isStill && isJoin ? 1 : 0);
    } else if (kind === 1) {
      items.splice(at, isAlone ? 1 : 0);
    } else if (kind === 2) {
      const end = items.findIndex(({ word }, place) => place >= at && word === END);
      items.splice(end < 0 ? items.length : end, 0, { word: END }, typed);
    } else {
      items.splice(at, 0, { word: END });
    }
  }
  return withoutLastEnds(items);
}

/** Whether two texts are the same but for their blank paragraphs, which look alike. */
const isAlike = (one: string, other: string) =>
  one.replaceAll(/\|+/gu, END) === other.replaceAll(/\|+/gu, END);

/** What each version has between the words and the ends of the base that both sides kept. */
function betweenKept(base: readonly Item[], kept: readonly Item[], side: readonly Item[]) {
  const places = [-1, ...kept.map((each) => side.indexOf(each)), side.length];
  return places
    .slice(1)
    .map((place, at) => side.slice(places[at]! + 1, place).filter((each) => !base.includes(each)));
}

/** New text in two parts: the words in a paragraph of the base, and the new paragraphs beside it. */
function partsOf(items: readonly Item[], isBefore: boolean) {
  const ends = items.flatMap(({ word }, at) => (word === END ? [at] : []));
  const at = isBefore ? (ends.at(-1) ?? -1) + 1 : (ends[0] ?? items.length);
  const [first, last] = [items.slice(0, at), items.slice(at)];
  return isBefore ? { words: last, paragraphs: first } : { words: first, paragraphs: last };
}

/**
 * The new texts of both sides at one place, in each order that they can have. At an end of a paragraph, the
 * words of one side stay in that paragraph, and the new paragraphs of both go beside it. None where only a
 * conflict holds both.
 */
function ordersOf(own: readonly Item[], next: readonly Item[], edge?: 'start' | 'end'): Item[][] {
  if (own.length === 0 || next.length === 0 || isAlike(textOf(own), textOf(next))) {
    return [[...(own.length > 0 ? own : next)]];
  }
  const isBefore = edge === 'start';
  const [mine, other] = [partsOf(own, isBefore), partsOf(next, isBefore)];
  if (!edge || (mine.words.length > 0 && other.words.length > 0)) {
    return [];
  }
  const words = [...mine.words, ...other.words];
  return [
    [...mine.paragraphs, ...other.paragraphs],
    [...other.paragraphs, ...mine.paragraphs],
  ].map((paragraphs) => (isBefore ? [...paragraphs, ...words] : [...words, ...paragraphs]));
}

/** Which edge of a paragraph a place between two items of the base is. */
function edgeAt(before: Item | undefined, after: Item | undefined) {
  if (!after || after.word === END) {
    return 'end';
  }
  return !before || before.word === END ? 'start' : undefined;
}

/** The texts that hold the changes of both sides, or none where only a conflict can. */
function bothIn(
  base: readonly Item[],
  ours: readonly Item[],
  theirs: readonly Item[],
): Set<string> {
  const kept = base.filter((each) => ours.includes(each) && theirs.includes(each));
  const [mine, other] = [ours, theirs].map((side) => betweenKept(base, kept, side));
  let texts: Item[][] = [[]];
  for (const [at, own] of mine!.entries()) {
    const next = kept.slice(at, at + 1);
    const beside = other![at]!;
    // A word of the base that went from there can have been between the two.
    const isGone = base.indexOf(kept[at] ?? base.at(-1)!) - base.indexOf(kept[at - 1]!) > 1;
    const ways = [
      ...ordersOf(own, beside, edgeAt(kept[at - 1], kept[at])),
      ...(isGone
        ? [
            [...own, ...beside],
            [...beside, ...own],
          ]
        : []),
    ];
    texts = texts.flatMap((text) => ways.map((way) => [...text, ...way, ...next]));
  }
  return new Set(texts.map((text) => textOf(withoutLastEnds(text))));
}

/** Made-up versions of a text with like words. */
function madeAlike(random: (limit: number) => number) {
  const isStill = random(3) === 0;
  const base = withoutLastEnds(
    Array.from({ length: 3 + random(6) }, (_, at) =>
      at > 0 && random(4) === 0 ? { word: END } : anyOf(random),
    ),
  );
  const ours = rewritten(random, base, 'o', isStill);
  return { isStill, base, ours, theirs: rewritten(random, base, 't', isStill) };
}

it.each(inParts(madeFrom(20_270_102, 1500, madeAlike), 50))(
  'shares only what holds both changes, in made-up paragraphs with like words, part %i',
  async (_part, all) => {
    const faults: unknown[] = [];
    let count = 0;
    for (const { isStill, base, ours, theirs } of all) {
      for (const [mine, other] of [
        [ours, theirs],
        [theirs, ours],
      ] as const) {
        const texts = [textOf(base), textOf(mine), textOf(other)] as const;
        const found = shared(texts);
        if (found) {
          count += 1;
          const [text, reasons] = await wordsOf(texts);
          const isHeld =
            reasons.length > 0 ||
            [...bothIn(base, mine, other)].some((each) => isAlike(each, text));
          faults.push(...(isStill || !isHeld ? [{ texts, text }] : []));
        }
      }
    }
    expect(faults).toEqual([]);
    expect(count).toBeGreaterThan(0);
  },
);

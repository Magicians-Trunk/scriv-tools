import { describe, expect, it } from 'vite-plus/test';
import { bareSections, changedBack } from '../../test/changed-back.ts';
import { fixtureProject, STYLES } from '../../test/fixture.ts';
import type { ItemSpec } from '../../test/binder-items.ts';
import {
  annotation,
  APOSTROPHE,
  codeSpan,
  EM_DASH,
  footnote,
  link,
  PARA,
  preserved,
  QUOTE_CLOSE,
  QUOTE_OPEN,
  struck,
  table,
} from '../../test/rtf-builder.ts';
import { readModel } from '../project/model.ts';
import { compileModel } from './compile.ts';
import type { CompileWarning } from './compile-contents.ts';
import type { ProjectOptions } from './project-options.ts';
import type { Scrformat } from './scrformat.ts';

/** Pandoc's syntax, as each format of Scrivener's can have it. */
function pandoc(format: Scrformat): void {
  bareSections(format);
  format.mmd!.usePandocSyntax = true;
}

/** The style that writes an alert, which marks a format for GitHub's Markdown. */
const NOTE = { name: 'Note', id: 'F-NOTE', type: 'Para', prefix: '> [!NOTE]\n' } as const;

/** A format for GitHub's Markdown. */
function gitHub(format: Scrformat): void {
  pandoc(format);
  format.styles!.push(NOTE);
}

/** The same, with a style that writes the tildes itself. */
function withStyle(format: Scrformat): void {
  gitHub(format);
  format.styles!.push({ name: 'Struck', id: 'F-STRUCK', type: 'Char', prefix: '~~', suffix: '~~' });
}

const converts = (options: ProjectOptions) =>
  void (options.convertRichTextToMmd = { convert: true });
const keeps = (options: ProjectOptions) => void (options.removeFootnotes = false);

/** Keeps the annotations too. */
function keepsAnnotations(options: ProjectOptions): void {
  keeps(options);
  options.removeAnnotations = false;
}

/** Takes Preserve Formatting as raw markup. */
function keepsRaw(options: ProjectOptions): void {
  converts(options);
  options.treatPreservedAsRaw = true;
}

const deletes = (options: ProjectOptions) => void (options.deleteStruckThroughText = true);

/** The compile of a text, and what it warns of. */
async function compiled(
  text: string,
  format: (format: Scrformat) => void = gitHub,
  set: (options: ProjectOptions) => void = keeps,
  item: Partial<ItemSpec> = {},
) {
  const project = await fixtureProject({
    items: [{ id: 'A', title: 'First', text, ...item }],
    styles: [{ name: 'Struck', id: 'S-STRUCK', type: 'Char' }],
    format,
    compile: ({ projectSettings }) => set(projectSettings.options),
  });
  const warnings: CompileWarning[] = [];
  const onWarning = (warning: CompileWarning) => void warnings.push(warning);
  const output = await compileModel(await readModel(project), { onWarning });
  return { output, warned: warnings.map(({ message }) => message) };
}

describe('struck-through text in a format for GitHub', () => {
  it.each([
    ['on', converts],
    ['off', keeps],
  ])('goes between tildes with Convert rich text %s', async (_, set) => {
    const { output, warned } = await compiled(`one ${struck('two ')}three`, gitHub, set);
    expect(output).toBe('one ~~two~~ three');
    expect(warned).toEqual([]);
  });

  it.each<[string, string, string, ((options: ProjectOptions) => void)?]>([
    ['on each line', struck(`one${PARA}${PARA}two`), '~~one~~\n\n~~two~~'],
    ['around text that touches', `${struck('one')}${struck(' two')}`, '~~one two~~'],
    ['outside bold', struck('{\\b one} two'), '~~**one** two~~', converts],
    ['in a footnote', `a${footnote(struck('one'))}`, 'a[^cf1]\n\n[^cf1]: ~~one~~'],
    ['not around spaces alone', `one${struck('  ')}two`, 'one  two'],
  ])('writes them %s', async (_, text, written, set = keeps) => {
    expect(await compiled(text, gitHub, set)).toEqual({ output: written, warned: [] });
  });

  it('writes them in a table cell', async () => {
    const { output } = await compiled(table([[{ text: struck('one') }], [{ text: 'two' }]]));
    expect(output).toContain('| ~~one~~ |');
  });

  it('writes no more in a style that writes them itself', async () => {
    const text = `<$Scr_Cs::0>${struck('one')}<!$Scr_Cs::0>`;
    const written = await compiled(text, withStyle, keeps, { styles: ['S-STRUCK'] });
    expect(written).toEqual({ output: '~~one~~', warned: [] });
  });

  it('writes none where a reader would show them, and warns', async () => {
    const inCode = await compiled(codeSpan(0, struck('one')), gitHub, keeps, {
      styles: [STYLES.codeSpan],
    });
    expect(inCode.output).toBe('`one`');
    expect(inCode.warned).toEqual([expect.stringContaining('strikethrough')]);
    const inWord = await compiled(`a${struck('.b')} ${struck('two')}`);
    expect(inWord.output).toBe('a.b ~~two~~');
    expect(inWord.warned).toHaveLength(1);
  });

  it('leaves the text out with Delete struck-through text on', async () => {
    const written = await compiled(`one ${struck('two ')}three`, gitHub, deletes);
    expect(written).toEqual({ output: 'one three', warned: [] });
  });
});

/**
 * Texts whose compile changes text beside struck words, inside them, or in place of them, with what
 * the compile writes with Convert rich text off, and with it on where that differs.
 */
const BESIDE_EDITS: [string, string, string, string?][] = [
  ['a curly quote before it', `It${APOSTROPHE}s ${struck('old')} new.`, "It's ~~old~~ new."],
  ['curly quotes in it', `a ${struck(`${QUOTE_OPEN}old${QUOTE_CLOSE}`)} b`, 'a ~~"old"~~ b'],
  ['a dash after it', `${struck('old')} ${EM_DASH} new`, '~~old~~ --- new'],
  ['a filled placeholder before it', `<$title> ${struck('old')}`, 'First ~~old~~'],
  ['a filled placeholder in it', `a ${struck('<$title> old')} b`, 'a ~~First old~~ b'],
  ['a placeholder that is all of it', `a ${struck('<$title>')} b`, 'a ~~First~~ b'],
  ['a replacement before it', `cat ${struck('old')}`, 'tiger ~~old~~'],
  ['a replacement of it', `a ${struck('cat')} b`, 'a ~~tiger~~ b'],
  ['a replacement from it on', `a ${struck('old lon')}g b`, 'a ~~old s~~b'],
  ['a typed star before it', `*a* ${struck('old')}`, '*a* ~~old~~', String.raw`\*a\* ~~old~~`],
  ['a typed star at its start', struck('*old b'), '~~*old b~~', String.raw`~~\*old b~~`],
  [
    'typed underscores in it',
    struck('a _old_ word'),
    '~~a _old_ word~~',
    String.raw`~~a \_old\_ word~~`,
  ],
  [
    'a typed escape before it',
    String.raw`\\* ${struck('old')}`,
    String.raw`\* ~~old~~`,
    String.raw`\\\* ~~old~~`,
  ],
  [
    'an empty placeholder paragraph before it',
    `a${PARA}<$synopsis>${PARA}${struck('old')}`,
    'a\n\n~~old~~',
  ],
];

/** A format for GitHub with replacements. */
function replacing(format: Scrformat): void {
  gitHub(format);
  format.replacements = [
    { replace: 'cat', with: 'tiger' },
    { replace: 'long ', with: 's' },
  ];
}

describe('struck-through text beside a change that the compile makes', () => {
  it.each(BESIDE_EDITS)('keeps its marks with %s', async (_, text, written, on = written) => {
    expect(await compiled(text, replacing, keeps)).toEqual({ output: written, warned: [] });
    expect(await compiled(text, replacing, converts)).toEqual({ output: on, warned: [] });
  });

  it('writes them in an annotation, in raw text and on a placeholder of a link', async () => {
    const parts = [annotation(`a ${struck('b')}`), link('scrivlnk://A', struck('<$title>'))];
    const { output, warned } = await compiled(parts.join(' '), gitHub, keepsAnnotations);
    expect(output).toMatch(/a ~~b~~.* ~~First~~/);
    expect(warned).toEqual([]);
    expect(await compiled(preserved(`a ${struck('b')}`), gitHub, keepsRaw)).toEqual({
      output: 'a ~~b~~',
      warned: [],
    });
  });

  it('warns where the struck text is an include', async () => {
    for (const include of [struck('<$include:B>'), link('scrivlnk://B', struck('<$include>'))]) {
      const { warned } = await compiled(include, gitHub, keeps, {
        children: [{ id: 'B', title: 'B', text: 'b' }],
      });
      expect(warned).toEqual([expect.stringContaining('strikethrough')]);
    }
  });

  it('warns where a replacement takes in text before it', async () => {
    const { output, warned } = await compiled(`a lo${struck('ng old')} b`, replacing);
    expect(output).toBe('a s~~old~~ b');
    expect(warned).toEqual([expect.stringContaining('strikethrough')]);
    const whole = await compiled(`a lo${struck('n')}g b`, replacing);
    expect(whole.output).toBe('a sb');
    expect(whole.warned).toHaveLength(1);
  });
});

describe('struck-through text in a format of Scrivener’s', () => {
  it.each([
    ['MultiMarkdown', bareSections],
    ['Pandoc', pandoc],
  ])('is plain words in %s, with a warning', async (_, format) => {
    for (const set of [converts, keeps]) {
      const { output, warned } = await compiled(`one ${struck('two')}`, format, set);
      expect(output).toBe('one two');
      expect(warned).toEqual([expect.stringContaining('~~')]);
    }
  });
});

/** What comes back of a change to a text with a struck word. */
const back = (change: readonly [string, string]) =>
  changedBack({ text: `one ${struck('two')} three` }, change, keeps, { format: gitHub });

describe('a change to struck-through text in the compiled file', () => {
  it('comes back struck through', async () => {
    const { compiled: was, paragraphs, reasons } = await back(['two', 'four']);
    expect(was).toBe('one ~~two~~ three');
    expect(reasons).toEqual([]);
    expect(paragraphs[0]!.text).toEqual([
      { text: 'one ' },
      { text: 'four', strike: true },
      { text: ' three' },
    ]);
  });

  it('takes the look away with its tildes, and brings it with new ones', async () => {
    const plain = await back(['~~two~~', 'two']);
    expect(plain.reasons).toEqual([]);
    expect(plain.paragraphs[0]!.text).toEqual([{ text: 'one two three' }]);
    const more = await back([' three', ' ~~three~~']);
    expect(more.reasons).toEqual([]);
    expect(more.paragraphs[0]!.text.filter(({ strike }) => strike).map(({ text }) => text)).toEqual(
      ['two', 'three'],
    );
  });
});

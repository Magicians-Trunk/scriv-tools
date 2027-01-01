import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles } from '../../test/fixture.ts';
import { compileProject } from '../../test/compile-project.ts';
import { compileOff, compileOn } from '../../test/setting-trial.ts';
import { readTextAsync } from '../project/files.ts';
import { openInMemory } from '../project/project.ts';
import { BoundText } from '../rtf/bound-text.ts';
import { feeds } from './replacement-feeds.ts';
import { newReplacer, rowLoss } from './replacements.ts';
import type { Replacement } from './replacements.ts';
import type { CompileXml } from './compile-xml.ts';

const replaceText = (text: string, replacements: Replacement[]) =>
  newReplacer()(BoundText.of(text), replacements).text;

const replacement = (overrides: Partial<Replacement>): Replacement => ({
  replace: '',
  with: '',
  regex: false,
  caseSensitive: false,
  ...overrides,
});

/**
 * The text of a Scrivener 3.5.2 sample: two notes, whose titles and text hold "cat" as a
 * word and inside other words, with a project replacement of "cat" by "dog" as whole words.
 */
const SAMPLE = {
  items: [
    {
      id: 'ONE',
      type: 'Folder' as const,
      title: 'Cats and Concatenation',
      children: [
        {
          id: 'ONE-T',
          text: 'The cat sat by the lantern. We concatenate the strings before the cat naps.',
        },
      ],
    },
    {
      id: 'TWO',
      type: 'Folder' as const,
      title: 'Second Note',
      children: [
        {
          id: 'TWO-T',
          text: 'Another cat walked past the old mill. Nobody here can concatenate a cat.',
        },
      ],
    },
  ],
  compile: ({ projectSettings }: CompileXml) => {
    projectSettings.replacements = [{ replace: 'cat', with: 'dog', wholeWord: true }];
  },
};

describe('a project replacement with Whole Word', () => {
  it('writes the attribute as Scrivener does, and compiles as Scrivener compiled the sample', async () => {
    const { dir, files } = fixtureFiles(SAMPLE);
    expect(
      await readTextAsync(files.promises, path.join(dir, 'Settings', 'compile.xml')),
    ).toContain('<Replacement WholeWord="Yes">');
    const output = await compileProject(await openInMemory(dir, files), { author: 'Ada' });
    expect(output).toContain('[Cats and Concatenation]');
    expect(output).toContain(
      'The dog sat by the lantern. We concatenate the strings before the dog naps.',
    );
    expect(output).toContain(
      'Another dog walked past the old mill. Nobody here can concatenate a dog.',
    );
  });
});

describe('newReplacer', () => {
  it('runs in order, each feeding the next', () => {
    const replacements = [
      replacement({ replace: 'alpha', with: 'beta' }),
      replacement({ replace: 'beta', with: 'gamma' }),
    ];
    expect(replaceText('alpha beta', replacements)).toBe('gamma gamma');
  });

  it('skips a replacement that is switched off', () => {
    const off = replacement({ replace: 'alpha', with: 'gamma', ignore: true });
    expect(replaceText('alpha', [off, replacement({ replace: 'alpha', with: 'beta' })])).toBe(
      'beta',
    );
  });

  it('matches plain text in any case, writing capitals only for an all-capitals match', () => {
    const colour = replacement({ replace: 'Colour', with: 'color' });
    expect(replaceText('Colour colour COLOUR 3.', [colour])).toBe('color color COLOR 3.');
    const strict = replacement({ replace: 'Teh', with: 'The', caseSensitive: true });
    expect(replaceText('Teh teh TEH', [strict])).toBe('The teh TEH');
    const symbols = replacement({ replace: '1+1', with: 'two' });
    expect(replaceText('1+1 and 11', [symbols])).toBe('two and 11');
  });

  it('reads $@ as any text on one line, used wherever the replacement repeats it', () => {
    const emphasis = replacement({ replace: '<<em:$@>>', with: '*$@* ($@)' });
    expect(replaceText('<<em:a b>> <<em:>> <<em:x\ny>>', [emphasis])).toBe(
      '*a b* (a b) ** () <<em:x\ny>>',
    );
  });

  it('runs regular expressions with back-references, ignoring case unless asked', () => {
    const pixels = replacement({ replace: '(\\d+)px', with: '$1 pixels', regex: true });
    expect(replaceText('10px 3PX', [pixels])).toBe('10 pixels 3 pixels');
    const strict = replacement({ replace: 'a(b)', with: '$1', regex: true, caseSensitive: true });
    expect(replaceText('ab AB', [strict])).toBe('b AB');
  });

  it("reads a regular expression's replacement text as ICU does: backslash escapes, $n groups", () => {
    const icu = replacement({ replace: 'a(b)?', with: '\\\\x\\$1 $1 $2 $& $', regex: true });
    expect(replaceText('ab a', [icu])).toBe('\\x$1 b  $& $ \\x$1   $& $');
  });

  // Each row holds what NSRegularExpression of macOS writes, the engine that Scrivener uses.
  it.each([
    ['(\\d) thousand', '$1000', '5 thousand', '5000'],
    ['(a)', '$01', 'a', 'a1'],
    ['(a)', '$1\\', 'a', 'a'],
    ['a', '$12', 'a', '2'],
    ['(a)(b)(c)(d)(e)(f)(g)(h)(i)(j)', '$100', 'abcdefghij', 'j0'],
    ['(a)(b)(c)(d)(e)(f)(g)(h)(i)(j)', '$012', 'abcdefghij', 'a2'],
    ['(a)(b)(c)(d)(e)(f)(g)(h)(i)(j)', '$123', 'abcdefghij', '3'],
  ])('finds the group that %s with "%s" names as the engine of macOS does', (...row) => {
    const [replace, put, text, becomes] = row;
    expect(replaceText(text, [replacement({ replace, with: put, regex: true })])).toBe(becomes);
  });

  it('stops on a $n whose group JavaScript does not keep as ICU does', () => {
    const lost = { replace: '(?:(a)|b)+', regex: true };
    expect(replaceText('ab', [replacement({ ...lost, with: 'x' })])).toBe('x');
    expect(() => replaceText('ab', [replacement({ ...lost, with: '$1' })])).toThrow(
      'Unsupported: regular expression (?:(a)|b)+: the group $1, which repeats and can be without text',
    );
  });

  it('keeps an emoji whole at the end of a text', () => {
    const end = { replace: '$', with: '!', regex: true };
    expect(replaceText('hi 😀', [replacement(end)])).toBe('hi 😀!');
    const any = replacement({ replace: 'a$@b', with: '-$@-' });
    expect(replaceText('a😀b', [any])).toBe('-😀-');
  });

  it("reads the pattern in ICU's syntax, its groups numbered as ICU numbers them", () => {
    const atomic = replacement({ replace: '(?>(\\w+))-(\\d)', with: '$2$1$3', regex: true });
    expect(replaceText('café-1', [atomic])).toBe('1café');
    const quoted = replacement({ replace: '\\Q1+1\\E', with: 'two', regex: true });
    expect(replaceText('1+1 11', [quoted])).toBe('two 11');
  });

  it('matches a pattern that ignores case by full case folding, as ICU does', () => {
    const street = replacement({ replace: 'strasse', with: 'street', regex: true });
    expect(replaceText('Straße STRASSE', [street])).toBe('street street');
    const strict = replacement({ replace: 'ss', with: 'x', regex: true, caseSensitive: true });
    expect(replaceText('ß ss', [strict])).toBe('ß x');
    const group = replacement({ replace: '(stra)(ss)e', with: '$2', regex: true });
    expect(replaceText('Straße', [group])).toBe('ß');
  });

  it('matches plain text that ignores case by full case folding, as Scrivener does', () => {
    const street = replacement({ replace: 'STRASSE', with: 'road' });
    expect(replaceText('Straße strasse', [street])).toBe('road road');
    const wildcard = replacement({ replace: 'ß$@!', with: '[$@]' });
    expect(replaceText('SSa! ssb!', [wildcard])).toBe('[a] [b]');
    const strict = replacement({ replace: 'ss', with: 'x', caseSensitive: true });
    expect(replaceText('ß ss', [strict])).toBe('ß x');
  });

  it('runs a pattern with flags, \\G and POSIX classes, as ICU does', () => {
    const lines = replacement({ replace: '(?m)^', with: '> ', regex: true });
    expect(replaceText('a\nb\n', [lines])).toBe('> a\n> b\n');
    const continuing = replacement({ replace: '\\Ga*', with: 'x', regex: true });
    expect(replaceText('aab', [continuing])).toBe('xxb');
    const punctuation = replacement({ replace: '[[:punct:]]+', with: '.', regex: true });
    expect(replaceText('a, b!', [punctuation])).toBe('a. b.');
    const words = replacement({ replace: '(?w)\\b', with: '|', regex: true });
    expect(replaceText("can't ภาษาไทย", [words])).toBe("|can't| |ภาษา|ไทย|");
    const named = replacement({ replace: '\\N{EM DASH}', with: '--', regex: true });
    expect(replaceText('a—b', [named])).toBe('a--b');
  });

  it('with Whole Word, changes the text only where no letter, digit or underscore runs on', () => {
    const cat = replacement({ replace: 'cat', with: 'dog', wholeWord: true });
    expect(replaceText('The cat sat. We concatenate before the cat naps', [cat])).toBe(
      'The dog sat. We concatenate before the dog naps',
    );
    expect(replaceText('Cats and Concatenation\na cat.', [cat])).toBe(
      'Cats and Concatenation\na dog.',
    );
    expect(replaceText('cat\ncat', [cat])).toBe('dog\ndog');
    expect(replaceText('CAT "cat", (cat)! cat-like', [cat])).toBe('DOG "dog", (dog)! dog-like');
    expect(replaceText('cat_ _cat cat2 2cat écat catß', [cat])).toBe(
      'cat_ _cat cat2 2cat écat catß',
    );
    expect(replaceText('+cat+ $cat$ cat😀', [cat])).toBe('+dog+ $dog$ dog😀');
    expect(replaceText('𝐀cat cat𝐀', [cat])).toBe('𝐀cat cat𝐀');
  });

  it.each([false, true])('with Whole Word, keeps a letter with its accents (RegEx %s)', (regex) => {
    const cafe = replacement({ replace: 'cafe', with: 'bar', wholeWord: true, regex });
    expect(replaceText('cafe\u0301 cafe e\u0301cafe', [cafe])).toBe('cafe\u0301 bar e\u0301cafe');
    expect(replaceText('❤\uFE0Fcafe', [cafe])).toBe('❤\uFE0Fbar');
  });

  it('with Whole Word, matches by full case folding', () => {
    const street = replacement({ replace: 'strasse', with: 'road', wholeWord: true });
    expect(replaceText('Straße Hauptstraße', [street])).toBe('road Hauptstraße');
  });

  it.each<[string, Partial<Replacement>, string, string]>([
    ['each number', { replace: '\\d+', with: '#' }, '12 a12 12a (12), _12', '# a12 12a (#), _12'],
    ['either word', { replace: 'cat|dogs', with: '$0!' }, 'cat cats dogs', 'cat! cats dogs!'],
    ['a longer match', { replace: 'c.*?t', with: '-' }, 'cats at', '-'],
    ['a group', { replace: '(\\w)at', with: '$1ow' }, 'cat scat', 'cow scat'],
    ['its flags', { replace: '(?x) c a t # it', with: 'dog' }, 'cat cats', 'dog cats'],
  ])('with Whole Word, a RegEx matches %s only as whole words', (_, row, text, becomes) => {
    expect(replaceText(text, [replacement({ ...row, regex: true, wholeWord: true })])).toBe(
      becomes,
    );
  });

  it('with Whole Word, a RegEx with the flag w reads its own word boundaries too', () => {
    const row = replacement({ replace: '(?w)\\bcat', with: 'dog', regex: true, wholeWord: true });
    expect(replaceText('cat cats', [row])).toBe('dog cats');
  });

  it('with Whole Word, $@ matches only from the start of a word to the end of one', () => {
    const row = replacement({ replace: 'a$@z', with: '[$@]', wholeWord: true });
    expect(replaceText('a to z, ba to z a to zz z', [row])).toBe('[ to ], ba to z [ to z] z');
    const marks = replacement({ replace: '<$@>', with: '$@', wholeWord: true });
    expect(replaceText('<a> x<b>', [marks])).toBe('a x<b>');
  });

  it('stops on a pattern JavaScript cannot match as ICU does, and names the part', () => {
    const group = replacement({ replace: '(?P<a>b)', with: '', regex: true });
    expect(() => replaceText('a', [group])).toThrow(
      'Unsupported: regular expression (?P<a>b): the group (?P<. Change the pattern of the replacement, so that it leaves out that part',
    );
    const name = replacement({ replace: '\\N{NOT A NAME}', with: '', regex: true });
    expect(() => replaceText('a', [name])).toThrow(
      'Unsupported: regular expression \\N{NOT A NAME}: no character has the name NOT A NAME. Change the pattern of the replacement, so that it leaves out that part',
    );
    const property = replacement({ replace: '\\p{lettre}', with: '', regex: true });
    expect(() => replaceText('a', [property])).toThrow(
      'Unsupported: regular expression \\p{lettre}: the property name "lettre", which scriv-tools does not know. Change the pattern of the replacement, so that it leaves out that part',
    );
  });

  it('leaves an error that is not about the pattern as it is', () => {
    const broken = replacement({ replace: 'a', with: '', regex: true });
    // Not a string, so that the read of the pattern itself fails.
    Reflect.set(broken, 'replace', { length: 1 });
    expect(() => replaceText('a', [broken])).toThrow(TypeError);
  });
});

describe('rowLoss', () => {
  it.each<[string, Partial<Replacement>, string | undefined]>([
    ['a regular expression', { replace: 'a+', with: 'b', regex: true }, 'regular-expression'],
    ['any text', { replace: 'x $@', with: 'y' }, 'any-text'],
    ['nothing in its place', { replace: 'draft', with: '' }, 'removes-text'],
    ['a placeholder', { replace: 'page', with: '<$n>', caseSensitive: true }, 'writes-placeholder'],
    ['any capitals', { replace: 'colour', with: 'color' }, 'any-case'],
    ['any capitals of text with none', { replace: '--', with: '—' }, undefined],
    ['plain text in its own capitals', { replace: 'a', with: 'b', caseSensitive: true }, undefined],
  ])('gives what a row of %s loses', (_, row, loss) => {
    expect(rowLoss(replacement(row))).toBe(loss);
  });
});

describe('a replacement with an empty Replace', () => {
  it.each([
    ['plain', {}],
    ['a regular expression', { regex: true }],
    ['as whole words', { wholeWord: true }],
  ])('replaces nothing: %s', (_what, more) => {
    expect(replaceText('one two', [replacement({ with: 'x', ...more })])).toBe('one two');
  });

  it('gets a warning with the place of each such row in its list', async () => {
    const rows = [
      replacement({ replace: 'one', with: 'ONE' }),
      replacement({ with: '<$@>' }),
      replacement({}),
      replacement({ with: 'off', ignore: true }),
      replacement({ with: 'x', regex: true }),
    ];
    const { text, warnings } = await compileOn({
      compile: ({ projectSettings }) => void (projectSettings.replacements = rows),
      format: (format) => void (format.replacements = rows.slice(1, 2)),
    });
    expect(text).toBe((await compileOff({})).text.replace('one', 'ONE'));
    const name = '“Replacement: empty Replace with text in With”';
    expect(warnings.map(({ message }) => message)).toEqual([
      `${name} (Replacements tab, Project Replacements): The replacement changes nothing. It is in row 2 of the list and row 5 of the list.`,
      `${name} (Replacements): The replacement changes nothing. It is in row 1 of the list.`,
    ]);
  });
});

describe('feeds', () => {
  const row = replacement({ replace: 'A', with: 'Big B' });

  it('finds a later row of plain text that matches what the row writes', () => {
    expect(feeds(row, replacement({ replace: 'B', with: 'C', caseSensitive: true }))).toBe(true);
    expect(feeds(row, replacement({ replace: 'big', with: 'C' }))).toBe(true);
    expect(feeds(row, replacement({ replace: 'big', with: 'C', caseSensitive: true }))).toBe(false);
  });

  it('finds a later row whose text holds what the row writes, or runs into it', () => {
    const doctor = replacement({ replace: 'Dr', with: 'Doctor', caseSensitive: true });
    const later = (replace: string) => replacement({ replace, with: 'X', caseSensitive: true });

    expect(feeds(doctor, later('Doctor Who'))).toBe(true);
    expect(feeds(doctor, later('tor W'))).toBe(true);
    expect(feeds(doctor, later('Mr Doc'))).toBe(true);
    expect(feeds(doctor, later('Who'))).toBe(false);
  });

  it('finds a later row with Whole Word only where its text can stand as whole words', () => {
    const dogs = replacement({ replace: 'x', with: 'dogs' });
    const whole = (replace: string) => replacement({ replace, with: 'cat', wholeWord: true });

    expect(feeds(dogs, whole('dog'))).toBe(false);
    expect(feeds(dogs, whole('ogs'))).toBe(false);
    expect(feeds(dogs, whole('dogs'))).toBe(true);
    expect(feeds(dogs, whole('DOGS'))).toBe(true);
    expect(feeds(dogs, whole('hot dogs'))).toBe(true);
    expect(feeds(replacement({ replace: 'x', with: 'a dog' }), whole('dog'))).toBe(true);
    expect(feeds(replacement({ replace: 'x', with: 'dog a' }), whole('a cat'))).toBe(true);
    expect(feeds(replacement({ replace: 'x', with: 'dogma' }), whole('a cat'))).toBe(false);
    expect(feeds(replacement({ replace: 'x', with: 'my dog' }), whole('dog house'))).toBe(true);
    expect(feeds(replacement({ replace: 'x', with: 'mydog' }), whole('dog house'))).toBe(false);
  });

  it('leaves out later rows switched off, and those whose match their text does not give', () => {
    expect(feeds(row, replacement({ replace: 'B', with: 'C', ignore: true }))).toBe(false);
    expect(feeds(row, replacement({ replace: 'B', with: 'C', regex: true }))).toBe(false);
    expect(feeds(row, replacement({ replace: 'B $@', with: 'C' }))).toBe(false);
    expect(feeds(row, replacement({ replace: '', with: 'C' }))).toBe(false);
  });
});

describe('the budget of the replacements of one compile', () => {
  it('stops a $@ replacement that finds no end in a long text', () => {
    expect(() =>
      replaceText('a'.repeat(100_000), [replacement({ replace: 'a$@b', with: '$@' })]),
    ).toThrow(
      'Unsupported: the replacement of "a$@b": it takes too many steps to match. Give the replacement more exact text to find, or turn it off',
    );
  });

  it('stops rows that each write what the next one finds, before the text fills the memory', () => {
    const rows = Array.from({ length: 9 }, () =>
      replacement({ replace: 'x', with: 'x'.repeat(200), caseSensitive: true }),
    );
    expect(() => newReplacer()(BoundText.of('x'), rows, 'project')).toThrow(
      '“Replacement: Replace” (Replacements tab, Project Replacements): the replacement of "x": it makes the text longer than the 4,000,000 characters',
    );
  });

  it('names the regular expression that the text is too long with', () => {
    const rows = [replacement({ regex: true, replace: 'x', with: 'x'.repeat(5_000_000) })];
    expect(() => newReplacer()(BoundText.of('x'), rows, 'format')).toThrow(
      '“Replacement: RegEx” (Replacements): the replacement of "x": it makes',
    );
  });

  it('takes one budget for all texts, and a new one for the next compile', () => {
    // Each search is quick, and its steps are as many as the characters of its text or more.
    const text = BoundText.of('word '.repeat(200_000));
    const rows = [replacement({ replace: 'zebra', with: 'y', caseSensitive: true })];
    const replace = newReplacer();
    expect(() => {
      for (let item = 0; item < 10_000; item += 1) {
        replace(text, rows);
      }
    }).toThrow('the replacements up to this one take too many steps together');
    expect(newReplacer()(text, rows)).toBe(text);
  });

  it('takes a time by the length of the text, where each row changes what the last one wrote', () => {
    const rows = ['ab', 'bc', 'cd'].map(([was, now]) =>
      replacement({ replace: was!, with: now!, caseSensitive: true }),
    );
    expect(newReplacer()(BoundText.of('a '.repeat(100_000)), rows).text).toBe('d '.repeat(100_000));
  });

  it('runs hundreds of rows on a long book', () => {
    const line = 'She said "I will not go", and Mr. Brown closed the door -- quietly this time.\n';
    const part = BoundText.of(line.repeat(2000));
    const rows = [
      replacement({ replace: '"$@"', with: '“$@”' }),
      replacement({ regex: true, replace: '\\b(\\w+)(\\s+\\1)+\\b', with: '$1' }),
      replacement({ regex: true, replace: '(\\w+)\\s+--\\s+(\\w+)', with: '$1—$2' }),
      ...Array.from({ length: 200 }, (_, row) =>
        replacement({ replace: `name-${row}`, with: `Name ${row}`, wholeWord: row % 2 === 0 }),
      ),
    ];
    const replace = newReplacer();
    for (let item = 0; item < 2; item += 1) {
      expect(replace(part, rows).text).toContain(
        '“I will not go”, and Mr. Brown closed the door—quietly',
      );
    }
  });
});

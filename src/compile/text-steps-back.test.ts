import { describe, expect, it } from 'vite-plus/test';
import { fixtureProject } from '../../test/fixture.ts';
import { ITEMS } from '../../test/compile-project.ts';
import { readModel } from '../project/model.ts';
import { BoundText } from '../rtf/bound-text.ts';
import { newReplacer } from './replacements.ts';
import type { Replacement } from './replacements.ts';
import { edited, replacementsBack, textStepsBack } from './text-steps-back.ts';

/** The text after the replacements, as the compile writes it. */
const forward = (text: string, rows: Replacement[]) => newReplacer()(BoundText.of(text), rows).text;

describe('replacementsBack', () => {
  it('gives back the text that plain rows found, the last row first', () => {
    const rows: Replacement[] = [
      { replace: 'GrimSpec', with: 'the editor', caseSensitive: true },
      { replace: 'opens', with: 'shows', caseSensitive: true },
    ];
    const text = 'GrimSpec opens a project.';

    expect(forward(text, rows)).toBe('the editor shows a project.');
    expect(replacementsBack(forward(text, rows), rows)).toBe(text);
  });

  it('does not run back a row whose text a later row changes', () => {
    const rows: Replacement[] = [
      { replace: 'GrimSpec', with: 'the editor', caseSensitive: true },
      { replace: 'the editor', with: 'this app', caseSensitive: true },
    ];

    expect(forward('GrimSpec opens.', rows)).toBe('this app opens.');
    expect(replacementsBack('this app opens.', rows)).toBe('the editor opens.');
  });

  it('gives back what a row found in capitals, where it matched any capitals', () => {
    const rows: Replacement[] = [{ replace: 'colour', with: 'color' }];
    const text = 'COLOUR and colour';

    expect(forward(text, rows)).toBe('COLOR and color');
    expect(replacementsBack(forward(text, rows), rows)).toBe(text);
  });

  it('gives back what a Whole Word row found only where its text stands as a whole word', () => {
    const rows: Replacement[] = [{ replace: 'cat', with: 'dog', wholeWord: true }];
    const text = 'The cat and the CAT. We concatenate.';

    expect(forward(text, rows)).toBe('The dog and the DOG. We concatenate.');
    expect(replacementsBack(forward(text, rows), rows)).toBe(text);
    expect(replacementsBack('hotdog dogs dog_ dog.', rows)).toBe('hotdog dogs dog_ cat.');
  });

  it('leaves the text of rows that cannot run back, and of rows switched off', () => {
    const rows: Replacement[] = [
      { replace: 'a+', with: 'b', regex: true },
      { replace: '[$@]', with: '$@' },
      { replace: 'draft', with: '' },
      { replace: 'one', with: 'two', ignore: true },
    ];

    expect(replacementsBack('b two', rows)).toBe('b two');
  });

  it('writes a row back as it is when its text has no capitals of its own to keep', () => {
    const rows: Replacement[] = [
      { replace: '--', with: '—' },
      { replace: 'note', with: 'NOTE' },
    ];

    expect(replacementsBack('— NOTE', rows)).toBe('-- note');
  });

  it('runs a row back once, though what it found holds its text in capitals', () => {
    const rows: Replacement[] = [{ replace: 'the US', with: 'us' }];

    expect(forward('the US', rows)).toBe('us');
    expect(replacementsBack('us', rows)).toBe('the US');
  });
});

describe('edited', () => {
  it('makes the edits of one place in their order', () => {
    const edits = [
      { start: 1, end: 1, text: 'x' },
      { start: 1, end: 1, text: 'y' },
      { start: 2, end: 3, text: '' },
    ];
    expect(edited('abcd', edits)).toBe('axybd');
  });

  it('counts the end of an edit that takes in a later one from the text with the later one', () => {
    const edits = [
      { start: 0, end: 4, text: 'X' },
      { start: 2, end: 3, text: 'yy' },
    ];
    expect(edited('abcdef', edits)).toBe('Xdef');
  });
});

describe('textStepsBack', async () => {
  const model = await readModel(await fixtureProject({ items: ITEMS }));
  const ran = {
    ...model,
    settings: {
      ...model.settings,
      replacements: [{ replace: 'chapter', with: 'section', caseSensitive: true }],
    },
    format: {
      ...model.format,
      replacements: [{ replace: 'section', with: 'part', caseSensitive: true }],
    },
  };

  it("runs the replacement steps back, the format's before the project's", () => {
    const chain = ['placeholders', 'project-replacements', 'format-replacements'] as const;

    expect(textStepsBack('A part.', chain, ran)).toBe('A chapter.');
  });

  it('leaves the text where only one-way steps ran', () => {
    expect(textStepsBack('A part.', ['late-placeholders', 'punctuation'], ran)).toBe('A part.');
  });
});

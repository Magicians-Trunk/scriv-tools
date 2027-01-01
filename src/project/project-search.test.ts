import * as path from 'node:path';
import { describe, expect, it, vi } from 'vite-plus/test';
import type { BinderItem } from '../binder/binder-item.ts';
import { plainDocument, projectDocuments } from '../document/document.ts';
import { EditError } from '../edit/edit-pieces.ts';
import { flatten } from './project.ts';
import type { Project } from './project.ts';
import { matchesIn, searchedItems, searchedTexts, searchProject } from './project-search.ts';
import type { SearchedText } from './project-search.ts';
import type { SearchWarning } from './search-warnings.ts';
import { foldSearchText, searchQuery } from './search-query.ts';
import type { SearchSettings } from './scrivx.ts';
import { DRAFT_SCOPE, EVERYTHING, plainSearch } from './search-settings.ts';
import { emptyMetadata } from '../binder/binder-item.ts';
import { fixtureProject } from '../../test/fixture.ts';
import { heldProject } from '../../test/held-fixture.ts';

const NOTES = path.join(import.meta.dirname, '..', '..', 'test', 'fixtures', 'notes.scriv');

/** The notes fixture, read from its folder, and its documents. */
async function notes() {
  const project = await heldProject(NOTES);
  return { project, documents: projectDocuments(project.dir, project.files).promises };
}

/** A search's settings: Scrivener's plain ones, with those given. */
const search = (text: string, also: Partial<SearchSettings> = {}): SearchSettings => ({
  ...plainSearch(text),
  ...also,
});

/** A Whole Word search for a phrase. */
const whole = (phrase: string, caseSensitive: boolean) =>
  searchQuery(search(phrase, { operator: 'WholeWord', caseSensitive }));

/** Where a regular expression search's pattern matched in a text. */
const patternRanges = (pattern: string, text: string, caseSensitive = false) =>
  searchQuery(search(pattern, { operator: 'RegEx', caseSensitive })).ranges(text);

/** The titles of what a search of the notes fixture finds, untitled items by `?`. */
async function found(settings: SearchSettings, change?: (project: Project) => void) {
  const { project, documents } = await notes();
  change?.(project);
  return (await searchProject(project, documents, settings)).map(({ item }) => item.title ?? '?');
}

const titled = (project: Project, title: string) =>
  flatten(project.binder).find((item: BinderItem) => item.title === title)!;

/** Chapter C with an accented title. */
const accented = (project: Project) => (titled(project, 'Chapter C').title = 'Chapitre Été');

/** Chapter B with a label. */
function labelled(project: Project) {
  const chapter = titled(project, 'Chapter B');
  (chapter.metadata ??= emptyMetadata()).labelId = '3';
}

/** A copy of Part One in the Research folder, titled Notes A. */
function inResearch(project: Project) {
  const part = titled(project, 'Part One');
  titled(project, 'Research').children.push({ ...part, id: 'R', title: 'Notes A', children: [] });
}

/** No Draft folder at all. */
function noDraft(project: Project) {
  project.binder = project.binder.filter(({ type }) => type !== 'DraftFolder');
}

/** The Draft giving its subdocuments Sub-Heading. */
function subHeadings(project: Project) {
  const draft = titled(project, 'Draft');
  draft.metadata = {
    ...emptyMetadata(),
    ...draft.metadata,
    sectionType: { id: '', childDefault: '76B6B372-9C41-89DD-B719-5D31DBD0DA51' },
  };
}

/** An item in the Trash, and the Research folder as the templates folder. */
function kept(project: Project) {
  const trash = titled(project, 'Trash');
  trash.children.push({ ...titled(project, 'Chapter E'), id: 'T', title: 'Thrown out' });
  project.templateFolderId = titled(project, 'Research').id;
}

describe('what a project search looks in', () => {
  it("reads an item's title, text, notes and synopsis, and its metadata by name", async () => {
    const { project, documents } = await notes();
    const chapter = titled(project, 'Chapter A');
    (chapter.metadata ??= emptyMetadata()).labelId = '0';
    const filed = { id: 'F', title: 'Byron', color: [0, 1, 0], children: [] };
    project.keywords = [{ id: 'K', title: 'Ada', color: [1, 0, 0], children: [filed] }];
    chapter.keywords = ['K', 'gone', 'F'];
    const texts = await searchedTexts(project, documents, chapter);
    expect(texts.filter(({ field }) => field !== 'SectionType')).toEqual([
      { field: 'Title', text: 'Chapter A' },
      { field: 'Text', text: 'Body A' },
      { field: 'Notes', text: 'Note A one\nNote A two' },
      { field: 'Synopsis', text: 'Syn A' },
      { field: 'Keywords', text: 'Ada\nByron' },
      { field: 'Label', text: 'Red' },
    ]);
    expect(texts.find(({ field }) => field === 'SectionType')?.text).toEqual(expect.any(String));
  });

  it('reads no text of a PDF or other media file, which keeps a file of its own', async () => {
    const { project } = await notes();
    const media = { ...titled(project, 'Chapter A'), type: 'PDF' as const };
    const documents = {
      text: async () => plainDocument('held'),
      synopsis: async () => '',
    };
    const texts = await searchedTexts(project, documents, media);
    const fields = texts.map(({ field }) => field);
    expect(fields).not.toContain('Text');
    expect(fields).toContain('Notes');
  });
});

describe('the documents that a saved search goes by', () => {
  it('are all of them where the project names a choice that scriv-tools does not know', async () => {
    const { project } = await notes();
    expect(searchedItems(project, search('a', { compileSetting: 'Later' }))).toEqual(
      searchedItems(project, search('a')),
    );
  });
});

describe('a project search', () => {
  it('lists every item that holds any of the words, in binder order', async () => {
    expect(await found(search('Note Syn', { type: 'Text' }))).toEqual(['Chapter E']);
    expect(await found(search('Note "Syn B2"'))).toEqual([
      'Part One',
      'Chapter A',
      'Chapter B',
      'Chapter C',
      'Chapter E',
      '?',
    ]);
  });

  it('with All Words, lists only items holding every word, wherever each one is', async () => {
    expect(await found(search('body syn', { operator: 'All' }))).toEqual([
      'Chapter A',
      'Chapter B',
      'Chapter D',
      'Chapter E',
      '?',
    ]);
    expect(await found(search('body "syn B1" two', { operator: 'All' }))).toEqual([]);
    expect(await found(search('"" -"" "body E"', { operator: 'All' }))).toEqual(['Chapter E']);
  });

  it('leaves out an item holding a word after a hyphen, or that phrase', async () => {
    expect(await found(search('Body -"Body E" -untitled'))).toEqual([
      'Chapter A',
      'Chapter B',
      'Chapter C',
      'Chapter D',
    ]);
    expect(await found(search('-body', { type: 'Text' }))).toEqual([
      'Draft',
      'Part One',
      'Research',
      'Trash',
    ]);
  });

  it('with Exact Phrase, finds what is typed as it is, within longer words too', async () => {
    expect(await found(search('note a', { operator: 'Exact' }))).toEqual(['Chapter A']);
    expect(await found(search('ody', { operator: 'Exact', type: 'Text' }))).toHaveLength(6);
    expect(await found(search('', { operator: 'Exact' }))).toEqual([]);
  });

  it('with Whole Word, finds the phrase only as whole words', async () => {
    expect(await found(search('Syn B', { operator: 'WholeWord' }))).toEqual([]);
    expect(await found(search('Syn B1', { operator: 'WholeWord' }))).toEqual(['Chapter B']);
  });

  it('with RegEx, matches a pattern, and says why one does not read', async () => {
    expect(await found(search('^Syn [A-D]$', { operator: 'RegEx', type: 'Synopsis' }))).toEqual([
      'Chapter A',
      'Chapter D',
    ]);
    await expect(found(search('Syn (', { operator: 'RegEx' }))).rejects.toThrow(EditError);
    await expect(found(search('Syn (', { operator: 'RegEx' }))).rejects.toThrow(
      /^The regular expression does not read: .+\.$/,
    );
  });

  it('matches letter case only when asked', async () => {
    expect(await found(search('body e', { type: 'Text', operator: 'Exact' }))).toEqual([
      'Chapter E',
    ]);
    expect(
      await found(search('body e', { type: 'Text', operator: 'Exact', caseSensitive: true })),
    ).toEqual([]);
    expect(
      await found(search('B', { operator: 'RegEx', type: 'Text', caseSensitive: true })),
    ).toEqual(['Chapter A', 'Chapter B', 'Chapter C', 'Chapter D', 'Chapter E']);
  });

  it('ignores accents only when asked', async () => {
    expect(await found(search('ete', { type: 'Title' }), accented)).toEqual([]);
    expect(await found(search('ete', { type: 'Title', ignoreDiacritics: true }), accented)).toEqual(
      ['Chapitre Été'],
    );
    const regex = { type: 'Title', operator: 'RegEx', ignoreDiacritics: true } as const;
    expect(await found(search('été', regex), accented)).toEqual([]);
    expect(await found(search('Ete', regex), accented)).toEqual(['Chapitre Été']);
  });

  it('finds everything with something where it looks, for a lone asterisk', async () => {
    expect(await found(search(' * ', { type: 'Label' }), labelled)).toEqual(['Chapter B']);
    expect(await found(search('*', { type: 'Synopsis' }))).toEqual([
      'Part One',
      'Chapter A',
      'Chapter B',
      'Chapter D',
      '?',
    ]);
  });

  it('lists what does not match, for Invert Results', async () => {
    expect(await found(search('*', { type: 'Synopsis', invert: true }))).toEqual([
      'Draft',
      'Chapter C',
      'Chapter E',
      'Research',
      'Trash',
    ]);
  });

  it('looks only in the Draft folder, for Search Draft Only', async () => {
    expect(await found(search('notes', { type: 'Title' }), inResearch)).toEqual(['Notes A']);
    expect(await found(search('notes', { type: 'Title', scope: DRAFT_SCOPE }), inResearch)).toEqual(
      [],
    );
    expect(await found(search('Part', { type: 'Title', scope: DRAFT_SCOPE }))).toEqual([
      'Part One',
    ]);
    expect(await found(search('*', { scope: DRAFT_SCOPE }), noDraft)).toEqual([]);
  });

  it('finds an item by the section type a group above gives it, in the Draft or the whole project', async () => {
    const settings = search('Sub-Heading', { type: 'SectionType' });
    expect(await found(settings)).toEqual([]);
    const given = await found(settings, subHeadings);
    expect(given).toEqual(await found({ ...settings, scope: DRAFT_SCOPE }, subHeadings));
    expect(given).toEqual(['Part One', 'Chapter A', 'Chapter E', '?']);
  });

  it('leaves out the Trash and the templates folder when asked', async () => {
    const both = { type: 'Title', operator: 'RegEx' } as const;
    expect(await found(search('^T', both), kept)).toEqual(['Trash', 'Thrown out']);
    expect(await found(search('^T', { ...both, excludeTrash: true }), kept)).toEqual([]);
    expect(await found(search('Research', { type: 'Title' }), kept)).toEqual(['Research']);
    expect(
      await found(search('Research', { type: 'Title', excludeTemplates: true }), kept),
    ).toEqual([]);
  });
});

describe('a search that no sample of Scrivener shows', () => {
  it.each<[string, SearchSettings]>([
    ['words and a date in one Any Word search', search('chapter mdate:0d')],
    ['Find Duplicates with Title', search('chapter', { type: 'Title', findDuplicates: true })],
  ])('stops, and names %s', async (what, settings) => {
    await expect(found(settings)).rejects.toThrow(new RegExp(`${what}.*No sample shows`));
  });

  it('takes words and a date in All Words, and a date alone in Any Word', async () => {
    const dated = await found(search('chapter mdate:<2100', { operator: 'All' }));
    expect(dated).toEqual(await found(search('chapter')));
    expect(await found(search('mdate:<2100'))).not.toEqual([]);
  });

  it('lists the documents with the same text as Duplicates, and none with no text', async () => {
    const project = await fixtureProject({
      items: [
        { id: 'ONE', title: 'One', text: 'same' },
        { id: 'TWO', title: 'Two', text: 'same' },
        { id: 'OTHER', title: 'Other', text: 'other' },
        { id: 'BARE', title: 'Bare' },
        { id: 'EMPTY', title: 'Empty' },
      ],
    });
    const { promises } = projectDocuments(project.dir, project.files);
    // Only Invert Results finds a document with no text.
    const settings = search('gone', {
      type: 'Text',
      scope: DRAFT_SCOPE,
      invert: true,
      findDuplicates: true,
    });
    const finds = await searchProject(project, promises, settings);
    expect(finds.map(({ item }) => item.id)).toEqual(['ONE', 'TWO']);
  });
});

describe('the warnings of a project search', () => {
  it('names once each Checkbox field that holds another value than Yes or No, where it looks', async () => {
    const { project, documents } = await notes();
    project.customFields.push(
      { id: 'ready', type: 'Checkbox', title: 'Ready' },
      { id: 'done', type: 'Checkbox', title: 'Done' },
    );
    for (const [title, ready] of [
      ['Chapter A', 'yes'],
      ['Chapter B', '1'],
      ['Chapter C', 'Yes'],
    ]) {
      titled(project, title!).metadata = {
        ...emptyMetadata(),
        custom: { ready: ready!, done: 'No' },
      };
    }
    const warnings: SearchWarning[] = [];
    const onWarning = (warning: SearchWarning) => void warnings.push(warning);
    // All takes only the text and list fields, so it looks in no Checkbox field.
    await searchProject(project, documents, search('Note'), { onWarning });
    expect(warnings).toEqual([]);
    const lookIn = { ...EVERYTHING, customIds: ['ready', 'done'] };
    await searchProject(project, documents, search('Note'), { lookIn, onWarning });
    expect(warnings).toEqual([{ field: 'ready', value: 'yes' }]);
  });
});

describe('how many matches a text holds', () => {
  it('counts two that touch apart, and two words that overlap as one', () => {
    expect(searchQuery(search('kelp', { operator: 'Exact' })).count('kelpkelp kelp')).toBe(3);
    expect(searchQuery(search('note "te a"')).count('a note a note')).toBe(2);
    expect(searchQuery(search('a+', { operator: 'RegEx' })).count('aa b a')).toBe(2);
  });

  it('is one for a date or a checkbox that the search found by what it means', () => {
    const ticked: SearchedText = {
      field: 'CustomMetaData',
      id: 'done',
      text: 'Yes',
      checked: true,
    };
    expect(matchesIn(searchQuery(search('yes')), ticked)('Yes')).toBe(1);
    expect(matchesIn(searchQuery(search('e')), { field: 'Text', text: 'eel' })('eel')).toBe(2);
  });
});

describe('where a search matched', () => {
  it('gives each stretch of the words, in order, those that overlap made one', () => {
    const query = searchQuery(search('note "a one" no'));
    expect(query.ranges('Note A one, not that note')).toEqual([
      [0, 4],
      [5, 10],
      [12, 14],
      [21, 25],
    ]);
  });

  it('reads a pattern in ICU syntax, as Scrivener does', () => {
    expect(patternRanges(String.raw`\w+`, 'café 1+1')).toEqual([
      [0, 4],
      [5, 6],
      [7, 8],
    ]);
    expect(patternRanges(String.raw`\Q1+1\E`, 'café 1+1')).toEqual([[5, 8]]);
    expect(patternRanges('(?>a+)a', 'aaa')).toEqual([]);
    expect(patternRanges('a*+b', 'aab')).toEqual([[0, 3]]);
    expect(patternRanges('x(?i)y', 'xY XY', true)).toEqual([[0, 2]]);
    expect(patternRanges('(?m)^a', 'a\na')).toEqual([
      [0, 1],
      [2, 3],
    ]);
  });

  it('finds words by their boundaries with the flag w, as ICU does', () => {
    expect(patternRanges(String.raw`(?w)\b\w+\b`, "can't stop")).toEqual([[6, 10]]);
  });

  it('finds a character by its name, as ICU does', () => {
    expect(patternRanges(String.raw`\N{em dash}`, 'a—b')).toEqual([[1, 2]]);
  });

  it('finds no more matches of \\G after an empty one, as ICU does', () => {
    expect(patternRanges(String.raw`\G(?:a|b(?=c)|(?=b))`, 'abbc')).toEqual([[0, 1]]);
  });

  it('names a part of a pattern that it cannot match as ICU does', () => {
    expect(() => searchQuery(search('(?P<a>b)', { operator: 'RegEx' }))).toThrow(
      'The regular expression does not read: the group (?P<.',
    );
    expect(() => patternRanges('(?w)\\b', `x ${'นา'.repeat(800)} y`)).toThrow(
      /^The regular expression does not read: word boundaries with the flag w .+\.$/,
    );
    expect(() => searchQuery(search(String.raw`\N{NOT A NAME}`, { operator: 'RegEx' }))).toThrow(
      'The regular expression does not read: no character has the name NOT A NAME.',
    );
    expect(() => searchQuery(search('a{2,1}', { operator: 'RegEx' }))).toThrow(
      /^The regular expression does not read: .+\.$/,
    );
  });

  it('gives no stretch for an empty match of a pattern', () => {
    expect(searchQuery(search('x*', { operator: 'RegEx' })).ranges('axxb')).toEqual([[1, 3]]);
  });

  it('gives only whole words, for Whole Word', () => {
    const query = searchQuery(search('jo', { operator: 'WholeWord' }));
    expect(query.ranges('Jo met Jocelyne and jo_ and Jo')).toEqual([
      [0, 2],
      [28, 30],
    ]);
  });
});

describe('a search that ignores case', () => {
  it('matches by full case folding, as Scrivener does, at the place in the text', () => {
    expect(searchQuery(search('STRASSE')).ranges('Die Straße')).toEqual([[4, 10]]);
    expect(searchQuery(search('ß', { operator: 'WholeWord' })).ranges('ss sss')).toEqual([[0, 2]]);
    expect(searchQuery(search('ss', { caseSensitive: true })).ranges('ß ss')).toEqual([[2, 4]]);
  });

  it('finds no whole word inside an astral letter after a word character', () => {
    expect(whole('\u{10428}', false).ranges('a\u{10400} ')).toEqual([]);
    expect(whole('😀', true).ranges('a😀 ')).toEqual([]);
    expect(whole('\u{10428}', false).ranges('\u{10400} ')).toEqual([[0, 2]]);
  });

  it('finds no whole word beside an astral letter, as a compile replacement does', () => {
    expect(whole('cat', true).ranges('𝐀cat')).toEqual([]);
    expect(whole('cat', true).ranges('cat𝐀')).toEqual([]);
    expect(whole('cat', true).ranges('😀cat')).toEqual([[2, 5]]);
  });

  it('reads the characters of a plain search as themselves, not as a pattern', () => {
    expect(searchQuery(search('a.b')).ranges('axb a.b')).toEqual([[4, 7]]);
    expect(searchQuery(search('$5')).ranges('5 $5')).toEqual([[2, 4]]);
  });
});

describe('a text folded for searching', () => {
  it('keeps every character where it was, so a match is at its place in the text', () => {
    expect(foldSearchText('Été', { caseSensitive: false, ignoreDiacritics: true })).toBe('ete');
    expect(foldSearchText('İz', { caseSensitive: false, ignoreDiacritics: false })).toBe('İz');
    expect(foldSearchText('Été', { caseSensitive: true, ignoreDiacritics: false })).toBe('Été');
  });
});

describe('the progress of a search', () => {
  it('is told after each item that the settings look through, and finds the same', async () => {
    const { project, documents } = await notes();
    const settings = search('chapter', { excludeTrash: true });
    const told: [looked: number, items: number][] = [];
    const finds = await searchProject(project, documents, settings, {
      onLooked: (...progress) => told.push(progress),
    });
    const items = searchedItems(project, settings).length;
    expect(told).toEqual(Array.from({ length: items }, (_, at) => [at + 1, items]));
    expect(finds).toEqual(await searchProject(project, documents, settings));
  });

  it('goes on where what hears of it throws', async () => {
    const { project, documents } = await notes();
    const onLooked = vi.fn<() => void>(() => {
      throw new Error('the window is gone');
    });
    const finds = await searchProject(project, documents, search('chapter'), { onLooked });
    expect(onLooked).toHaveBeenCalled();
    expect(finds).toEqual(await searchProject(project, documents, search('chapter')));
  });
});

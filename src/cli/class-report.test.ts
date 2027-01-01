import { describe, expect, it } from 'vite-plus/test';
import { fixtureProject } from '../../test/fixture.ts';
import type { ClassifiedFile } from '../markdown/classify-folder.ts';
import type { SectionTypeChoice } from '../markdown/rule-matches.ts';
import type { ClassifyRules } from '../markdown/classify-rules.ts';
import {
  changeLines,
  classLines,
  classReport,
  commentsMovedLines,
  linksOutLines,
  linksPlainLines,
  standingLines,
  titleLines,
  untoldLines,
} from './class-report.ts';

const RULES: ClassifyRules = {
  note: { match: 'prefix', text: '> ', style: 'Block Quote' },
  shaped: { match: 'shape', shape: ['h1', 'text'], sectionType: 'T-HEADING' },
  placed: { match: 'path', pattern: 'reference/*.md', sectionType: 'T-SECTION' },
  tagged: { match: 'front-matter', field: 'tags', sectionType: 'T-GONE' },
  kind: { match: 'front-matter', field: 'kind', value: 'api', sectionType: 'T-HEADING' },
};

/** A classified file with a section for each choice. */
const fileOf = (
  file: string,
  choices: SectionTypeChoice[],
  problems: string[] = [],
): ClassifiedFile => ({
  file,
  sections: choices.map((sectionType, at) => ({
    place: { start: at, end: at + 1 },
    sectionType,
  })),
  rules: [],
  constructs: [],
  problems,
  stops: [],
});

const ALIKE: SectionTypeChoice = {
  by: 'layouts-alike',
  sectionType: 'T-SECTION',
  isByPlace: true,
  sectionTypes: ['T-HEADING', 'T-SECTION'],
};

const reportOf = async (files: ClassifiedFile[], ignored?: string[]) =>
  classReport(
    await fixtureProject({ items: [] }),
    RULES,
    { files, ...(ignored && { ignored }) },
    [],
    { heldSections: {} },
  );

describe('the classes that a dry run prints', () => {
  it('says what gave each file its section type, with each rule by its ID and what it matches', async () => {
    const files = [
      fileOf('a.md', [{ by: 'rules', sectionType: 'T-HEADING', rules: ['shaped', 'kind'] }]),
      fileOf('b.md', [{ by: 'rules', sectionType: 'T-GONE', rules: ['tagged'] }]),
      fileOf('c.md', [{ by: 'rules-disagree', rules: ['shaped', 'placed'] }]),
      fileOf('d.md', [{ by: 'no-fit' }], ['Its front matter does not read.']),
    ];
    expect(classLines(await reportOf(files))).toEqual([
      'a.md: Heading, by the rules shaped (shape h1, text), kind (front matter kind: api)',
      'b.md: T-GONE, by the rule tagged (front matter tags)',
      'c.md: no section type, because its rules give different ones: shaped (shape h1, text), placed (path reference/*.md)',
      'd.md: no section type, because no rule matches and no layout fits',
      'd.md: Its front matter does not read.',
    ]);
  });

  it('gives a line to each section where they differ, and lists each type that fits once', async () => {
    const format: SectionTypeChoice = { by: 'format', sectionType: 'T-SECTION' };
    const report = await reportOf(
      [fileOf('two.md', [format, ALIKE, ALIKE]), fileOf('same.md', [format, format])],
      ['README.md'],
    );
    expect(classLines(report)).toEqual([
      'two.md, section 1: Section, by its layout',
      'two.md, section 2: Section, the first of the section types that fit alike: Heading, Section',
      'two.md, section 3: Section, the first of the section types that fit alike: Heading, Section',
      'same.md: Section, by its layout',
      'Files that more than one section type fits:',
      '  two.md: Heading, Section',
      "Files that the Source step's ignore setting leaves out:",
      '  README.md',
    ]);
  });
});

describe('the changes that an ingest prints', () => {
  it('counts the new and the changed items, and gives each title before and after', () => {
    const titles = [{ item: 'A', was: 'Mine', now: 'Two' }];
    expect(changeLines({ newItems: 2, changedItems: 1 })).toEqual([
      'The ingest makes 2 new items, and changes 1.',
    ]);
    expect(titleLines({ titles })).toEqual(['The title of [A] changes from "Mine" to "Two".']);
  });

  it('names each changed item with no record of its text, also one with no title', async () => {
    const project = await fixtureProject({ items: [{ id: 'A', title: 'One' }, { id: 'B' }] });
    const updated = [{ file: 'a.md', items: ['A', 'B'], isWhole: true }];
    expect(untoldLines(project, { updated })).toEqual([
      'No record says whether the project changed these items too. A snapshot keeps each text from before:',
      '  a.md: "One" [A]',
      '  a.md: "" [B]',
    ]);
  });

  it('gives what stands a part of its own, where anything does', () => {
    expect(standingLines({ standing: [] })).toEqual([]);
    expect(standingLines({ standing: ['a.md: gone.'] })).toEqual([
      'These are no failure:',
      '  a.md: gone.',
    ]);
  });

  it('names each link that stays an address, under a line of its own', () => {
    expect(linksPlainLines({ linksPlain: [] })).toEqual([]);
    expect(linksPlainLines({ linksPlain: ['a.md: the link "a".'] })).toEqual([
      'These links to files are not links to items, and are no failure:',
      '  a.md: the link "a".',
    ]);
  });

  it('gives the links that went out with their words a part of their own, where any did', () => {
    expect(linksOutLines({ linksOut: [] })).toEqual([]);
    expect(linksOutLines({ linksOut: ['a.md: the link "a".'] })).toEqual([
      'These links and comments go out of the project, and are no failure:',
      '  a.md: the link "a".',
    ]);
  });

  it('gives the comments that went with their words a part of their own, where any did', () => {
    expect(commentsMovedLines({ commentsMoved: [] })).toEqual([]);
    expect(commentsMovedLines({ commentsMoved: ['a.md: the comment "a".'] })).toEqual([
      'These comments go with their words, and are no failure:',
      '  a.md: the comment "a".',
    ]);
  });
});

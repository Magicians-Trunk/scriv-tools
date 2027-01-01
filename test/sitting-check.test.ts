import { describe, expect, it } from 'vite-plus/test';
import { checkSitting, ofParts, sittingReport } from './sitting-check.ts';
import type { SittingFolder } from './sitting-check.ts';
import type { SittingPart } from './sitting-outputs.ts';

const PARTS: readonly SittingPart[] = [
  {
    part: 'A',
    project: 'sitting-1',
    outputs: [
      { file: 'main/setup.scriv' },
      { file: 'main/1-first' },
      { file: 'main/2-second', mayMiss: 'needs LaTeX on the machine' },
    ],
  },
  {
    part: 'H',
    project: 'imported-items',
    outputs: [{ file: 'imported/imported-items.scriv' }],
  },
];

const BUILT = new Map([['sitting-1', 'as built']]);

/** A folder of a sitting with these files, each project file with its text. */
const folder = (files: Readonly<Record<string, string>>): SittingFolder => ({
  files: Object.keys(files),
  read: (file) => files[file]!,
  sizeOf: (file) => files[file]!.length,
});

const WHOLE = {
  'sitting-1.scriv/sitting-1.scrivx': 'as saved',
  'outputs/main/setup.scriv/sitting-1.scrivx': 'as saved',
  'outputs/main/1-first.md': 'text',
  'outputs/main/2-second/2-second.md': 'text beside its images',
  'outputs/imported/imported-items.scriv/imported-items.scrivx': 'as saved',
};

const without = (left: string) =>
  folder(Object.fromEntries(Object.entries(WHOLE).filter(([file]) => file !== left)));

describe('checkSitting', () => {
  it('finds each output that is there, a file alone or in a folder of its own', () => {
    const { parts, unsaved, unlisted } = checkSitting(folder(WHOLE), PARTS, BUILT);
    expect(parts.map(({ part, missing, there }) => [part, missing, there.length])).toEqual([
      ['A', [], 3],
      ['H', [], 1],
    ]);
    expect([unsaved, unlisted]).toEqual([[], []]);
  });

  it.each(['outputs/main/1-first.md', 'outputs/main/setup.scriv/sitting-1.scrivx'])(
    'names the output that is missing: %s',
    (file) => {
      const [first] = checkSitting(without(file), PARTS, BUILT).parts;
      expect(first!.missing).toHaveLength(1);
      expect(file).toContain(first!.missing[0]!.file);
    },
  );

  it('does not take a copy of the project for the compile of the same name', () => {
    const files = { 'outputs/main/1-first.scriv/sitting-1.scrivx': 'as saved' };
    const found = checkSitting(folder(files), PARTS, BUILT);
    expect(found.parts[0]!.missing.map(({ file }) => file)).toContain('main/1-first');
    expect(found.unlisted).toEqual(['main/1-first.scriv']);
  });

  it('names a project that was not saved: the one that the sitting opens, and a copy of it', () => {
    const files = {
      ...WHOLE,
      'sitting-1.scriv/sitting-1.scrivx': 'as built',
      'outputs/main/setup.scriv/sitting-1.scrivx': 'as built',
    };
    expect(checkSitting(folder(files), PARTS, BUILT).unsaved).toEqual([
      'sitting-1.scriv',
      'outputs/main/setup.scriv',
    ]);
  });

  it('names an output that is not on the list, once for a folder', () => {
    const files = {
      ...WHOLE,
      'outputs/main/3-typo/3-typo.md': 'text',
      'outputs/main/3-typo/striped.png': 'image',
      'outputs/.DS_Store': '',
    };
    expect(checkSitting(folder(files), PARTS, BUILT).unlisted).toEqual(['main/3-typo']);
  });
});

describe('checkSitting, on an output with an extension of its own', () => {
  const file = 'types/03-page-break-pdf';
  const parts: readonly SittingPart[] = [
    { part: 'F', project: 'sitting-2', outputs: [{ file, extension: 'pdf' }] },
  ];
  const check = (files: Readonly<Record<string, string>>) =>
    checkSitting(folder(files), parts, BUILT);

  it.each(['.pdf', '/03-page-break-pdf.pdf'])('finds the file: %s', (end) => {
    const found = check({ [`outputs/${file}${end}`]: 'text' });
    expect(found.parts[0]!.there).toHaveLength(1);
  });

  it('does not take the Markdown beside it, or in its folder, for the output', () => {
    const found = check({
      [`outputs/${file}.md`]: 'text',
      [`outputs/${file}/03-page-break-pdf.md`]: 'text',
    });
    expect(sittingReport(found)).toEqual([
      'Part F (sitting-2): 0 of 1 outputs.',
      '  Missing: types/03-page-break-pdf.pdf',
    ]);
  });

  it('names the output as empty where only the Markdown beside it holds something', () => {
    const found = check({ [`outputs/${file}.pdf`]: '', [`outputs/${file}.md`]: 'text' });
    expect(found.parts[0]!.empty).toHaveLength(1);
  });
});

describe('checkSitting, on an output with nothing in it', () => {
  it.each([
    ['outputs/main/1-first.md', 'main/1-first'],
    ['outputs/main/setup.scriv/sitting-1.scrivx', 'main/setup.scriv'],
  ])('names the output as empty, and not as there: %s', (file, output) => {
    const [first] = checkSitting(folder({ ...WHOLE, [file]: '' }), PARTS, BUILT).parts;
    expect(first!.empty.map((each) => each.file)).toEqual([output]);
    expect(first!.there.map((each) => each.file)).not.toContain(output);
    expect(first!.missing).toEqual([]);
  });

  it('takes a compile’s own folder as there where one file in it holds something', () => {
    const files = { ...WHOLE, 'outputs/main/2-second/notes.txt': '' };
    expect(checkSitting(folder(files), PARTS, BUILT).parts[0]!.empty).toEqual([]);
  });

  it('takes a copy of a project with no project file as empty', () => {
    const left = Object.entries(WHOLE).filter(([file]) => !file.startsWith('outputs/main/setup'));
    const files = {
      ...Object.fromEntries(left),
      'outputs/main/setup.scriv/Settings/compile.xml': 'text',
    };
    const [first] = checkSitting(folder(files), PARTS, BUILT).parts;
    expect(first!.empty.map((each) => each.file)).toEqual(['main/setup.scriv']);
  });
});

describe('checkSitting, on an output that Scrivener refuses to make', () => {
  const file = 'groups/05-empty-group';
  const parts: readonly SittingPart[] = [
    {
      part: 'D',
      project: 'sitting-2',
      outputs: [{ file, nothingToCompile: true }],
    },
  ];
  const report = (files: Readonly<Record<string, string>>) =>
    sittingReport(checkSitting(folder(files), parts, BUILT));

  it('takes no file as the result', () => {
    expect(report({})).toEqual(['Part D (sitting-2): 1 of 1 outputs.', `  Whole: ${file}`]);
  });

  it('names a file there, since Scrivener made something to look at', () => {
    expect(report({ [`outputs/${file}.md`]: 'text' })).toEqual([
      'Part D (sitting-2): 1 of 1 outputs.',
      `  Whole: ${file}`,
      `Not on the list: ${file}.md`,
    ]);
  });
});

describe('checkSitting, on an output that holds known texts', () => {
  const parts: readonly SittingPart[] = [
    {
      part: 'J',
      project: 'sitting-4',
      outputs: [
        { file: 'samples/1-samples', holds: ['first', 'last'] },
        { file: 'edits/after.scriv', holds: ['Added row'] },
      ],
    },
  ];
  const report = (compiled: string, rtf: string) =>
    sittingReport(
      checkSitting(
        folder({
          'outputs/samples/1-samples.md': compiled,
          'outputs/edits/after.scriv/sitting-4.scrivx': 'as saved',
          'outputs/edits/after.scriv/Files/Data/A/content.rtf': rtf,
        }),
        parts,
        BUILT,
      ),
    );

  it('says that each is whole where it holds them, in any file of a copy of a project', () => {
    expect(report('first and last', 'Added row')).toEqual([
      'Part J (sitting-4): 2 of 2 outputs.',
      '  Whole: samples/1-samples',
      '  Whole: edits/after.scriv',
    ]);
  });

  it('names the texts that one lacks, such as those of a step that was left out', () => {
    expect(report('first', 'a row')).toEqual([
      'Part J (sitting-4): 0 of 2 outputs.',
      '  Not whole: samples/1-samples (it lacks "last")',
      '  Not whole: edits/after.scriv (it lacks "Added row")',
    ]);
  });
});

describe('ofParts', () => {
  const files = {
    'sitting-1.scriv/sitting-1.scrivx': 'as built',
    'outputs/main/setup.scriv/sitting-1.scrivx': 'as built',
    'outputs/main/typo.md': 'text',
  };
  const check = checkSitting(folder(files), PARTS, BUILT);

  it('gives the whole check where no letter names a part', () => {
    expect(ofParts(check, [])).toBe(check);
  });

  it('gives the part of a letter, with the projects that it opens, every copy and every stray file', () => {
    const a = ofParts(check, ['a']);
    expect(a.parts.map(({ part }) => part)).toEqual(['A']);
    expect(a.unsaved).toEqual(['sitting-1.scriv', 'outputs/main/setup.scriv']);
    const h = ofParts(check, ['h']);
    expect(h.parts.map(({ part }) => part)).toEqual(['H']);
    expect(h.unsaved).toEqual(['outputs/main/setup.scriv']);
    expect(h.unlisted).toEqual(['main/typo.md']);
  });

  it('stops on a letter that names no part', () => {
    expect(() => ofParts(check, ['A', 'Z'])).toThrow('No part Z. The parts are A, H.');
  });
});

describe('sittingReport', () => {
  it('says that all is there', () => {
    expect(sittingReport(checkSitting(folder(WHOLE), PARTS, BUILT))).toEqual([
      'Part A (sitting-1): 3 of 3 outputs.',
      '  Whole: main/setup.scriv',
      '  Whole: main/1-first',
      '  Whole: main/2-second',
      'Part H (imported-items): 1 of 1 outputs.',
      '  Whole: imported/imported-items.scriv',
    ]);
  });

  it('names each thing to look at, and why an output can be missing', () => {
    const files = {
      'sitting-1.scriv/sitting-1.scrivx': 'as built',
      'outputs/main/setup.scriv/sitting-1.scrivx': 'as saved',
      'outputs/main/1-first.md': '',
      'outputs/main/typo.md': '',
    };
    expect(sittingReport(checkSitting(folder(files), PARTS, BUILT))).toEqual([
      'Part A (sitting-1): 1 of 3 outputs.',
      '  Whole: main/setup.scriv',
      '  Empty: main/1-first',
      '  Missing: main/2-second (needs LaTeX on the machine)',
      'Part H (imported-items): 0 of 1 outputs.',
      '  Missing: imported/imported-items.scriv',
      'Not saved in Scrivener: sitting-1.scriv',
      'Not on the list: main/typo.md',
    ]);
  });
});

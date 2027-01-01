import { describe, expect, it } from 'vite-plus/test';
import { blank, compiled, fromFolder, ingested } from '../../test/ingested-folder.ts';
import type { Blank } from '../../test/ingested-folder.ts';
import { FILES, PLACES, separated } from '../../test/separators-table.ts';
import { ingestTrip } from '../../test/layout-ingest.ts';
import { separatedBy } from '../../test/separator-text.ts';
import { openInMemory } from '../project/project.ts';
import type { Project } from '../project/project.ts';

/** A project from a folder, whose format changes once it is made. */
async function changedLater(
  texts: Record<string, string>,
  change: (project: Project) => Promise<void>,
): Promise<Blank> {
  const held = await fromFolder(texts);
  await change(await openInMemory(held.dir, held.files));
  return held;
}

const KINDS = [
  ['blank', blank],
  ['from a folder', fromFolder],
  ['from a folder and changed since', changedLater],
] as const;

const NAMES = [
  'a single return',
  'an empty line',
  'a page break',
  '*** on a line',
  '*** with a return before it',
  '*** with a return after it',
  '*** with a return on each side',
] as const;

/** What the review says of one file, in a project whose format writes `***` between two texts. */
async function saidOf(text: string) {
  const held = await blank({ 'a.md': text }, (project) =>
    separated(project, '*** with a return on each side', 'between texts'),
  );
  const { classification } = await ingested(held);
  return { otherwise: classification.files[0]!.otherwise, again: (await compiled(held))['a.md'] };
}

describe('the table of separators', () => {
  it.each(
    NAMES.flatMap((name) =>
      PLACES.flatMap((place) =>
        KINDS.flatMap(([kind, make]) =>
          FILES.map(([gaps, files]) => [name, place, kind, gaps, make, files] as const),
        ),
      ),
    ),
  )(
    'comes back or is named with %s %s, in a project that is %s, for the files with %s',
    async (name, place, _kind, _gaps, make, files) => {
      const held = await make(files, (project) => separated(project, name, place));
      const { classification, result } = await ingested(held);
      const out = await compiled(held);
      const wrong = classification.files.flatMap(({ file, otherwise = [] }) => {
        const said = [
          ...otherwise,
          ...result.leftOut.filter((each) => each.startsWith(`${file}: `)),
        ];
        const text = files[file]!;
        return (out[file] === text) === (said.length === 0) ? [] : [[text, out[file], said]];
      });
      expect(wrong).toEqual([]);
    },
  );

  it('names a separator that comes before a heading', async () => {
    expect(await saidOf('# A\n\nx\n\n# B\n\ny\n')).toEqual({
      again: '# A\n\nx\n\n\n***\n\n# B\n\ny\n',
      otherwise: [
        'The compile writes another separator before 1 section, the first on line 5.',
        'The compile writes an empty line more before 1 section, the first on line 5.',
      ],
    });
  });

  it('takes a separator between the front matter and a title that a layout writes', async () => {
    const text = '---\ntitle: T\n---\n***\n# Alpha\n\nOne';
    const trip = await ingestTrip(separatedBy('***'), text);
    expect([trip.again, trip.otherwise]).toEqual([text, []]);
    expect(trip.items.at(-1)).toEqual(['Alpha', 'One']);
  });

  it('keeps the text of a file that is like a separator, under its front matter too', async () => {
    const text = '---\ntitle: T\n---\n\n***\n\nx\n';
    expect(await saidOf(text)).toEqual({ again: text, otherwise: undefined });
  });
});

/** Files with a table at the end of a section, and what stands between it and the next section. */
const AFTER_TABLES = {
  'one.md': '# A\n\n| a |\n| :----- |\n| b |\n\n# B\n\ny\n',
  'two.md': '# A\n\n| a |\n| :----- |\n| b |\n\n\n# B\n\ny\n',
  'three.md': '# A\n\n| a |\n| :----- |\n| b |\n\n\n\n# B\n\ny\n',
};
const CLOSE = { 'close.md': '# A\n\n| a |\n| :----- |\n| b |\n# B\n\ny\n' };

describe.each([
  ['', false],
  [', where the compile cuts the space at the end of each document', true],
])('a table at the end of a section that the compile sets apart%s', (_, trims) => {
  /** A project that sets its tables apart, and what the ingest of some files says. */
  async function apart(files: Record<string, string>) {
    const held = await fromFolder(files, (project) => {
      project.compileSettings!.projectSettings.options.removeTrailingWhitespace = trims;
    });
    const project = { ...held, style: { tablesApart: true } };
    const { classification } = await ingested(project);
    const said = classification.files.map(({ file, otherwise = [] }) => [file, otherwise]);
    return { said: Object.fromEntries(said), out: await compiled(project) };
  }

  it('keeps one empty line after it', async () => {
    const { said, out } = await apart({ 'one.md': AFTER_TABLES['one.md'] });
    expect(out).toEqual({ 'one.md': AFTER_TABLES['one.md'] });
    expect(said).toEqual({ 'one.md': [] });
  });

  it('keeps more than one, or says that it does not', async () => {
    const { said, out } = await apart(AFTER_TABLES);
    for (const [file, text] of Object.entries(AFTER_TABLES)) {
      expect([file, said[file]!.length === 0]).toEqual([file, out[file] === text]);
    }
  });

  it('writes one where the file has none, and says so', async () => {
    const { said, out } = await apart(CLOSE);
    expect(out['close.md']).toBe(AFTER_TABLES['one.md']);
    expect(said['close.md']).toEqual([
      'The compile writes empty lines more before 1 block, the first on line 6.',
    ]);
  });
});

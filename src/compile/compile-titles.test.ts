import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import type { ItemSpec } from '../../test/binder-items.ts';
import { heldFixture } from '../../test/held-fixture.ts';
import { readFormatFile } from './compile-format.ts';
import { draftFolder, flatten, openInMemory } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import { textBytes } from '../project/files.ts';
import { writeScrformat } from './scrformat.ts';
import type { Scrformat } from './scrformat.ts';
import {
  compileProject,
  compile,
  layouts,
  titled,
  linkTo,
  LINKS,
  multiMarkdown,
  updated,
} from '../../test/compile-project.ts';
import { settingLabel } from './register/setting-stop.ts';

describe('titles', () => {
  it('heads titled items with one # per level, and leaves out untitled titles and folder text', async () => {
    const output = await compile({
      items: [
        {
          id: 'P',
          type: 'Folder',
          title: 'Part',
          text: 'Folder text is left out',
          children: [
            { id: 'C', title: 'Chapter', text: 'Body' },
            { id: 'U', text: 'Untitled body' },
            { id: 'E', title: 'Empty' },
          ],
        },
      ],
      format: titled(true),
    });
    expect(output).toContain(
      '[Part]\n# Part #\n\n::: {file=""}\n\n## Chapter ##\n\nBody\n\n:::' +
        '\n\n::: {file=""}\n\nUntitled body\n\n:::\n\n::: {file=""}\n\n## Empty ##\n\n:::',
    );
  });

  it('writes no heading for an item whose title is empty in the binder', async () => {
    const output = await compile({
      items: [{ id: 'U', title: '', text: 'Untitled body' }],
      format: titled(true),
    });
    expect(output).toContain('Untitled body');
    expect(output).not.toContain('#');
  });

  it('heads an untitled item with its title prefix and suffix, and no title', async () => {
    const output = await compile({
      items: [{ id: 'U', text: 'Untitled body' }],
      format: (format) => {
        titled(true)(format);
        layouts(format).textSection.titles = {
          prefix: { text: 'check ', case: 'Uppercase' },
          suffix: { text: ' CHECK' },
        };
      },
    });
    expect(output).toContain('# CHECK  CHECK #\n\nUntitled body');
  });

  it('leaves titles open when the format adds no closing hashes', async () => {
    const output = await compile({
      items: [{ id: 'C', title: 'Chapter', text: 'Body' }],
      format: titled(false),
    });
    expect(output).toContain('# Chapter\n\nBody');
  });
});

/** A copy of a held fixture project, in memory, with one of its formats changed. */
async function changedFixture(
  fixture: ReturnType<typeof heldFixture>,
  formatFile: string,
  change: (format: Scrformat) => void,
) {
  const files = fixture.held();
  const file = path.join(fixture.dir, 'Settings', 'Compile Formats', formatFile);
  const { model } = await readFormatFile(file, files.promises);
  change(model);
  await files.writeAll([[file, textBytes(writeScrformat(model))]]);
  return await openInMemory(fixture.dir, files);
}

describe('fixture projects changed where no fixture has gone', () => {
  /** Each fixture project, read once, for each test to change a copy of in memory. */
  const followups = heldFixture('followups.scriv');
  const titleLinks = heldFixture('title-links.scriv');

  it('stop on a suffix run on into a list before a single return and a text with no heading', async () => {
    const project = await changedFixture(followups, 'Fixture-Follow-ups.scrformat', (format) => {
      const { textSeparators } = format.separatorSettings;
      textSeparators.before.type = 'Single';
      textSeparators.between.type = 'Single';
      for (const layout of format.sectionLayouts) {
        layout.include = { ...layout.include, titles: false };
      }
    });
    await expect(() => compileProject(project)).rejects.toThrow(
      `Unsupported: ${settingLabel('section-layouts/suffix-after-subdocuments')}: a suffix run on into a list before a single return and a text with no heading. Choose Empty line as the separator after the list, in the format's Separators pane`,
    );
  });

  it('stop on a link to a heading whose text is all placeholders that come to nothing', async () => {
    const project = await changedFixture(
      titleLinks,
      'Fixture-Title-Links-Off.scrformat',
      (format) => {
        // The layout that writes a title prefix and suffix but no title.
        const untitled = format.sectionLayouts.find((layout) => layout.name === 'Untitled')!;
        untitled.titles!.prefix!.text = '<$custom:Nothing>';
      },
    );
    await expect(() =>
      compileProject(project, { format: 'Fixture Title Links Off' }),
    ).rejects.toThrow(
      `Unsupported: ${settingLabel('title-links/link-to-section')}: a document link to "Untitled Target" in section layout "Untitled", whose heading has no text that a link can name`,
    );
  });
});

describe('the outstanding fixture, split by feature', async () => {
  /** The outstanding project, read once, for each folder's compile to change a copy of in memory. */
  const outstanding = heldFixture('outstanding.scriv');
  /** The day that today's-date placeholders print. */
  const now = new Date(2026, 9, 31, 12);
  const whole = await compileProject(await openInMemory(outstanding.dir, outstanding.held()), {
    now,
  });
  const [header = ''] = whole.split('\n\n');
  const footnotes = whole.slice(whole.indexOf('\n\n[^cf1]:'));

  /** A copy of the outstanding project that compiles only the named top-level folder. */
  const only = async (folder: string) => {
    const files = outstanding.held();
    const project = await openInMemory(outstanding.dir, files);
    const group = flatten(project.binder).find((item) => item.title === folder)!;
    const keep = new Set([...flatten([group]), draftFolder(project)]);
    for (const item of flatten(project.binder)) {
      if (item.metadata) {
        item.metadata.includeInCompile = keep.has(item);
      }
    }
    await saveProject(project);
    return await openInMemory(outstanding.dir, files);
  };

  /** The folder's sections in the whole compile: from its heading to the next top-level one. */
  const fragment = (folder: string) => {
    const start = whole.indexOf(`# ${folder} #\n`);
    const next = whole.slice(start + 1).search(/\n\n# [^\n]+ #\n|\n\n\[\^cf1\]:/);
    return whole.slice(start, next === -1 ? undefined : start + 1 + next);
  };

  it.each([
    'Text',
    'Tables',
    'Layouts',
    'Numbering ahn',
    'Numbering aon',
    'Numbering hn_0',
    'Numbering hn_level1',
  ])('compiles %s alone to its fragment of the whole compile', async (folder) => {
    // Alone, the Text folder's link names a section the compile leaves out, so it is plain text.
    const alone = fragment(folder).replace('[the stats][Stats]', 'the stats');
    const expected = `${header}\n\n${alone}${folder === 'Text' ? footnotes : ''}`;
    expect(await compileProject(await only(folder), { now })).toBe(expected);
  });
});

describe('placeholders as link text', () => {
  it('describe the linked document, after replacements, and write no link', async () => {
    const output = await compile({
      items: [
        {
          id: 'A',
          title: 'A',
          text: 'see {\\field{\\*\\fldinst{HYPERLINK "scrivlnk://B"}}{\\fldrslt <$ttl>}} now',
        },
        { id: 'B', title: 'Bee', text: 'b', include: false },
      ],
      compile: ({ projectSettings }) => {
        projectSettings.replacements = [{ replace: '<$ttl>', with: '<$title>' }];
      },
    });
    expect(output).toContain('see Bee now');
  });
});

/** Headings with a title prefix. */
function prefixed(format: Scrformat) {
  titled(false)(format);
  layouts(format).heading.titles = { prefix: { text: 'Ch ' } };
}

/** Titles run into the text. */
function runIn(format: Scrformat) {
  titled(false)(format);
  layouts(format).heading.titles = { runInHead: true };
}

/** Run-in titles with a title prefix. */
function prefixedRunIn(format: Scrformat) {
  runIn(format);
  layouts(format).heading.titles!.prefix = { text: 'Ch ' };
}

/** Titles with a prefix and no hashes. */
function hashless(format: Scrformat) {
  prefixed(format);
  layouts(format).heading.titles!.mmdHashCount = 0;
}

/** A title prefix and a suffix the layout uppercases. */
const shouted = (suffix: string) => (format: Scrformat) => {
  prefixed(format);
  layouts(format).heading.titles = {
    prefix: { text: 'ch ', case: 'Uppercase' },
    suffix: { text: suffix, case: 'Uppercase' },
  };
};

describe('document links', () => {
  const items: ItemSpec[] = [
    { id: 'B', type: 'Folder', title: 'Target' },
    { id: 'A', title: 'A', text: `see ${linkTo('B', 'it')} and ${linkTo('B', 'Target')}` },
  ];

  it('name the heading they link to, prefix and all, and update a link that reads the title', async () => {
    expect(await compile({ items, compile: LINKS, format: multiMarkdown(prefixed) })).toContain(
      'see [it][Ch Target] and [Target][Ch Target]',
    );
    expect(
      await compile({ items, compile: LINKS, format: updated(multiMarkdown(prefixed)) }),
    ).toContain('see [it][Ch Target] and [Ch Target][]');
  });

  it('are plain text to a run-in title, which is not a heading', async () => {
    expect(await compile({ items, compile: LINKS, format: runIn })).toContain(
      'see it and Target\n',
    );
    expect(await compile({ items, compile: LINKS, format: prefixedRunIn })).toContain(
      'see it and Target\n',
    );
  });

  it("name the heading an untitled item's text starts with, and are plain text without one", async () => {
    const untitled: ItemSpec[] = [
      { id: 'S', text: '## Services\\\nWhat runs.' },
      { id: 'P', text: 'No heading' },
      { id: 'A', title: 'A', text: `see ${linkTo('S', 'Services')} and ${linkTo('P', 'it')}` },
    ];
    const format = multiMarkdown(titled(false));
    expect(await compile({ items: untitled, compile: LINKS, format })).toContain(
      'see [Services][] and it',
    );
  });

  it('are plain text to a title without hashes, which is not a heading', async () => {
    expect(await compile({ items, compile: LINKS, format: hashless })).toContain(
      'see it and Target\n',
    );
  });

  it('are plain text in the metadata, which comes before the headings', async () => {
    const metadata: ItemSpec[] = [
      { id: 'M', title: 'Meta-data', text: `Subject: ${linkTo('B', 'it')}\\\n` },
      ...items,
    ];
    expect(await compile({ items: metadata, compile: LINKS })).toContain('Subject: it');
    expect(await compile({ items: metadata, format: updated(prefixed) })).toContain('Subject: it');
  });

  it('written as plain text, update one that reads the name, its prefix as typed', async () => {
    const plain: ItemSpec[] = [
      { id: 'B', type: 'Folder', title: 'Target' },
      { id: 'U', type: 'Folder', text: 'First line' },
      {
        id: 'A',
        title: 'A',
        text: `see ${linkTo('B', 'Target')} and ${linkTo('U', 'First line')}`,
      },
    ];
    const output = await compile({ items: plain, format: updated(shouted('')) });
    expect(output).toContain('# CH Target\n');
    expect(output).toContain('see ch Target and ch\n');
    expect(await compile({ items: plain, format: prefixed })).toContain(
      'see Target and First line\n',
    );
  });

  it('written as plain text, take the value of a placeholder in a cased suffix', async () => {
    const output = await compile({ items, format: updated(shouted(' <$n> of <$title>')) });
    expect(output).toContain('# CH Target 1 OF TARGET\n');
    expect(output).toContain('see it and ch Target 1 of Target\n');
  });
});

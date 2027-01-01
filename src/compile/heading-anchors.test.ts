import { describe, expect, it, vi } from 'vite-plus/test';
import type { ItemSpec } from '../../test/binder-items.ts';
import { bareSections } from '../../test/changed-back.ts';
import { fixtureProject } from '../../test/fixture.ts';
import { LINKS, linkTo, named, titled } from '../../test/compile-project.ts';
import { compileModel } from './compile.ts';
import { compileFiles } from './compile-files.ts';
import { byAnchor } from './compile-links.ts';
import { anchorWriter, headingAnchors, markdownHeadings } from './heading-anchors.ts';
import type { Scrformat } from './scrformat.ts';
import { readModel } from '../project/model.ts';
import { BoundText } from '../rtf/bound-text.ts';
import { settingLabel } from './register/setting-stop.ts';

/** The text of each heading Markdown reads in `text`, metadata blocks left out with `metadata`. */
const headingTexts = (text: string, metadata: boolean) =>
  markdownHeadings(text, metadata).map(({ text: heading }) => heading);

/** A project whose links convert and whose format writes Pandoc's syntax, with headings to name. */
async function github(items: ItemSpec[]) {
  const model = await readModel(
    await fixtureProject({ items, compile: LINKS, format: titled(false) }),
  );
  model.format.usePandocSyntax = true;
  return model;
}

/** The project that `github` gives, whose layouts write nothing around an item. */
async function bareGithub(items: ItemSpec[]) {
  const model = await readModel(
    await fixtureProject({ items, compile: LINKS, format: bareTitled }),
  );
  model.format.usePandocSyntax = true;
  return model;
}

/** Titled sections with nothing of the layout's around them. */
function bareTitled(format: Scrformat) {
  titled(false)(format);
  bareSections(format);
}

/** An item titled `title`, in the file `value` if there is one. */
const titledAs = (id: string, title: string, value?: string, text = id): ItemSpec => ({
  ...named(id, value, text),
  title,
});

describe("GitHub's anchors", () => {
  it('are the text in lower case, without punctuation, each space a hyphen', () => {
    const anchor = anchorWriter();
    expect(anchor("What's New? (2.0)")).toBe('whats-new-20');
    expect(anchor('Überblick')).toBe('überblick');
    expect(anchor('snake_case and-dash')).toBe('snake_case-and-dash');
  });

  it('number a repeat of an earlier anchor, counting past one already taken', () => {
    const anchor = anchorWriter();
    expect(['Overview', 'Overview', 'Overview'].map(anchor)).toEqual([
      'overview',
      'overview-1',
      'overview-2',
    ]);
    expect(['a', 'a', 'a-1'].map(anchorWriter())).toEqual(['a', 'a-1', 'a-1-1']);
  });

  it("count every heading Markdown reads, and give none to a section's that it does not", () => {
    const text = BoundText.join([
      '## Usage\n\nBody text.\n\n',
      BoundText.headingPart(BoundText.of('# Usage'), 'X', 'title'),
      '\n\nA paragraph, then ',
      BoundText.headingPart(BoundText.of('Y'), 'Y', 'title'),
    ]);
    expect(headingAnchors(text)).toEqual(new Map([['X', 'usage-1']]));
  });

  it('read no heading in a metadata block of YAML keys, where metadata goes anywhere', () => {
    const blocks = [
      '---\ntitle: PaperBoats  \nauthor:\n---\n\n# Guide\n',
      '---\nname: fold-boats\ndescription: Fold\n  the boats.\n---\n',
    ].join('\n');
    expect(headingTexts(blocks, true)).toEqual(['Guide']);
    expect(headingTexts(blocks, false)).toEqual([
      'title: PaperBoatsauthor:',
      'Guide',
      'name: fold-boats\ndescription: Fold\nthe boats.',
    ]);
  });

  it('read a heading under a break that is not a metadata block', () => {
    const headings = [
      '---\n\nApart\n---\n',
      '---\nTitled\n---\n',
      '---\nnote: one\nNot a key\n---\n',
      '---\n## key: hashes\n',
      '---\nkey: level one\n===\n',
    ];
    const read = headings.map((text) => markdownHeadings(text, true).map(({ depth }) => depth));
    expect(read).toEqual([[2], [2], [2], [2], [1]]);
  });

  it('read the text of code in a heading, and nothing of an image', () => {
    const text = BoundText.headingPart(BoundText.of('# Run `vp` ![logo](l.png)now'), 'Z', 'title');
    expect(headingAnchors(text)).toEqual(new Map([['Z', 'run-vp-now']]));
  });

  it('stop a link to a heading that Markdown reads as code', async () => {
    const model = await github([
      { id: 'F', title: 'Fence', text: '```\\\ncode' },
      { id: 'B', title: 'Bee', text: `see ${linkTo('B', 'here')}` },
    ]);
    await expect(compileModel(model)).rejects.toThrow(
      `${settingLabel('title-links/link-to-section')}: a document link to "Bee" in section layout "Text Section", whose heading Markdown does not read as one. Put the title on a line of its own that starts with its hashes`,
    );
  });

  it('read the anchors at the first link, and only once', () => {
    const heading = { parts: {}, uncased: {}, firstLine: 'Y', firstLineEnd: 1 };
    const read = vi.fn<() => ReadonlyMap<string, string>>(() => new Map([['Y', 'y']]));
    const target = byAnchor(read);
    expect(read).not.toHaveBeenCalled();
    expect([target.heading('Y', heading, false), target.heading('Y', heading, false)]).toEqual([
      { href: '#y' },
      { href: '#y' },
    ]);
    expect(read).toHaveBeenCalledTimes(1);
  });
});

describe("a compile whose format writes Pandoc's syntax", () => {
  it('links inside one file to the anchor, and labels no heading', async () => {
    const model = await github([
      named('A', undefined, `see ${linkTo('C', 'B')}`),
      named('B', undefined, 'two'),
      titledAs('C', 'B'),
    ]);
    const text = await compileModel(model);
    expect(text).toContain('see [B](#b-1)');
    expect(text).not.toContain('[ref1]');
  });

  it("links to the anchor of the heading an untitled item's text starts with", async () => {
    const model = await github([
      named('Services', undefined, 'one'),
      { id: 'S', text: '## Services\\\nWhat runs.' },
      { id: 'P', text: 'No heading' },
      named('A', undefined, `see ${linkTo('S', 'Services')} and ${linkTo('P', 'it')}`),
    ]);
    expect(await compileModel(model)).toContain('see [Services](#services-1) and it');
  });

  it("links to the anchor of the heading an untitled item's text starts with, in its file", async () => {
    const model = await github([
      named('A', 'a.md', `see ${linkTo('S', 'Services')}`),
      { id: 'S', text: '## Services\\\nWhat runs.', custom: { targetfile: 's.md' } },
    ]);
    const [a] = (await compileFiles(model, 'targetfile')).files;
    expect(a!.text).toContain('see [Services](s.md#services)');
  });

  it("links to the file alone where the item's heading opens it, and to the anchor of a later one", async () => {
    const model = await bareGithub([
      named('A', 'a.md', `see ${linkTo('S', 'Services')} and ${linkTo('L', 'later')}`),
      { id: 'S', text: '## Services\\\nWhat runs.', custom: { targetfile: 's.md' } },
      { id: 'L', text: '## Later\\\nMore.', custom: { targetfile: 's.md' } },
    ]);
    const [a] = (await compileFiles(model, 'targetfile')).files;
    expect(a!.text).toContain('see [Services](s.md) and [later](s.md#later)');
  });

  it.each([
    ['text of a folder above it', 'Words', 's.md#services'],
    ['front matter', '---\\\nname: x\\\n---', 's.md'],
    ['a comment', '<!-- made -->', 's.md'],
    ['HTML that shows', '<p>Hi</p>', 's.md#services'],
  ])('links to an item whose heading comes after %s', async (_, above, address) => {
    const model = await bareGithub([
      named('A', 'a.md', `see ${linkTo('S', 'it')}`),
      { id: 'T', text: above, custom: { targetfile: 's.md' } },
      { id: 'S', text: '## Services\\\nWhat runs.', custom: { targetfile: 's.md' } },
    ]);
    const [a] = (await compileFiles(model, 'targetfile')).files;
    expect(a!.text).toContain(`see [it](${address})`);
  });

  it('links to the anchor in the other file, counted through that file alone', async () => {
    const model = await github([
      named('A', 'a.md', `see ${linkTo('C', 'B')}, ${linkTo('D', 'B')} and ${linkTo('E', 'e')}`),
      named('B', 'b.md', 'two'),
      titledAs('C', 'B', 'b.md', `three, see ${linkTo('C', 'B')}`),
      titledAs('D', 'B', 'c.md'),
      { id: 'E', text: 'untitled', custom: { targetfile: 'e.md' } },
    ]);
    const [a, b] = (await compileFiles(model, 'targetfile')).files;
    expect(a!.text).toContain('see [B](b.md#b-1), [B](c.md#b) and [e](e.md)');
    expect(b!.text).toContain('three, see [B](#b-1)');
    expect(b!.text).not.toContain('[ref1]');
  });
});

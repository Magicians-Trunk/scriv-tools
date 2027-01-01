import { describe, expect, it } from 'vite-plus/test';
import type { ItemSpec } from '../../test/binder-items.ts';
import { layouts, mmd, titled } from '../../test/compile-project.ts';
import { fixtureProject } from '../../test/fixture.ts';
import type { DocumentText } from '../document/document.ts';
import { readParagraphs } from '../edit/edit-pieces.ts';
import { readModel } from '../project/model.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { linkAddress } from '../rtf/link-target.ts';
import { compileModel } from './compile.ts';
import { driftReport } from './drift-report.ts';
import type { Scrformat } from './scrformat.ts';
import { uncompile } from './uncompile.ts';
import type { UncompileInput } from './uncompile-input.ts';

/** Titled sections with nothing of the layout's around them, and no metadata. */
function bare(format: Scrformat) {
  titled(false)(format);
  const { textSection } = layouts(format);
  delete textSection.prefix;
  delete textSection.suffix;
  mmd(format).metadata = [];
}

/** A link of a text to an address. */
const linkTo = (address: string, words: string) =>
  String.raw`{\field{\*\fldinst{HYPERLINK "${address}"}}{\fldrslt ${words}}}`;

/** A link of a text to the web address of its words. */
const link = (words: string) => linkTo(`https://${words}.test`, words);

const LINKED: ItemSpec = {
  id: 'A',
  title: 'Alpha',
  text: `See ${link('one')} and ${link('two')}.`,
};
const PLAIN: ItemSpec = { id: 'B', title: 'Beta', text: 'Bee text' };

/** The project of these items, whose compile converts no links. */
const modelOf = async (items: ItemSpec[]) =>
  await readModel(await fixtureProject({ format: bare, items }));

/** The change set of a compiled file with each piece in place of another. */
async function changed(
  edits: Record<string, string>,
  {
    items = [LINKED, PLAIN],
    now = items,
    ...more
  }: { items?: ItemSpec[]; now?: ItemSpec[] } & Partial<UncompileInput> = {},
) {
  const committed = await modelOf(items);
  const project = await modelOf(now);
  let markdown = await compileModel(committed);
  for (const [was, put] of Object.entries(edits)) {
    expect(markdown).toContain(was);
    markdown = markdown.replace(was, put);
  }
  const read = async () => markdown;
  const set = await uncompile({ committed, project, output: 'out.md', read, ...more });
  return { set, project, report: driftReport(set) };
}

/** A document's text, with each link as Markdown. */
const shown = ({ project }: ScrivenerModel, document: DocumentText) =>
  readParagraphs(project, document).map(({ text }) =>
    text
      .map((piece) => (piece.link ? `[${piece.text}](${linkAddress(piece.link)})` : piece.text))
      .join(''),
  );

const BOTH = 'See [one](https://one.test) and [two](https://two.test).';
const KEPT = expect.stringContaining('the project keeps the link "two" to https://two.test');
const OUT = expect.stringContaining('the link "two" to https://two.test goes out of the project');

describe('uncompile of the links that the compile writes as their words', () => {
  it('says nothing of an unchanged file', async () => {
    const { set } = await changed({});
    expect(set.items).toEqual([]);
    expect(set).not.toHaveProperty('wordLinks');
  });

  it('takes a link out of an item with no other edit', async () => {
    const edits = { 'See one': 'See [one](https://one.test)' };
    const { set: asks } = await changed(edits);
    expect(asks.items).toEqual([]);
    const [number] = asks.wordLinks!.kept.keys();
    const { set, project, report } = await changed(edits, {
      linksTakenOut: new Set([number!]),
    });
    expect(report.linksOut).toEqual([
      'out.md: the link "two" to https://two.test goes out of the project, as you answered.',
    ]);
    expect(set.items.map(({ item, file }) => [item, file])).toEqual([['A', 'out.md']]);
    expect(shown(project, set.items[0]!.text!.document)).toEqual([
      'See [one](https://one.test) and two.',
    ]);
  });

  it.each([
    ['as its caller says', 'ask again', 'change the project, or ask again.'],
    ['in the project', undefined, 'change the project.'],
  ])('says how to take a link out that stays: %s', async (_, howToTakeOut, end) => {
    const { report } = await changed(
      { 'See one': 'See [one](https://one.test)' },
      howToTakeOut === undefined ? {} : { howToTakeOut },
    );
    expect(report.linksLeft).toEqual([expect.stringContaining(`To take it out, ${end}`)]);
  });

  it('takes a link out of an item whose title alone changed', async () => {
    const edits = { Alpha: 'Alphas', 'See one': 'See [one](https://one.test)' };
    const { set: asks } = await changed(edits);
    expect(asks.items).toMatchObject([{ item: 'A', title: { title: 'Alphas' } }]);
    const [number] = asks.wordLinks!.kept.keys();
    const { set, project } = await changed(edits, { linksTakenOut: new Set([number!]) });
    expect(set.items).toMatchObject([{ item: 'A', title: { title: 'Alphas' } }]);
    expect(shown(project, set.items[0]!.text!.document)).toEqual([
      'See [one](https://one.test) and two.',
    ]);
  });

  it('sends a new link to the new document that the same edit makes', async () => {
    const { set, project } = await changed({
      'See one and two.': 'See one and two, or [New](#new).',
      'Bee text': 'Bee text\n\n# New\n\nNew text',
    });
    const [made] = set.documents;
    const [text] = shown(project, set.items[0]!.text!.document);
    expect(text).toContain(`[New](scrivlnk://${made!.item.id})`);
  });

  it('gives both fixes of a tie the links that stay, and says nothing of them before the pick', async () => {
    const { set, project, report } = await changed({
      Alpha: 'Xray',
      'See one and two.': 'See one and that.',
    });
    const { rename, replace } = set.ties[0]!;
    const text = ['See [one](https://one.test) and that.'];
    expect(shown(project, rename.text!.document)).toEqual(text);
    expect(shown(project, replace.document.text)).toEqual(text);
    expect(report).not.toHaveProperty('linksOut');
  });

  it('keeps the links of a file that a tool changed after the compile', async () => {
    const edits = { 'See one and two.': 'Now see [one](https://one.test) and two!' };
    const compiled = await compileModel(await modelOf([LINKED, PLAIN]));
    const base = () => compiled.replace('See one and two.', 'See one and two!');
    const { set, project, report } = await changed(edits, { base });
    expect(shown(project, set.items[0]!.text!.document)).toEqual([BOTH.replace('See', 'Now see')]);
    expect(report.linksLeft).toEqual([KEPT]);
  });

  it('changes no words where a file has a link beside what a tool wrote', async () => {
    const compiled = await compileModel(await modelOf([LINKED, PLAIN]));
    const base = () => compiled.replace('See one and two.', 'See one and two!');
    const edits = {
      'See one and two.': 'See [one](https://one.test) and [two](https://two.test)!',
    };
    const { set, report } = await changed(edits, { base });
    expect(set.items).toEqual([]);
    expect(report).not.toHaveProperty('linksLeft');
  });

  it.each([
    ['one that the project took out too', 'one and two', 'one and that', 'See one and two.'],
    ['one that stays where the project took it out', 'one and', '[one](https://one.test) and', 'x'],
  ])(
    'names no link of the last commit that is gone from the project: %s',
    async (_, was, put, text) => {
      const { report } = await changed({ [was]: put }, { now: [{ ...LINKED, text }, PLAIN] });
      expect(report).not.toHaveProperty('linksOut');
      expect(report).not.toHaveProperty('linksLeft');
    },
  );

  it('names a link that goes out where the project changed other words', async () => {
    const now = [{ ...LINKED, text: `${LINKED.text} More` }, PLAIN];
    const { report } = await changed({ 'and two': 'and that' }, { now });
    expect(report.linksOut).toEqual([OUT]);
  });

  it('says nothing of the words that a comment is on', async () => {
    const commented = linkTo('scrivcmt://4C0B4A5E-0000-4000-8000-000000000001', 'words');
    const items = [{ ...LINKED, text: `${LINKED.text} Some ${commented}` }, PLAIN];
    const { report } = await changed({ 'Some words': 'Other text' }, { items });
    expect(report).not.toHaveProperty('linksOut');
    expect(report).not.toHaveProperty('linksLeft');
  });

  it('names no link of an item that the project no longer holds', async () => {
    const { report } = await changed(
      { 'See one': 'See [one](https://one.test)' },
      { now: [PLAIN] },
    );
    expect(report).not.toHaveProperty('linksLeft');
  });
});

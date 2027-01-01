import { describe, expect, it, vi } from 'vite-plus/test';
import { again as ingestedAgain, itemsOf, taken, wrapped } from '../../test/ingest-again.ts';
import { compiled, linkedText, ROOT, titledTexts } from '../../test/ingested-folder.ts';
import type { Blank } from '../../test/ingested-folder.ts';
import { uncompiled } from '../../test/uncompiled-again.ts';
import { readForEditing } from '../edit/editable.ts';
import { openInMemory } from '../project/project.ts';
import type { Project } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import { linkAddress, linkField } from '../rtf/link-target.ts';
import type { LinkTarget } from '../rtf/link-target.ts';
import type { MarkupNode } from '../rtf/markup.ts';
import { textLinks } from '../rtf/text-links.ts';
import type { PlacesLink } from './followed-links.ts';
import type { TakesLinkOut } from './kept-links.ts';

const A = 'https://a.test';
const B = 'https://b.test';
const C = 'https://c.test';

/** A project that took this text in as `a.md`, whose compile converts no links. */
const holding = (text: string, layout?: string): Promise<Blank> =>
  taken({ 'a.md': text }, async (made: Project) => {
    made.compileSettings!.projectSettings.options.convertLinksToMmd = false;
    if (layout !== undefined) {
      await wrapped(made, { suffix: `\n\n${layout}` });
    }
  });

/** The project's text with its links. */
const held = async (project: Blank) => (await linkedText(project, 'a.md')).trim();

/** A project whose text has a link on these nodes after its first word. */
async function linked(target: LinkTarget, content: MarkupNode[]): Promise<Blank> {
  const project = await holding('See x here.\n\nMore.\n');
  const [item] = await itemsOf(project, 'a.md');
  const opened = await openInMemory(project.dir, project.files);
  const document = await (await readForEditing(opened)).documents.promises.text(item!.id);
  document.paragraphs[0]!.content.push({ kind: 'link', target, content });
  await saveProject(opened, { documents: new Map([[item!.id, { content: document }]]) });
  return project;
}

/** Where each link of the project goes. */
async function targets(project: Blank): Promise<string[]> {
  const [item] = await itemsOf(project, 'a.md');
  const model = await readForEditing(await openInMemory(project.dir, project.files));
  const { paragraphs } = await model.documents.promises.text(item!.id);
  return paragraphs.flatMap(({ content }) =>
    textLinks(content).map(({ link }) => linkAddress(link)),
  );
}

describe.each([
  ['item ingest', ingestedAgain, 'a.md'],
  ['project uncompile', uncompiled, `${ROOT}/a.md`],
])('%s', (_command, again, named) => {
  describe('an unchanged file, whose layout writes a link of its own', () => {
    it.each([
      ['to the place of a link of the text', `[Home](${A})`],
      ['with the words of a link of the text', `[two](${C})`],
    ])('loses no link, %s', async (_, layout) => {
      const project = await holding(`See [the page](${A}) and [two](${B}).\n`, layout);
      const was = await held(project);
      expect(was).toContain(`[the page](${A}) and [two](${B})`);
      const files = await compiled(project);
      expect(await again(project, files)).toMatchObject({
        leftOut: [],
        standing: [],
        changedItems: 0,
        files,
      });
      expect(await held(project)).toBe(was);
    });
  });

  describe('a new link in a file that lacks a link of the project', () => {
    const DOCS = [
      `Read [the docs](${A}) first. See the manual too.\n`,
      `Read the docs first. See the [manual](${A}) too.\n`,
      'the docs',
    ] as const;
    const HERE = [
      `Click [here](${A}) to begin. Or go here too.\n`,
      `Click here to begin. Or go [here](${C}) too.\n`,
      'here',
    ] as const;

    it.each([
      ['to the same place', DOCS],
      ['on the same words elsewhere', HERE],
    ])('%s, asks whether the old one goes', async (_, [was, now, words]) => {
      const asks = vi.fn<TakesLinkOut>(async () => true);
      const project = await holding(was);
      expect(await again(project, { 'a.md': now }, asks)).toMatchObject({ leftOut: [] });
      expect(asks.mock.calls).toEqual([[{ file: named, text: words, address: A }]]);
      expect(await held(project)).toBe(now.trim());
    });

    it.each([
      ['to the same place', DOCS],
      ['on the same words elsewhere', HERE],
    ])('%s, keeps and names the old one with no answer', async (_, [was, now, words]) => {
      const project = await holding(was);
      const { leftOut } = await again(project, { 'a.md': now });
      expect(leftOut).toEqual([expect.stringContaining(`keeps the link "${words}" to ${A}`)]);
      expect(await held(project)).toBe(now.trim().replace(words, `[${words}](${A})`));
    });

    it('is named by the first ingest and the second alike, where the file had none', async () => {
      const project = await holding(`See [one](${A}) and two.\n`);
      await again(project, { 'a.md': 'See one and two.\n' });
      const now = { 'a.md': `See one and [two](${C}).\n` };
      const first = await again(project, now);
      expect(first.leftOut).toEqual([expect.stringContaining(`keeps the link "one" to ${A}`)]);
      const second = await again(project, now);
      expect(second).toMatchObject({ leftOut: first.leftOut, changedItems: 0 });
      expect(await held(project)).toBe(`See [one](${A}) and [two](${C}).`);
    });
  });

  describe('the words of a link that move in a file with no links', () => {
    it.each([
      ['in a paragraph', `A [one](${A}) x.\n\nB plain y.\n`, 'B plain y.\n\nA one x.\n', 'one'],
      ['in a list', `* A [one](${A}) x\n* B plain y\n`, '* B plain y\n* A one x\n', 'one'],
      [
        'in a paragraph that also changes',
        `A [one](${A}) x.\n\nB plain y.\n`,
        'B plain y.\n\nNow one stands here.\n',
        'one',
      ],
    ])('take the link with them, %s', async (_, was, now, words) => {
      const project = await holding(was);
      expect(await again(project, { 'a.md': now })).toMatchObject({ leftOut: [], linksOut: [] });
      expect(await held(project)).toBe(now.trim().replace(words, `[${words}](${A})`));
    });

    it('take each link with them, where two paragraphs change places', async () => {
      const project = await holding(`Go [here](${A}) x.\n\nRun [here](${B}) y.\n`);
      const now = { 'a.md': 'Run here y.\n\nGo here x.\n' };
      expect(await again(project, now)).toMatchObject({ leftOut: [], linksOut: [] });
      expect(await held(project)).toBe(`Run [here](${B}) y.\n\nGo [here](${A}) x.`);
    });

    describe('to one of more places', () => {
      const WAS = `Go [here](${A}) x.\n\nPlain y.\n`;
      const NOW = { 'a.md': 'Plain y.\n\nCome here now.\n\nStay here then.\n' };
      const places = ['Come here now', 'Stay here then'];

      it.each([
        ['the first', 0, `Plain y.\n\nCome [here](${A}) now.\n\nStay here then.`],
        ['the second', 1, `Plain y.\n\nCome here now.\n\nStay [here](${A}) then.`],
        ['none', 'out' as const, NOW['a.md'].trim()],
      ])('go to the one that a person picks: %s', async (_, answer, text) => {
        const asks = vi.fn<PlacesLink>(async () => answer);
        const project = await holding(WAS);
        expect(await again(project, NOW, undefined, asks)).toMatchObject({
          leftOut: [],
          linksOut:
            answer === 'out'
              ? [`${named}: the link "here" to ${A} goes out of the project, as you answered.`]
              : [],
        });
        const link = { file: named, text: 'here', address: A };
        expect(asks.mock.calls).toEqual([[link, places]]);
        expect(await held(project)).toBe(text);
      });

      it('go to no place that another link took, and the report says so', async () => {
        const link = `Go [here](${A}) x.`;
        const project = await holding(`${link}\n\n${link}\n\n${link}\n\nPlain y.\n`);
        const asks = vi.fn<PlacesLink>(async () => 0);
        const { linksOut } = await again(project, NOW, undefined, asks);
        expect(asks).toHaveBeenCalledTimes(2);
        expect(linksOut).toEqual([
          `${named}: the link "here" to ${A} goes out of the project, since other links took each place of its words in the file.`,
        ]);
      });

      it('are named alone where a place has no words beside it', async () => {
        const asks = vi.fn<PlacesLink>(async () => 0);
        const project = await holding(WAS);
        const now = { 'a.md': 'Plain y.\n\nhere\n\nStay here then.\n' };
        await again(project, now, undefined, asks);
        expect(asks.mock.calls[0]![1]).toEqual(['here', 'Stay here then']);
      });

      it('take no place with no answer: the link goes out, and the report names each place', async () => {
        const project = await holding(WAS);
        const { leftOut, linksOut } = await again(project, NOW);
        expect(leftOut).toEqual([expect.stringContaining(`the link "here" to ${A} goes out`)]);
        expect(leftOut[0]).toContain(places[0]);
        expect(leftOut[0]).toContain(places[1]);
        expect(linksOut).toEqual([]);
        expect(await held(project)).toBe(NOW['a.md'].trim());
        expect(await again(project)).toMatchObject({ leftOut: [], changedItems: 0 });
      });
    });
  });

  describe('the words of a link that go from a file with no links', () => {
    const WAS = `Go to [the page](${A}) now.\n`;

    it.each([
      ['all of them', 'Go to a far site soon.\n'],
      ['all of them, with the words beside them the same', 'Go to a site now.\n'],
    ])('take the link out, and the report names it: %s', async (_, now) => {
      const project = await holding(WAS);
      const result = await again(project, { 'a.md': now });
      expect(result).toMatchObject({
        leftOut: [],
        linksOut: [expect.stringContaining(`the link "the page" to ${A}`)],
        changedItems: 1,
      });
      expect(await held(project)).toBe(now.trim());
      expect(await again(project)).toMatchObject({ leftOut: [], linksOut: [], changedItems: 0 });
    });

    it('take the link out, named, where the file has a new link to the same place', async () => {
      const project = await holding(WAS);
      const now = `A far site soon.\n\nSee [more](${A}).\n`;
      const { linksOut } = await again(project, { 'a.md': now });
      expect(linksOut).toEqual([
        `${named}: the link "the page" to ${A} goes out of the project, since the file no longer has its words. The file has a new link to the same place.`,
      ]);
      expect(await held(project)).toBe(now.trim());
    });

    it('leave the link on the words that stay, where the words beside them stay too', async () => {
      const project = await holding(WAS);
      expect(await again(project, { 'a.md': 'Go to the site now.\n' })).toMatchObject({
        leftOut: [],
        linksOut: [],
      });
      expect(await held(project)).toBe(`Go to [the site](${A}) now.`);
    });

    it('keep the link where one of them stays, named, where the words beside it change', async () => {
      const project = await holding(WAS);
      const { leftOut } = await again(project, { 'a.md': 'Go to the site soon.\n' });
      expect(leftOut).toEqual([expect.stringContaining(`the link "the page" to ${A}`)]);
      expect(await held(project)).toBe(`Go to [the site](${A}) soon.`);
    });
  });

  describe('a link whose words repeat beside it', () => {
    it('goes, where the file joins its words to the link before', async () => {
      const project = await holding(`[one](${A}) here [here here](${A}) here go.\n`);
      const now = `[one here here](${A}) here go.\n`;
      expect(await again(project, { 'a.md': now })).toMatchObject({ leftOut: [] });
      expect(await held(project)).toBe(now.trim());
    });
  });

  describe('a link on one of some words that repeat side by side', () => {
    const WAS = `x the the [the](${A}) it\n`;

    it.each([
      ['one goes', 'x the the it\n', ['x the the', 'the the it']],
      ['all but one go', 'x the it\n', ['x the it']],
      [
        'one comes',
        'x the the the the it\n',
        ['x the the', 'the the the', 'the the the', 'the the it'],
      ],
    ])('is asked about where %s', async (_, now, places) => {
      const asks = vi.fn<PlacesLink>(async () => 'out');
      const project = await holding(WAS);
      expect(await again(project, { 'a.md': now }, undefined, asks)).toMatchObject({ leftOut: [] });
      expect(asks.mock.calls).toEqual([[{ file: named, text: 'the', address: A }, places]]);
      expect(await held(project)).toBe(now.trim());
    });

    it('is asked about where one of its own words changes, and the same words are beside it', async () => {
      const asks = vi.fn<PlacesLink>(async () => 'out');
      const project = await holding(`x [it it](${A}) it y\n`);
      const now = 'x new it it y\n';
      expect(await again(project, { 'a.md': now }, undefined, asks)).toMatchObject({ leftOut: [] });
      expect(asks.mock.calls).toEqual([
        [{ file: named, text: 'it it', address: A }, ['new it it y']],
      ]);
      expect(await held(project)).toBe(now.trim());
    });

    it('stays where another word changes', async () => {
      const project = await holding(WAS);
      const asks = vi.fn<PlacesLink>(async () => 0);
      await again(project, { 'a.md': 'y the the the it\n' }, undefined, asks);
      expect(asks).not.toHaveBeenCalled();
      expect(await held(project)).toBe(`y the the [the](${A}) it`);
    });

    it('is not asked about where the file has the link too', async () => {
      const project = await holding(`${WAS}\nSee [two](${B}).\n`);
      const asks = vi.fn<TakesLinkOut>(async () => true);
      const now = `x the [the](${A}) it\n\nSee [two](${B}).\n`;
      expect(await again(project, { 'a.md': now }, asks)).toMatchObject({ leftOut: [] });
      expect(asks).not.toHaveBeenCalled();
      expect(await held(project)).toBe(now.trim());
    });
  });

  describe('a link whose words go to two items', () => {
    it('stays on the first words, and the report names those that lost it', async () => {
      const was = `# One\n\nsee [big page](${A})\n\n# Two\n\nother text\n`;
      const project = await taken({ 'a.md': was }, async (made) => {
        made.compileSettings!.projectSettings.options.convertLinksToMmd = false;
        await titledTexts(made);
      });
      const now = { 'a.md': '# One\n\nsee big\n\n# Two\n\npage other text\n' };
      const { leftOut, changedItems } = await again(project, now);
      expect(changedItems).toBe(2);
      expect(leftOut).toEqual([expect.stringContaining(`the link "big page" to ${A}`)]);
      expect(leftOut[0]).toContain('"page"');
      expect(await held(project)).toContain(`see [big](${A})`);
    });
  });

  describe('a link that loses its last word', () => {
    it('ends at the word before', async () => {
      const project = await holding(`Go to [the page](${A}) now.\n`);
      expect(await again(project, { 'a.md': 'Go to the now.\n' })).toMatchObject({ leftOut: [] });
      expect(await held(project)).toBe(`Go to [the](${A}) now.`);
    });
  });

  describe('a link with no answer', () => {
    it('keeps no other edit out', async () => {
      const project = await holding(`See [it](${A}) and [it](${A}).\n\nMore.\n`);
      const now = `See it and [it](${A}).\n\nOther.\n`;
      const { leftOut, changedItems } = await again(project, { 'a.md': now });
      expect(leftOut).toEqual([expect.stringContaining(`keeps the link "it" to ${A}`)]);
      expect(changedItems).toBe(1);
      expect(await held(project)).toBe(`See [it](${A}) and [it](${A}).\n\nOther.`);
    });
  });

  describe('more than one link with no sure place', () => {
    const WAS = `Go [here](${A}) x.\n\nRun [here](${B}) y.\n\nPlain z.\n`;
    const NOW = { 'a.md': 'Plain z.\n\nCome here now.\n\nStay here then.\n' };

    it('is asked of one at a time, each with the places that are left', async () => {
      const asks = vi.fn<PlacesLink>(async ({ address }) => (address === A ? 1 : 0));
      const project = await holding(WAS);
      expect(await again(project, NOW, undefined, asks)).toMatchObject({ leftOut: [] });
      expect(asks.mock.calls.map(([{ address }, places]) => [address, places])).toEqual([
        [A, ['Come here now', 'Stay here then']],
        [B, ['Come here now']],
      ]);
      expect(await held(project)).toBe(
        `Plain z.\n\nCome [here](${B}) now.\n\nStay [here](${A}) then.`,
      );
    });

    it('goes out with no answer, each named', async () => {
      const project = await holding(WAS);
      const { leftOut } = await again(project, NOW);
      expect(leftOut).toEqual([expect.stringContaining(A), expect.stringContaining(B)]);
      expect(await held(project)).toBe(NOW['a.md'].trim());
    });
  });

  describe('a link that no plain words show whole', () => {
    it.each([
      ['on a part of a word', `Un[link](${A})ed words here.\n`],
      ['on an image with a text', `See [![A chart](https://x.test/a.png)](${A}) here.\n`],
      ['on an image with no text', `See [![](https://x.test/a.png)](${A}) here.\n`],
      ['beside a line break', `A\\\nline here.\n\nSee [two](${A}) x.\n`],
    ])('stays, silent, in a file with no links that changes beside it: %s', async (_, was) => {
      const project = await holding(was);
      const before = await held(project);
      const file = (await compiled(project))['a.md']!;
      expect(file).not.toContain(A);
      const now = { 'a.md': file.replace('here', 'there') };
      expect(await again(project, now)).toMatchObject({
        leftOut: [],
        linksOut: [],
        changedItems: 1,
      });
      expect(await held(project)).toBe(before.replace('here', 'there'));
    });

    it('is asked about where it is on an image, and the file has another link', async () => {
      const text = `See [![](https://x.test/a.png)](${A}) and [one](${B}) here.\n`;
      const project = await holding(text);
      const asks = vi.fn<TakesLinkOut>(async () => false);
      expect(await again(project, { 'a.md': text }, asks)).toMatchObject({ leftOut: [] });
      expect(asks).not.toHaveBeenCalled();
      const now = {
        'a.md': text.replace(`[![](https://x.test/a.png)](${A})`, '![](https://x.test/a.png)'),
      };
      const { leftOut } = await again(project, now, asks);
      expect(asks).toHaveBeenCalledOnce();
      expect(leftOut).toEqual([expect.stringContaining(A)]);
      expect(await held(project)).toBe(text.trim());
    });
  });

  describe('a link in a paragraph that goes to another item', () => {
    it('goes with its words', async () => {
      const was = `# A\n\nOne.\n\nSee [here](${A}) x.\n\n# B\n\nTwo.\n`;
      const project = await taken({ 'a.md': was }, async (made) => {
        made.compileSettings!.projectSettings.options.convertLinksToMmd = false;
        await titledTexts(made);
      });
      const now = '# A\n\nOne.\n\n# B\n\nTwo.\n\nSee here x.\n';
      const result = await again(project, { 'a.md': now });
      expect(result).toMatchObject({ leftOut: [], linksOut: [], changedItems: 2 });
      const text = await held(project);
      expect(text).toContain(`Two.\n\nSee [here](${A}) x.`);
      expect(text.split(A)).toHaveLength(2);
    });
  });

  describe('the text of a layout with a link, which a person changes', () => {
    it.each([
      ['its link goes', `[Home](${A})`, 'Home'],
      ['the words beside its link change', `Go [Home](${A}).`, `Run [Home](${A}).`],
    ])('takes no link out of the project where %s', async (_, layout, now) => {
      const project = await holding(`See [the page](${A}).\n`, layout);
      const file = (await compiled(project))['a.md']!;
      await again(project, { 'a.md': file.replace(layout, now) });
      expect(await held(project)).toContain(`See [the page](${A}).`);
    });
  });

  describe('a link that no Markdown shows', () => {
    const odd: LinkTarget = { kind: 'address', address: 'no address' };

    it('goes out with its words, named, where its address is none to Markdown', async () => {
      const project = await linked(odd, [
        { kind: 'text', text: ' odd', format: { field: linkField(odd) } },
      ]);
      const file = (await compiled(project))['a.md']!;
      expect(file).toContain('here. odd');
      const { linksOut } = await again(project, { 'a.md': file.replace(' odd', '') });
      expect(linksOut).toEqual([expect.stringContaining('the link " odd" to no address')]);
      expect(await targets(project)).toEqual([]);
    });

    it('stays on an image, where other words change', async () => {
      const image = String.raw`{$SCRImageLink[w:1;h:1]=a.png}`;
      const target: LinkTarget = { kind: 'address', address: A };
      const project = await linked(target, [
        { kind: 'image', path: 'a.png', source: image, format: { field: linkField(target) } },
      ]);
      const file = (await compiled(project))['a.md']!;
      const result = await again(project, { 'a.md': file.replace('More', 'Other') });
      expect(result).toMatchObject({ leftOut: [], linksOut: [], changedItems: 1 });
      expect(await targets(project)).toEqual([A]);
    });
  });
});

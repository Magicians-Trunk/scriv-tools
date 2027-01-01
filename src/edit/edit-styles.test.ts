import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles, STYLES } from '../../test/fixture.ts';
import type { FixtureFiles } from '../../test/fixture.ts';
import { readTextAsync } from '../project/files.ts';
import { BULLET, codeSpan, LIST, link, listItem, PARA } from '../../test/rtf-builder.ts';
import { insertParagraphs, removeParagraphs } from './edit.ts';
import { replaceRange, replaceText } from './edit-text.ts';
import { styleRange } from './edit-styles.ts';
import type { MarkupNode } from '../rtf/markup.ts';
import { run, styledRun, styled, withMarker, unsaved } from '../../test/edit-project.ts';

/** The saved RTF of document A. */
async function savedRtf({ dir, files }: FixtureFiles) {
  return await readTextAsync(files.promises, path.join(dir, 'Files', 'Data', 'A', 'content.rtf'));
}

describe('edits in styles', () => {
  it('takes a heading from its style: sample tags, format and marker', async () => {
    const fixture = fixtureFiles({ items: [{ id: 'A', title: 'A', text: `body` }] });
    const out = await styledRun(fixture, async (project, document) => {
      await insertParagraphs(project, document, 0, [{ style: 'Heading 1', text: 'Title' }]);
      const [paragraph] = document.paragraphs;
      expect(
        paragraph?.content.map((node) => ('source' in node ? node.source : node.kind)),
      ).toEqual([
        '<$ScrKeepWithNext>',
        '<$Scr_H::1>',
        expect.stringMatching(/^<\$Scr_Ps::\d+>$/),
        'text',
      ]);
      const [ending, styleEnding] = document.paragraphs[1]!.content;
      expect(ending).toMatchObject({ source: '<!$Scr_H::1>' });
      expect(styleEnding).toMatchObject({ kind: 'style', closing: true });
    });
    expect(out).toContain('# Title\nbody');
  });

  it('ends a heading in the text it goes on into, keeping that text out of its style', async () => {
    const out = await styled(
      `<$Scr_Ps::0>one${PARA}two${PARA}<!$Scr_Ps::0>body`,
      ['Heading 1'],
      async (project, document) => {
        await insertParagraphs(project, document, 1, [{ style: 'Heading 1', text: 'new' }]);
        const sources = document.paragraphs[2]!.content.flatMap((node) =>
          'source' in node ? [node.source] : [],
        );
        expect(sources).toEqual(['<!$Scr_H::1>', '<!$Scr_Ps::0>', '<$Scr_Ps::0>']);
      },
    );
    expect(out).toContain('# new');
  });

  it('gives what ends a document no paragraph mark', async () => {
    const fixture = fixtureFiles({ items: [{ id: 'A', title: 'A' }] });
    await styledRun(fixture, async (project, document) => {
      await insertParagraphs(project, document, 0, [{ style: 'Heading 1', text: 'only' }]);
      expect(document.paragraphs[0]?.end.kind).toBe('document');
      expect(document.paragraphs[0]?.content.at(-1)).toMatchObject({ closing: true });
    });
  });

  it('makes a heading a run of its own, beside a heading in the same style', async () => {
    const out = await styled(
      `<$Scr_Ps::0>one${PARA}<!$Scr_Ps::0>body`,
      ['Heading 1'],
      async (project, document) => {
        await insertParagraphs(project, document, 1, [{ style: 'Heading 1', text: 'two' }]);
      },
    );
    expect(out).toContain('# one\n# two\nbody');
  });

  it('closes and reopens a style around plain text put inside it', async () => {
    const list = `<$Scr_Ps::0>one${PARA}two${PARA}<!$Scr_Ps::0>after`;
    const out = await styled(list, ['Block Quote'], async (project, document) => {
      await insertParagraphs(project, document, 1, [{ text: 'plain' }]);
    });
    expect(out).toContain('> one\nplain\n> two');
  });

  it('joins a style that ended just before, instead of starting it again', async () => {
    const out = await styled(
      `<$Scr_Ps::0>one<!$Scr_Ps::0>${PARA}after`,
      ['Code Block'],
      async (project, document) => {
        await insertParagraphs(project, document, 1, [{ style: 'Code Block', text: 'two' }]);
      },
    );
    expect(out.match(/```/g)).toHaveLength(2);
  });

  it('lists a style the document has not used, for text and for paragraphs', async () => {
    const out = await styled(`hello there`, [], async (project, document) => {
      await replaceText(project, document, 0, 'there', [
        { text: 'a ' },
        { text: 'span', style: 'Code Span' },
      ]);
      expect(document.styleIds).toHaveLength(1);
    });
    expect(out).toContain('hello a `span`');
  });

  it('replaces across a character style, leaving nothing open', async () => {
    const out = await styled(
      `a <$Scr_Cs::0>b<!$Scr_Cs::0> c`,
      ['Code Span'],
      async (project, document) => {
        await replaceText(project, document, 0, 'a b c', 'plain');
        expect(document.paragraphs[0]?.content.map(({ kind }) => kind)).toEqual(['text']);
      },
    );
    expect(out).toContain('plain');
  });

  it('keeps a character style open past a replacement that starts inside it', async () => {
    const out = await styled(
      `<$Scr_Cs::0>one two<!$Scr_Cs::0> three`,
      ['Code Span'],
      async (project, document) => {
        await replaceText(project, document, 0, 'two three', 'end');
      },
    );
    expect(out).toContain('`one end`');
  });

  it('removes a heading whose markers run on, leaving what follows out of its style', async () => {
    const text = `<$Scr_H::1><$Scr_Ps::0>Title${PARA}<!$Scr_H::1><!$Scr_Ps::0>body${PARA}next`;
    const out = await styled(text, ['Heading 1'], (_, document) => {
      removeParagraphs(document, 0, 1);
      expect(document.paragraphs[0]?.content.map(({ kind }) => kind)).toEqual(['text']);
    });
    expect(out).toContain('body\nnext');
  });

  it('keeps a style open when the paragraph that opened it goes', async () => {
    const text = `<$Scr_Ps::0>one${PARA}two${PARA}<!$Scr_Ps::0>after`;
    const out = await styled(text, ['Block Quote'], (_, document) => {
      removeParagraphs(document, 0, 1);
    });
    expect(out).toContain('> two\nafter');
  });

  it('keeps a heading open when the paragraph that opened it goes', async () => {
    const text = `<$Scr_H::1>one${PARA}two<!$Scr_H::1>${PARA}after`;
    await styled(text, [], (_, document) => {
      removeParagraphs(document, 0, 1);
      expect(document.paragraphs[0]?.content[0]).toMatchObject({ source: '<$Scr_H::1>' });
    });
  });

  it('ends a heading when the paragraph that ended it goes', async () => {
    const text = `<$Scr_H::1>one${PARA}two<!$Scr_H::1>${PARA}after`;
    await styled(text, [], (_, document) => {
      removeParagraphs(document, 1, 1);
      expect(document.paragraphs[1]?.content[0]).toMatchObject({ source: '<!$Scr_H::1>' });
    });
  });

  it('joins a paragraph that holds nothing but markers', async () => {
    const text = `<$Scr_Ps::0>one${PARA}<!$Scr_Ps::0>`;
    await styled(text, ['Block Quote'], (_, document) => {
      removeParagraphs(document, 0, 1);
      expect(document.paragraphs[0]?.content).toEqual([]);
    });
  });

  it('removes every paragraph, or none', async () => {
    const out = await styled(`one`, [], (_, document) => {
      removeParagraphs(document, 0, 0);
      expect(document.paragraphs).toHaveLength(1);
      removeParagraphs(document, 0, 1);
      expect(document.paragraphs).toHaveLength(0);
    });
    expect(out).not.toContain('one');
  });

  it('takes no look from a style that has no sample', async () => {
    const fixture = fixtureFiles({ items: [{ id: 'A', title: 'A', text: `body` }] });
    await run(fixture, async (project, document) => {
      await insertParagraphs(project, document, 0, [{ style: 'Marked', text: 'x' }]);
      expect(document.paragraphs[0]?.format).toEqual({});
    });
  });

  it('takes no look from a paragraph that opens a style itself', async () => {
    const out = await styled(
      `plain${PARA}<$Scr_Ps::0>quote<!$Scr_Ps::0>`,
      ['Block Quote'],
      async (project, document) => {
        const quote = document.paragraphs[1]!;
        quote.format = { ...quote.format, leftIndent: 720 };
        await insertParagraphs(project, document, 2, [{ text: 'new' }]);
        expect(document.paragraphs[2]?.format.leftIndent).toBeUndefined();
      },
    );
    expect(out).toContain('new');
  });

  it('writes a new document with the RTF header macOS writes', async () => {
    const fixture = fixtureFiles({ items: [{ id: 'A', title: 'A' }] });
    await styledRun(fixture, async (project, document) => {
      await insertParagraphs(project, document, 0, [{ style: 'Heading 1', text: 'first' }]);
    });
    const written = await savedRtf(fixture);
    expect(written).toMatch(
      /^\{\\rtf1\\ansi\\ansicpg1252\\cocoartf\d+\n\\cocoatextscaling0\\cocoaplatform0\{\\fonttbl/,
    );
  });

  it('opens a new document as the project writes its own', async () => {
    const fixture = fixtureFiles({ items: [{ id: 'A', title: 'A' }] });
    await styledRun(fixture, async (project, document) => {
      const [style] = project.styles;
      style!.format = { ...style!.format, settings: { ...style!.format.settings, cocoartf: 1234 } };
      await insertParagraphs(project, document, 0, [{ text: 'first' }]);
    });
    const written = await savedRtf(fixture);
    expect(written).toContain('cocoartf1234');
  });

  it('adds to an empty document', async () => {
    const fixture = fixtureFiles({ items: [{ id: 'A', title: 'A' }] });
    const out = await styledRun(fixture, async (project, document) => {
      await insertParagraphs(project, document, 0, [{ text: 'first' }]);
    });
    expect(out).toContain('first');
  });
});

/** The markers each paragraph starts and ends with. */
function ends({ content }: { content: MarkupNode[] }) {
  const sources = content.flatMap((node) => ('source' in node ? [node.source] : []));
  return { sources, last: content.at(-1)?.kind };
}

describe('a style ending before a list', () => {
  it('ends a heading before its mark when a list item is added after it', async () => {
    await unsaved(async (project, document) => {
      withMarker(project, 'Bullet List', '{disc}');
      await insertParagraphs(project, document, 1, [
        { style: 'Heading 1', text: 'Title' },
        { style: 'Bullet List', text: 'item' },
      ]);
      const [, title, item] = document.paragraphs;
      expect(ends(title!).last).toBe('style');
      expect(ends(title!).sources).toContain('<!$Scr_H::1>');
      expect(ends(item!).sources).not.toContain('<!$Scr_H::1>');
    });
  });

  it('ends one list before its mark when another follows', async () => {
    await unsaved(async (project, document) => {
      withMarker(project, 'Bullet List', '{disc}');
      withMarker(project, 'Code Block', '{decimal}.');
      await insertParagraphs(project, document, 1, [
        { style: 'Bullet List', text: 'a' },
        { style: 'Code Block', text: 'b' },
      ]);
      const [, a, b] = document.paragraphs;
      expect(ends(a!).last).toBe('style');
      expect(ends(b!).sources.filter((source) => source.startsWith('<!'))).toHaveLength(1);
    });
  });

  it('ends a style before its mark when the text after it is a list item', async () => {
    await unsaved(async (project, document) => {
      withMarker(project, 'Bullet List', '{disc}');
      await insertParagraphs(project, document, 1, [{ style: 'Bullet List', text: 'item' }]);
      await insertParagraphs(project, document, 1, [{ style: 'Heading 1', text: 'Title' }]);
      const [, title, item] = document.paragraphs;
      expect(ends(title!).last).toBe('style');
      expect(ends(item!).sources.some((source) => source.startsWith('<!$Scr_H'))).toBe(false);
    });
  });

  it('writes a marker in the formatting of the paragraph it is in', async () => {
    await unsaved(async (project, document) => {
      withMarker(project, 'Bullet List', '{disc}');
      await insertParagraphs(project, document, 1, [{ style: 'Bullet List', text: 'item' }]);
      await insertParagraphs(project, document, 1, [{ style: 'Heading 1', text: 'Title' }]);
      const { content } = document.paragraphs[2]!;
      const [format] = content.flatMap((node) => (node.kind === 'text' ? [node.format] : []));
      const opening = content.find((node) => node.kind === 'style' && !node.closing);
      expect(opening).toMatchObject({ format });
    });
  });

  it('keeps what goes on open across a list item', async () => {
    await unsaved(async (project, document) => {
      withMarker(project, 'Bullet List', '{disc}');
      await insertParagraphs(project, document, 1, [
        { style: 'Bullet List', text: 'a' },
        { style: 'Bullet List', text: 'b' },
      ]);
      expect(ends(document.paragraphs[1]!).last).toBe('text');
    });
  });
});

/** A list item that starts with a link, then has a word in Code Span: `one two three`. */
const LINKED_ITEM = `${LIST}${listItem(1, 0, BULLET, `${link('https://example.com', 'one')} ${codeSpan(0, 'two')} three`)}`;

/** The look of each text of a paragraph, by its words. */
const looksOf = (nodes: readonly MarkupNode[]) =>
  nodes.flatMap((node) =>
    node.kind === 'text' ? [[node.text, node.format.font?.name, node.format.size]] : [],
  );

describe('text that leaves a style in a document with no plain paragraph', () => {
  it('takes the look of the paragraph text in no style, beside a link', async () => {
    await styled(LINKED_ITEM, ['Code Span'], (project, document) => {
      styleRange(project, document, 0, { start: 4, end: 7 }, undefined);
      expect(looksOf(document.paragraphs[0]!.content)).toContainEqual(['two', 'Helvetica', 12]);
    });
  });

  it('keeps the heading look where no text is in no style, in the document font', async () => {
    const text = `<$Scr_Ps::0>${codeSpan(1, 'word')}${PARA}<!$Scr_Ps::0>`;
    const fixture = fixtureFiles({
      items: [{ id: 'A', title: 'A', text, styles: [STYLES.heading, STYLES.codeSpan] }],
    });
    await styledRun(fixture, (project, document) => {
      styleRange(project, document, 0, { start: 0, end: 4 }, undefined);
      const { content } = document.paragraphs[0]!;
      expect(looksOf(content)).toEqual([['word', undefined, undefined]]);
      expect(content.at(-1)).toMatchObject({ format: { bold: true } });
    });
  });

  it('takes it for new words in place of words in a style too', async () => {
    await styled(LINKED_ITEM, ['Code Span'], async (project, document) => {
      styleRange(project, document, 0, { start: 4, end: 7 }, undefined);
      await replaceRange(project, document, 0, { start: 4, end: 7 }, [{ text: 'new' }]);
      expect(looksOf(document.paragraphs[0]!.content)).toContainEqual(['new', 'Helvetica', 12]);
    });
  });
});

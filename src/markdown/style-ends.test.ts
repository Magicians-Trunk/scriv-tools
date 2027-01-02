import { describe, expect, it } from 'vite-plus/test';
import { blank, fromFolder, modelOf } from '../../test/ingested-folder.ts';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import type { TextBlock } from './markdown-tree.ts';
import { readMarkdown } from './read-markdown.ts';
import { endedByStyles, styleEnds } from './style-ends.ts';
import { styleRoles } from './style-mapping.ts';

const { format, project } = await modelOf(await fromFolder({}), 'GitHub');
const roles = styleRoles(project);
/** The style of quotes of a new project. */
const QUOTE = 'Block Quote';
const ENDS = { lists: true, quotes: true };
const NONE = { lists: false, quotes: false };

/** The blocks of some Markdown, each that comes from a paragraph of `before` at its place. */
function ended(markdown: string, before: WrittenParagraph[] = [], ends = ENDS): TextBlock[] {
  const blocks = readMarkdown(markdown).flatMap((each) => (each.kind === 'text' ? [each] : []));
  const pairs = new Map(before.map((_, at) => [at, at]));
  return endedByStyles(blocks, before, pairs, ends, roles);
}

const lines = (blocks: readonly TextBlock[]) => blocks.map(({ linesAfter }) => linesAfter);
const spaced = (blocks: readonly TextBlock[]) => blocks.map((block) => block.spaced === true);

/** A paragraph in the style of quotes. */
const quoted = (text: string): WrittenParagraph => ({ style: QUOTE, text: [{ text }] });

/** An item of a list in the style of its kind. */
const item = (text: string, ordered: boolean): WrittenParagraph => ({
  list: { ordered, level: 0 },
  style: ordered ? roles.numbered! : roles.bullet!,
  text: [{ text }],
});

describe('styleEnds', () => {
  it('are both there in the format of a project from a folder', () => {
    expect(styleEnds(format, roles)).toEqual(ENDS);
  });

  it('are none in the format of a new project', async () => {
    const model = await modelOf(await blank({}), 'GitHub');
    expect(styleEnds(model.format, roles)).toEqual(NONE);
  });

  it('are none with no format, and where a format writes no lines for a space', () => {
    expect(styleEnds(undefined, roles)).toEqual(NONE);
    expect(styleEnds({ ...format, paragraphSpacing: false }, roles)).toEqual(NONE);
  });

  it('leave out quotes where the format gives their style a space', async () => {
    const { spacing } = (await modelOf(await blank({}), 'GitHub')).format.styles.get(QUOTE)!;
    const quote = { ...format.styles.get(QUOTE)!, ...(spacing && { spacing }) };
    const styles = new Map([...format.styles, [QUOTE, quote]]);
    expect(styleEnds({ ...format, styles }, roles)).toEqual({ lists: true, quotes: false });
  });
});

describe('endedByStyles', () => {
  it('gives the last paragraph of a new quote no space', () => {
    expect(lines(ended('> a\n>\n> b\n\nText.\n\n> c\n'))).toEqual([1, 0, undefined, 0]);
  });

  it('gives the space of an empty line to a paragraph that ends its quote no more', () => {
    expect(lines(ended('> a\n>\n> b\n', [quoted('a')]))).toEqual([1, 0]);
    expect(lines(ended('> a\n\nb\n', [quoted('a'), quoted('b')]))).toEqual([0, undefined]);
    expect(lines(ended('> a\n>\n> b\n', [quoted('a'), quoted('b')]))).toEqual([
      undefined,
      undefined,
    ]);
  });

  it('leaves a quote as it is in a list item, and one that is an alert', () => {
    expect(lines(ended('* a\n\n  > b\n'))).not.toContain(0);
    const alert: TextBlock = { kind: 'text', shape: { kind: 'quote', alert: 'NOTE' }, atoms: [] };
    expect(endedByStyles([alert], [], new Map(), ENDS, roles)).toEqual([alert]);
  });

  it('leaves a quote as it is that was there, or where its style ends no text', () => {
    expect(lines(ended('> a\n', [{ style: QUOTE, text: [{ text: 'a' }] }]))).toEqual([undefined]);
    expect(lines(ended('> a\n', [], NONE))).toEqual([undefined]);
  });

  it('gives no style to each item of a list that changed, where a style would part it', () => {
    expect(spaced(ended('* a\n1. b\n', [item('a', false), item('b', false)]))).toEqual([
      true,
      true,
    ]);
    expect(spaced(ended('* a\n1. b\n', [item('a', false), item('b', true)]))).toEqual([
      false,
      false,
    ]);
    expect(spaced(ended('* a\n1. b\n', [], NONE))).toEqual([false, false]);
  });
});

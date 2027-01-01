import { describe, expect, it } from 'vite-plus/test';
import {
  codeSpan,
  footnote,
  LIST,
  link,
  listItem,
  PARA,
  rtfDocument,
} from '../../test/rtf-builder.ts';
import { readDocumentText } from '../document/document.ts';
import type { BinderItem } from '../binder/binder-item.ts';
import { memoryFiles } from '../project/memory-files.ts';
import { openAt } from './edit-markers.ts';
import { PlainLooks } from '../rtf/plain-look.ts';
import { bodyLook, directLook, resetLook } from './paragraph-look.ts';

const ITEM: BinderItem = {
  id: 'item',
  type: 'Text',
  created: '2026-01-01 00:00:00 +0000',
  modified: '2026-01-01 00:00:00 +0000',
  keywords: [],
  bookmarks: [],
  children: [],
};
const project = { styles: [], files: memoryFiles(), binder: [ITEM], dir: '/none.scriv' };
const HELVETICA = { name: 'Helvetica', family: 'swiss', charset: 0 };
const MENLO = { name: 'Menlo-Regular', family: 'nil', charset: 0 };
const ARIAL = { name: 'ArialMT', family: 'swiss', charset: 0 };

/** The text formats of a document's paragraph. */
const formatsIn = (document: ReturnType<typeof readDocumentText>, at: number) =>
  document.paragraphs[at]!.content.flatMap((node) => (node.kind === 'text' ? [node.format] : []));

describe('directLook', () => {
  it('reads a link’s text, but not a character style’s or a note’s', async () => {
    const document = readDocumentText(
      rtfDocument(
        `Body${PARA}${codeSpan(0, 'code')}\n\\f1 ${link('https://example.com', 'linked')}${footnote('note')}${PARA}`,
      ),
      ['A56CAB97-8EEE-412D-ADA0-67BC5DF80823'],
    );
    const body = await bodyLook(new PlainLooks(project, { text: async () => document }), 'item');
    expect(body).toMatchObject({ font: HELVETICA, size: 12 });
    expect(directLook(project, document, 0, body, openAt(document, 0))).toBeUndefined();
    expect(directLook(project, document, 1, body, openAt(document, 1))).toEqual({
      font: 'Menlo-Regular',
      size: 12,
    });
  });

  it('takes what a run does not set from the look it should be in', () => {
    const body = { font: HELVETICA, size: 12 };
    const sized = readDocumentText('{\\rtf1\\ansi \\fs22 small}');
    expect(directLook(project, sized, 0, body, openAt(sized, 0))).toEqual({
      font: 'Helvetica',
      size: 11,
    });
    const faced = readDocumentText('{\\rtf1\\ansi{\\fonttbl\\f0\\fnil Menlo-Regular;}\\f0 code}');
    expect(directLook(project, faced, 0, body, openAt(faced, 0))).toEqual({
      font: 'Menlo-Regular',
      size: 12,
    });
  });

  it('counts no emoji, which macOS puts in AppleColorEmoji', () => {
    const body = { font: HELVETICA, size: 12 };
    const emoji = readDocumentText(
      '{\\rtf1\\ansi{\\fonttbl\\f0\\fswiss Helvetica;\\f1\\fnil AppleColorEmoji;}\\f0\\fs24 smile \\f1 \\uc0\\u9786 }',
    );
    expect(directLook(project, emoji, 0, body, openAt(emoji, 0))).toBeUndefined();
  });

  // Scrivener can write a marker after a `\\plain` with no font word.
  it('counts text with no font as text in the first font of the document', () => {
    const body = { font: ARIAL, size: 12 };
    const document = readDocumentText(
      '{\\rtf1\\ansi{\\fonttbl\\f0\\fswiss Helvetica;\\f1\\fswiss ArialMT;}\\f1\\fs24 one \\plain \\fs24 two}',
    );
    const look = directLook(project, document, 0, body, openAt(document, 0));
    expect(look).toEqual({ font: 'Helvetica', size: 12 });
    resetLook(project, document, 0, { format: {}, character: body });
    expect(formatsIn(document, 0).map(({ font }) => font)).toEqual([ARIAL, ARIAL]);
    expect(directLook(project, document, 0, body, openAt(document, 0))).toBeUndefined();
  });

  it('goes by `\\deff` for text with no font, whatever number its font has in the table', () => {
    const body = { font: ARIAL, size: 12 };
    const table = '{\\fonttbl\\f3\\fswiss Helvetica;\\f7\\fswiss ArialMT;}';
    const look = (header: string) => {
      const document = readDocumentText(`{\\rtf1\\ansi${header}${table}\\fs24 text}`);
      return directLook(project, document, 0, body, openAt(document, 0));
    };
    expect(look('\\deff7')).toBeUndefined();
    expect(look('\\deff3')).toEqual({ font: 'Helvetica', size: 12 });
    expect(look('\\deff9')).toEqual({ font: 'Helvetica', size: 12 });
  });

  it('counts text with no size as 12 points', () => {
    const body = { font: ARIAL, size: 15 };
    const document = readDocumentText(
      '{\\rtf1\\ansi{\\fonttbl\\f0\\fswiss ArialMT;}\\f0\\fs30 one \\plain \\f0 two}',
    );
    const look = directLook(project, document, 0, body, openAt(document, 0));
    expect(look).toEqual({ font: 'ArialMT', size: 12 });
    resetLook(project, document, 0, { format: {}, character: body });
    expect(formatsIn(document, 0).map(({ size }) => size)).toEqual([15, 15]);
  });

  it('is none with no look of the body to compare with', () => {
    const document = readDocumentText('{\\rtf1\\ansi \\fs22 small}');
    expect(directLook(project, document, 0, {}, openAt(document, 0))).toBeUndefined();
  });
});

describe('bodyLook', () => {
  it('is none in a project with no plain text', async () => {
    const document = readDocumentText(rtfDocument(`${LIST}${listItem(1, 0, '•', 'Item')}`));
    expect(await bodyLook(new PlainLooks(project, { text: async () => document }), 'item')).toEqual(
      {},
    );
  });
});

describe('resetLook', () => {
  it('takes the body from the plain look given, in a document with no plain text', () => {
    const document = readDocumentText(rtfDocument(`${LIST}${listItem(1, 0, '•', 'Item')}`));
    const plain = { format: {}, character: { font: MENLO, size: 11 } };
    resetLook(project, document, 0, plain);
    expect(formatsIn(document, 0).at(-1)).toMatchObject({ font: MENLO, size: 11 });
  });

  it('leaves the paragraph mark in its own look, and an emoji in AppleColorEmoji', () => {
    const plain = { format: {}, character: { font: ARIAL, size: 11 } };
    const document = readDocumentText(rtfDocument(`\\fs30 big${PARA}`));
    const mark = structuredClone(document.paragraphs[0]!.end.format);
    resetLook(project, document, 0, plain);
    expect(formatsIn(document, 0)).toEqual([expect.objectContaining({ font: ARIAL, size: 11 })]);
    expect(document.paragraphs[0]!.end.format).toEqual(mark);
    const emoji = readDocumentText(
      '{\\rtf1\\ansi{\\fonttbl\\f0\\fswiss Helvetica;\\f1\\fnil AppleColorEmoji;}\\f0\\fs30 big \\f1 \\uc0\\u9786 }',
    );
    resetLook(project, emoji, 0, plain);
    expect(formatsIn(emoji, 0).map(({ font }) => font?.name)).toEqual([
      'ArialMT',
      'AppleColorEmoji',
    ]);
    expect(emoji.paragraphs[0]!.end.format.font?.name).toBe('AppleColorEmoji');
  });

  it('changes nothing with no look of the body to put the text in', () => {
    const document = readDocumentText(rtfDocument(`${LIST}${listItem(1, 0, '•', 'Item')}`));
    const before = structuredClone(document.paragraphs);
    resetLook(project, document, 0);
    expect(document.paragraphs).toEqual(before);
  });
});

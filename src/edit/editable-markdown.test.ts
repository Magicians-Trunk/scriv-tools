import { describe, expect, it } from 'vite-plus/test';
import { findItem, indexBinder } from '../project/project.ts';
import { STYLES } from '../../test/fixture.ts';
import { annotation, LINE, listItem, PARA } from '../../test/rtf-builder.ts';
import { readParagraphs } from './edit-pieces.ts';
import { typedForms } from '../../test/typed-forms.ts';
import {
  read,
  formsOf,
  atEnd,
  made,
  save,
  changed,
  A,
  bullet,
  reread,
} from '../../test/editable-project.ts';

describe('Markdown edits', () => {
  it('makes nothing of no change', async () => {
    expect(await changed([A('one')], (text) => text)).toContain('one');
  });

  it('changes text, leaving formatting the Markdown does not show', async () => {
    const bold = `{\\b heavy}`;
    const { dir, files, model } = await read([A(`a ${bold} b`)]);
    const forms = await formsOf(model);
    await save(model, made(await forms.markdownEdits(forms.markdown.replace(' b', ' c'))));
    const [, heavy] = (await (await reread(dir, files)).documents.promises.text('A')).paragraphs[0]!
      .content;
    expect(heavy).toMatchObject({ text: 'heavy', format: { bold: true } });
  });

  it('reads character styles in new text', async () => {
    const out = await changed([A('one two')], (text) => text.replace('two', '`two` three'));
    expect(out).toContain('one `two` three');
  });

  it('adds at the very start or end of a paragraph, or to an empty one', async () => {
    expect(await changed([A('one')], (text) => text.replace('one', 'zero one'))).toContain(
      'zero one',
    );
    expect(await changed([A('one')], (text) => text.replace('one', 'one more'))).toContain(
      'one more',
    );
    const empty = `one${PARA}${PARA}two`;
    expect(await changed([A(empty)], (text) => text.replace('one\n\n', 'one\nfilled\n'))).toContain(
      'filled',
    );
  });

  it('adds lines after the line before, in the style their role gives them', async () => {
    const out = await changed([A(`one${PARA}two`)], (text) =>
      text.replace('one\n', 'one\n\n# Title\n\n> said\n'),
    );
    expect(out).toContain('one\n# Title\n> said\ntwo');
  });

  it('adds a line above the first paragraph, under the title', async () => {
    const out = await changed([A('one')], (text) => text.replace('one', 'zero\n\none'));
    expect(out).toContain('zero\none');
  });

  it('adds no empty paragraph around what it adds, whatever the format does with spacing', async () => {
    const list = await changed([A('one')], (text) =>
      text.replace('one', 'one\n\n* a\n* b\n\n1. c'),
    );
    expect(list).toContain('one\n\n* a\n* b\n1. c');
    const empty = `one${PARA}${PARA}two`;
    // Markdown cannot show where an empty paragraph is, so the one there stays on either side.
    expect(await changed([A(empty)], (text) => text.replace('one\n', 'one\n\nmore\n'))).toMatch(
      /one\n(\nmore\n|more\n\n)two/,
    );
  });

  it('removes lines', async () => {
    const out = await changed([A(`one${PARA}two${PARA}three`)], (text) =>
      text.replace('two\n\n', ''),
    );
    expect(out).toContain('one\nthree');
  });

  it('changes a paragraph style by its mark, its text left alone', async () => {
    const text = `<$Scr_Ps::0>Title<!$Scr_Ps::0>${PARA}<$Scr_Ps::1>said<!$Scr_Ps::1>${PARA}body`;
    const out = await changed([A(text, [STYLES.heading, STYLES.blockQuote])], (markdown) =>
      markdown.replace('# Title', 'Title').replace('> said', '# said'),
    );
    expect(out).toContain('Title\n# said\nbody');
  });

  it('rewrites a paragraph whose mark and text both change', async () => {
    const text = `<$Scr_H::1><$Scr_Ps::0>Title${PARA}<!$Scr_H::1><!$Scr_Ps::0>body`;
    const out = await changed([A(text, [STYLES.heading])], (markdown) =>
      markdown.replace('# Title', 'Other'),
    );
    expect(out).toContain('Other\nbody');
  });

  it('follows a paragraph over more than one line', async () => {
    const item = listItem(1, 0, '•', `one${LINE}two`);
    const out = await changed([A(`${item}${PARA}after`)], (text) => text.replace('two', 'second'));
    expect(out).toContain('* one\n\n\tsecond');
  });

  it('makes two changes in one paragraph over more than one line', async () => {
    const item = listItem(1, 0, '•', `one${LINE}two`);
    const out = await changed([A(`${item}${PARA}after`)], (text) =>
      text.replace('one', 'first').replace('two', 'second'),
    );
    expect(out).toContain('* first\n\n\tsecond');
  });

  it('takes empty lines between changed paragraphs as nothing', async () => {
    const out = await changed([A(`one${PARA}two`)], (text) =>
      text.replace('one\n\ntwo', 'one more\n\n\n\ntwo more'),
    );
    expect(out).toContain('one more\ntwo more');
  });

  it('adds lines between two documents to the document before', async () => {
    const { model } = await read([A('one'), { id: 'B', title: 'B', text: 'two' }]);
    const forms = await formsOf(model, ['A', 'B']);
    expect(
      made(await forms.markdownEdits(forms.markdown.replace('one', 'one\n\nnew'))),
    ).toMatchObject([{ item: 'A', edit: { kind: 'insert', at: 1 } }]);
  });

  it('adds lines under a title with no text to that document', async () => {
    const items = [{ id: 'A', title: 'Empty' }];
    const { model } = await read(items);
    const forms = await formsOf(model);
    const edits = made(await forms.markdownEdits(atEnd(forms.markdown, 'new')));
    expect(edits).toMatchObject([{ item: 'A', edit: { kind: 'insert', at: 0 } }]);
  });

  it('reads a list from its paragraphs, with or without a list style', async () => {
    const items = [A(`${listItem(1, 0, '•', 'plain list')}${PARA}after`)];
    const { model } = await read(items);
    const forms = await formsOf(model);
    expect(forms.structured[0]?.paragraphs[0]?.list).toEqual({ ordered: false, level: 0 });
    expect(forms.markdown).toContain('* plain list');
  });

  it('adds lists and nesting from Markdown, in a project with no list style', async () => {
    const out = await changed([A('one')], (text) =>
      text.replace('one', 'one\n\n* a\n  * b\n* c\n\n1. d\n'),
    );
    expect(out).toContain('* a\n    * b\n* c');
    expect(out).toContain('1. d');
  });

  it('moves a list item to another level, and out of the list', async () => {
    const source = `${bullet('a')}${bullet('b')}${bullet('c')}after`;
    const out = await changed([A(source)], (text) =>
      text.replace('* b', '  * b').replace('* c\n', '\nc\n'),
    );
    expect(out).toContain('* a\n    * b');
    expect(out).toContain('c\nafter');
  });

  it('adds an annotation and Preserve Formatting', async () => {
    const { dir, files, model } = await read([A('one')]);
    const forms = await formsOf(model);
    const notes =
      'one ![aside](scrivener:annotation) ![*kept*](scrivener:preserved) ![](scrivener:preserved)';
    await save(model, made(await forms.markdownEdits(forms.markdown.replace('one', notes))));
    const after = await reread(dir, files);
    expect(
      readParagraphs(after.project, await after.documents.promises.text('A'))[0]?.text,
    ).toEqual([
      { text: 'one ' },
      { text: 'aside', note: 'annotation' },
      { text: ' ' },
      { text: 'kept', note: 'preserved' },
      { text: ' ' },
      { text: '', note: 'preserved' },
    ]);
  });

  describe("a note's place in Markdown", () => {
    const PLACE = '![note](scrivener:note)';

    it('refuses one written where there is no note to hold', async () => {
      expect(
        await placeRefusal((markdown) => markdown.replace('three', `three ${PLACE}`)),
      ).toContain(
        'Markdown can add only a footnote, picture, ![text](scrivener:annotation) or ![text](scrivener:preserved).',
      );
    });

    it('refuses one taken out, alone or with its paragraph', async () => {
      const hidden = "The change removes a footnote or annotation that Markdown doesn't show.";
      expect(await placeRefusal((markdown) => markdown.replace(PLACE, ''))).toBe(hidden);
      expect(await placeRefusal((markdown) => markdown.replace(`one${PLACE} two\n\n`, ''))).toBe(
        hidden,
      );
    });

    const KEPT = [{ text: 'first' }, { text: 'aside', note: 'annotation' }, { text: ' second' }];
    const OTHER = [{ text: 'other words' }];
    const NOTED = `one${annotation('aside')} two`;
    const SHOWN = `one${PLACE} two`;
    it.each([
      ['added before it', NOTED, SHOWN, `other words\n\nfirst${PLACE} second`, [OTHER, KEPT]],
      ['added after it', NOTED, SHOWN, `first${PLACE} second\n\nother words`, [KEPT, OTHER]],
      [
        'taken out before it',
        `other words${PARA}${NOTED}`,
        `other words\n\n${SHOWN}`,
        `first${PLACE} second`,
        [KEPT],
      ],
    ])(
      'keeps it in its paragraph when one is %s and its words change',
      async (_, was, shown, now, texts) => {
        const { dir, files, model } = await read([A(was)]);
        const forms = await formsOf(model);
        const edits = made(await forms.markdownEdits(forms.markdown.replace(shown, now)));
        // The note stays the one it was: no edit takes it out to make it again.
        expect(edits.map(({ edit }) => edit.kind)).not.toContain('inlines');
        await save(model, edits);
        const after = await reread(dir, files);
        const paragraphs = readParagraphs(after.project, await after.documents.promises.text('A'));
        expect(paragraphs.map(({ text }) => text)).toEqual(texts);
      },
    );
  });

  it('adds before the first paragraph of a part of a document', async () => {
    const { model } = await read([A(`one${PARA}two`)]);
    const items = [findItem(indexBinder(model.project.binder), 'A')];
    const forms = await typedForms(model, items, [{ item: items[0]!, first: 1, count: 1 }]);
    expect(
      made(await forms.markdownEdits(forms.markdown.replace('two', 'new\n\ntwo'))),
    ).toMatchObject([{ item: 'A', edit: { kind: 'insert', at: 1 } }]);
  });

  it('adds pieces beside others, with what Markdown can say of them', async () => {
    const out = await changed([A('one two')], (text) =>
      text.replace('one two', 'one **loud** [here](https://b.example) two'),
    );
    expect(out).toContain('loud');
    const start = await changed([A('`one`')], (text) => text);
    expect(start).toContain('`one`');
  });

  it('changes a line of a code block, and adds one', async () => {
    const code = `<$Scr_Ps::0>one${PARA}two${PARA}<!$Scr_Ps::0>after`;
    const out = await changed([A(code, [STYLES.codeBlock])], (text) =>
      text.replace('two', 'second\nthird'),
    );
    expect(out).toContain('one\n\tsecond\n\tthird');
  });

  it('adds italics, and a piece where there was none', async () => {
    const out = await changed([A('one')], (text) => text.replace('one', 'one *slant*'));
    expect(out).toContain('slant');
    const span = `a<$Scr_Cs::0>c<!$Scr_Cs::0>`;
    const between = await changed([A(span, [STYLES.codeSpan])], (text) =>
      text.replace('a`c`', 'a**b**`c`'),
    );
    expect(between).toContain('ab`c`');
  });

  it('takes a code span off, leaving the text around it as it was', async () => {
    const span = `<$Scr_Cs::0>one<!$Scr_Cs::0> two`;
    const out = await changed([A(span, [STYLES.codeSpan])], (text) => text.replace('`one`', 'one'));
    expect(out).toContain('one two');
    expect(out).not.toContain('`');
  });

  it('keeps a line break at the start or end of a list item', async () => {
    const lead = listItem(1, 0, '•', `${LINE}one`);
    expect(
      await changed([A(`${lead}${PARA}after`)], (text) => text.replace('one', 'first')),
    ).toContain('first');
    const trail = listItem(1, 0, '•', `one${LINE}`);
    expect(
      await changed([A(`${trail}${PARA}after`)], (text) => text.replace('one', 'first')),
    ).toContain('first');
  });

  it('removes a whole piece', async () => {
    const text = `a <$Scr_Cs::0>b<!$Scr_Cs::0> c`;
    expect(
      await changed([A(text, [STYLES.codeSpan])], (markdown) => markdown.replace('`b`', '')),
    ).toContain('a  c');
  });
});

/** Why item A's Markdown is refused, when item B's change beside it is still made. */
async function placeRefusal(change: (markdown: string) => string) {
  const other = { id: 'B', title: 'B', text: 'four' };
  const { model } = await read([A(`one${annotation('aside')} two${PARA}three`), other]);
  const forms = await formsOf(model, ['A', 'B']);
  const markdown = change(forms.markdown.replace('four', 'five'));
  const { edits, problems, refused } = await forms.markdownEdits(markdown);
  expect(problems).toEqual([]);
  expect(edits.map(({ item }) => item)).toEqual(['B']);
  expect(refused.map(({ item }) => item)).toEqual(['A']);
  return refused[0]?.reason;
}

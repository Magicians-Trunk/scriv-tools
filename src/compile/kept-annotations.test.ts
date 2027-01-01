import { describe, expect, it } from 'vite-plus/test';
import { changedBack, bareSections } from '../../test/changed-back.ts';
import { compile } from '../../test/compile-project.ts';
import { annotation, link, listItem, PARA, table } from '../../test/rtf-builder.ts';
import type { CompileXml } from './compile-xml.ts';
import type { ProjectOptions } from './project-options.ts';
import { settingLabel } from './register/setting-stop.ts';
import type { Scrformat } from './scrformat.ts';

/** Keeps annotations and comments. */
function keepAll(options: ProjectOptions) {
  options.removeAnnotations = false;
  options.removeComments = false;
}

/** A format with markers around annotations, or that writes them in HTML. */
const annotated = (convertToHtml: boolean) => (format: Scrformat) => {
  bareSections(format);
  format.footnotesAndComments = {
    ...format.footnotesAndComments,
    comments: { annotationPrefix: '{>>', annotationSuffix: '<<}', convertToHtml },
  };
};

/** A format with a template for comments. */
function templated(format: Scrformat) {
  annotated(false)(format);
  format.footnotesAndComments!.comments!.commentFormat = {
    use: true,
    template: '(<$cmt>) <$lnk>',
  };
}

/** The same format, with its annotations in HTML. */
function templatedInHtml(format: Scrformat) {
  templated(format);
  format.footnotesAndComments!.comments!.convertToHtml = true;
}

/** The compiled text of a document, with its annotations between markers or in HTML. */
const compiled = async (text: string, isHtml = false, comment?: { id: string; text: string }) =>
  await compile({
    items: [{ id: 'A', title: 'A', text, ...(comment ? { comment } : {}) }],
    format: annotated(isHtml),
    compile: ({ projectSettings }: CompileXml) => keepAll(projectSettings.options),
  });

/** An annotation in HTML opens with this, after the name of its element. */
const LOOK = 'class="annotation" style="color:#FF0000"';

describe('an annotation that the compile keeps', () => {
  it('stays in its own paragraphs, between the markers', async () => {
    const text = `Before ${annotation(`one${PARA}two${PARA}three`)} after${annotation(`x${PARA}y`)}`;
    expect(await compiled(text)).toBe('Before {>>one\ntwo\nthree<<} after{>>x\ny<<}');
  });

  it('is a span inside a line, a list item or a cell, and a block on its own', async () => {
    const note = annotation('note');
    expect(await compiled(`a ${note} b`, true)).toBe(`a <span ${LOOK}>note</span> b`);
    expect(await compiled(`a${PARA}${note}${PARA}b`, true)).toBe(
      `a\n\n<div ${LOOK}>\n\nnote\n\n</div>\n\nb`,
    );
    expect(await compiled(listItem(1, 0, '•', note), true)).toContain(
      `* <span ${LOOK}>note</span>`,
    );
    expect(await compiled(table([[{ text: note }]]), true)).toContain(`<span ${LOOK}>note</span>`);
  });

  it('takes a part of its colour that it does not name as none', async () => {
    const red = String.raw`a \{\\Scrv_annot \\color=\{\\R=1.0\} \\text=note\\end_Scrv_annot\}`;
    expect(await compiled(red, true)).toBe(`a <span ${LOOK}>note</span>`);
  });

  it('is one paragraph in HTML, where it runs across paragraphs beside other text', async () => {
    const across = annotation(`one${PARA}two`);
    expect(await compiled(`a ${across} b`, true)).toBe(`a <span ${LOOK}>one<br/>two</span> b`);
    expect(await compiled(`${across} b`, true)).toBe(`<span ${LOOK}>one<br/>two</span> b`);
  });

  it('keeps its place in HTML where text beside it changes across its paragraphs', async () => {
    const text = `Before ${annotation(`one${PARA}two`)} after${PARA}${PARA}last`;
    const back = await changedBack({ text }, ['last', 'later'], keepAll, {
      format: annotated(true),
    });
    expect(back.reasons).toEqual([]);
    expect(back.paragraphs.at(-1)!.text).toEqual([{ text: 'later' }]);
  });

  it('is one block in HTML, where it is all of its paragraphs', async () => {
    expect(await compiled(`a${PARA}${annotation(`one${PARA}two`)}${PARA}b`, true)).toBe(
      `a\n\n<div ${LOOK}>\n\none\ntwo\n\n</div>\n\nb`,
    );
  });

  it.each([
    [
      'in HTML, to where another one starts that goes on',
      `a ${annotation(`one${PARA}two`)} b ${annotation(`three${PARA}four`)}`,
      true,
    ],
    [
      'with no end',
      String.raw`a \{\\Scrv_annot \\color=\{\\R=1.0\\G=0.0\\B=0.0\} \\text=one`,
      false,
    ],
    [
      'around a table',
      `a \\{\\\\Scrv_annot \\\\text=one${PARA}${table([[{ text: 'b' }]])}\\pard two\\\\end_Scrv_annot\\}`,
      false,
    ],
    ['into a table', `a \\{\\\\Scrv_annot \\\\text=one${PARA}${table([[{ text: 'b' }]])}`, false],
  ])('stops where it runs across paragraphs %s', async (_, text, isHtml) => {
    await expect(compiled(text, isHtml)).rejects.toThrow(
      settingLabel('text-to-markdown/annotations'),
    );
  });

  it('stays in place where text beside it changes', async () => {
    const text = `Before ${annotation(`one${PARA}two`)} after${PARA}${PARA}last`;
    const fixture = { format: annotated(false) };
    const back = await changedBack({ text }, ['after', 'later'], keepAll, fixture);
    expect(back.reasons).toEqual([]);
    expect(back.paragraphs.map((each) => each.text.map((piece) => piece.text).join(''))).toEqual([
      'Before one',
      'two later',
      '',
      'last',
    ]);
    const html = { format: annotated(true) };
    const block = `Before${PARA}${annotation('note')}${PARA}after`;
    const beside = await changedBack({ text: block }, ['after', 'later'], keepAll, html);
    expect(beside.reasons).toEqual([]);
    expect(beside.paragraphs.at(-1)!.text).toEqual([{ text: 'later' }]);
  });
});

describe('an annotation across paragraphs in HTML', () => {
  it('stays in place where text beside its block changes', async () => {
    const text = `Before${PARA}${annotation(`one${PARA}two`)}${PARA}after`;
    const fixture = { format: annotated(true) };
    const back = await changedBack({ text }, ['after', 'later'], keepAll, fixture);
    expect(back.reasons).toEqual([]);
    expect(back.paragraphs.map((each) => each.text.map((piece) => piece.text).join(''))).toEqual([
      'Before',
      'one',
      'two',
      'later',
    ]);
  });
});

describe('the words of an annotation in HTML', () => {
  it.each([
    ['in one paragraph', annotation('one')],
    ['across paragraphs', annotation(`one${PARA}two`)],
  ])('do not change in the compiled text, %s', async (_, note) => {
    const fixture = { format: annotated(true) };
    const text = `Before${PARA}${note}${PARA}after`;
    const back = await changedBack({ text }, ['one', 'other'], keepAll, fixture);
    expect(back.reasons).toEqual([
      { reason: 'refused', why: expect.stringContaining('beside an annotation or a comment') },
    ]);
  });
});

describe('a comment that the compile keeps', () => {
  const comment = { id: 'C', text: 'remark' };
  const text = `a ${link('scrivcmt://C', 'word')} b`;

  it('goes between the markers of annotations, with no format for comments', async () => {
    expect(await compiled(text, false, comment)).toBe('a word {>>remark<<} b');
  });

  it('comes back beside a change', async () => {
    const back = await changedBack({ text, comment }, ['a word', 'one word'], keepAll, {
      format: annotated(false),
    });
    expect(back.reasons).toEqual([]);
    expect(back.paragraphs[0]!.text.map((piece) => piece.text).join('')).toBe('one word b');
  });

  it('stays a comment beside a change, in the template of a format too', async () => {
    const back = await changedBack({ text, comment }, ['a (', 'one ('], keepAll, {
      format: templated,
    });
    expect(back.compiled).toBe('a (remark) word b');
    expect(back.reasons).toEqual([]);
    expect(back.paragraphs[0]!.text).toEqual([
      { text: 'one ' },
      { text: 'word', link: { kind: 'comment', id: 'C' } },
      { text: ' b' },
    ]);
  });

  it.each([
    ['its words change', text, 'remark', 'other'],
    ['other text says the same', `${text} \\{>>remark<<\\}`, 'a word', 'one word'],
  ])('says why a change does not come back where %s', async (_, held, was, now) => {
    const back = await changedBack({ text: held, comment }, [was, now], keepAll, {
      format: annotated(false),
    });
    expect(back.reasons).toEqual([
      { reason: 'refused', why: expect.stringContaining('beside an annotation or a comment') },
    ]);
  });

  it('takes the template of the format in HTML too', async () => {
    const written = await compile({
      items: [{ id: 'A', title: 'A', text, comment }],
      format: templatedInHtml,
      compile: ({ projectSettings }: CompileXml) => keepAll(projectSettings.options),
    });
    expect(written).toBe('a (remark) word b');
  });

  it('stops in HTML with no template, which no sample shows', async () => {
    await expect(compiled(text, true, comment)).rejects.toThrow(
      settingLabel('footnotes-comments/html-annotations'),
    );
  });

  it('comes back beside a link to an address', async () => {
    const linked = `${text} ${link('https://x.test', 'site')}`;
    const back = await changedBack({ text: linked, comment }, ['a word', 'one word'], keepAll, {
      format: annotated(false),
    });
    expect(back.reasons).toEqual([]);
    expect(back.paragraphs[0]!.text.map((piece) => piece.text).join('')).toBe('one word b site');
  });
});

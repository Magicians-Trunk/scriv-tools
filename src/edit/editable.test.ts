import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles, STYLES } from '../../test/fixture.ts';
import { PARA } from '../../test/rtf-builder.ts';
import { insertParagraphs, removeParagraphs } from './edit.ts';
import { readForEditing } from './editable.ts';
import { findItem, indexBinder, openInMemory } from '../project/project.ts';
import { typedForms } from '../../test/typed-forms.ts';
import {
  read,
  formsOf,
  atEnd,
  made,
  A,
  bullet,
  fontAdded,
  restructured,
} from '../../test/editable-project.ts';

describe('the forms items are read in', () => {
  it('gives each item in both forms', async () => {
    const { model } = await read([A(`one <$Scr_Cs::0>two<!$Scr_Cs::0>`, [STYLES.codeSpan])]);
    const { structured, markdown } = await formsOf(model);
    expect(markdown).toContain('one `two`');
    expect(structured).toMatchObject([
      {
        item: 'A',
        title: 'A',
        paragraphs: [{ text: [{ text: 'one ' }, { text: 'two', style: 'Code Span' }] }],
      },
    ]);
  });

  it('takes in the items under an item, and sets apart items that are not neighbours', async () => {
    const { model } = await read([
      { id: 'F', title: 'F', type: 'Folder', children: [A('in the folder')] },
      { id: 'M', title: 'M', text: 'skipped' },
      { id: 'Z', title: 'Z', text: 'last' },
    ]);
    const { structured, markdown } = await formsOf(model, ['F', 'Z']);
    expect(structured.map(({ item }) => item)).toEqual(['F', 'A', 'Z']);
    expect(markdown).toContain('in the folder');
    expect(markdown).toContain('last');
    expect(markdown).not.toContain('skipped');
  });

  it('shows an item the compile leaves out in its own words, in both forms', async () => {
    const { model } = await read([{ ...A('hidden'), include: false }]);
    const { structured, markdown } = await formsOf(model);
    expect(structured[0]?.paragraphs).toHaveLength(1);
    expect(markdown).toContain('hidden');
  });
});

describe('style names', () => {
  it('mean nothing to a heading, which its sample says: renamed, the Markdown and the edits are the same', async () => {
    const items = [A(`<$Scr_Ps::0>Title<!$Scr_Ps::0>${PARA}body`, [STYLES.heading])];
    const { model } = await read(items);
    const before = (await formsOf(model)).markdown;
    const names = new Map(model.project.styles.map(({ name }, index) => [name, `Zq${index}`]));
    for (const style of model.project.styles) {
      style.name = names.get(style.name)!;
    }
    const forms = await formsOf(model);
    expect(forms.markdown).toBe(before);
    const edits = made(await forms.markdownEdits(atEnd(forms.markdown, '# New')));
    expect(edits).toMatchObject([{ edit: { paragraphs: [{ style: names.get('Heading 1') }] } }]);
  });
});

describe('a heading as Scrivener writes it', () => {
  /** Keep-with-next and heading tags first, then the style, closed in the next paragraph. */
  const HEADING = `<$ScrKeepWithNext><$Scr_H::1><$Scr_Ps::0>Title${PARA}<!$Scr_H::1><!$Scr_Ps::0>`;

  it('reads as being in its style, and the text after it as not', async () => {
    const { model } = await read([A(`${HEADING}body`, [STYLES.heading])]);
    const [title, body] = (await formsOf(model)).structured[0]!.paragraphs;
    expect(title?.style).toBe('Heading 1');
    expect(body?.style).toBeUndefined();
  });

  it('gives plain text the look of the body, not of a heading', async () => {
    const near = { id: 'N', title: 'N', text: `${HEADING}\\fs30 body`, styles: [STYLES.heading] };
    const headingOnly = { id: 'H', title: 'H', text: HEADING, styles: [STYLES.heading] };
    expect(await fontAdded([headingOnly, near])).toMatchObject({ format: { size: 15 } });
  });

  it('keeps keep-with-next when the markers around it change', async () => {
    const second = `<$ScrKeepWithNext><$Scr_H::1><$Scr_Ps::0>Next${PARA}<!$Scr_H::1><!$Scr_Ps::0>`;
    const { model } = await read([A(`one${PARA}${second}body`, [STYLES.heading])]);
    const document = await model.documents.promises.text('A');
    await insertParagraphs(model.project, document, 1, [{ style: 'Block Quote', text: 'said' }]);
    removeParagraphs(document, 0, 1);
    const tags = document.paragraphs.flatMap(({ content }) =>
      content.flatMap((node) => (node.kind === 'tag' ? [node.source] : [])),
    );
    expect(tags).toContain('<$ScrKeepWithNext>');
  });
});

describe('a stretch of an item', () => {
  it('reads only those paragraphs, and leaves the others out of a structured change', async () => {
    const { model } = await read([A(`one${PARA}two${PARA}three`)]);
    const items = [findItem(indexBinder(model.project.binder), 'A')];
    const forms = await typedForms(model, items, [{ item: items[0]!, first: 1, count: 1 }]);
    expect(forms.markdown).toContain('two');
    expect(forms.markdown).not.toContain('one');
    expect(forms.structured[0]?.paragraphs).toEqual([{ text: [{ text: 'two' }] }]);
    const paragraphs = [{ text: [{ text: 'two' }] }];
    expect(made(await forms.paragraphEdits([{ item: 'A', paragraphs }]))).toEqual([]);
  });

  it('reads nothing of Markdown for a paragraph the compile leaves out of its document', async () => {
    const included = { id: 'B', title: 'B', text: 'included', include: false };
    const { model } = await read([A(`<$include:B>${PARA}body`), included]);
    const { markdown } = await formsOf(model);
    expect(markdown).toContain('body');
    expect(markdown).not.toContain('included');
  });
});

describe('lists in the structured form', () => {
  it('adds an item, and takes one out of its list', async () => {
    const source = `${bullet('a')}${bullet('b')}after`;
    const out = await restructured(source, (paragraphs) => {
      paragraphs[0]!.list = { ordered: false, level: 1 };
      delete paragraphs[1]!.list;
      paragraphs.push({ text: [{ text: 'new' }], list: { ordered: true, level: 0 } });
    });
    expect(out).toContain('new');
    expect(out).toContain('after');
  });
});

describe('structured edits', () => {
  it('changes plain text by the part that differs', async () => {
    const out = await restructured('one two', (paragraphs) => {
      paragraphs[0]!.text = [{ text: 'one three' }];
    });
    expect(out).toContain('one three');
  });

  it('changes styled text whole', async () => {
    const out = await restructured('one <$Scr_Cs::0>two<!$Scr_Cs::0>', (paragraphs) => {
      paragraphs[0]!.text = [{ text: 'a ' }, { text: 'b', style: 'Code Span' }];
    });
    expect(out).toContain('a `b`');
  });

  it('adds, removes and restyles', async () => {
    const out = await restructured(`one${PARA}two${PARA}three`, (paragraphs) => {
      paragraphs[0] = { ...paragraphs[0]!, style: 'Heading 1', level: 1 };
      paragraphs.splice(
        1,
        1,
        { text: [{ text: 'new' }] },
        { style: 'Heading 1', level: 1, text: [{ text: 'x' }] },
      );
    });
    expect(out).toContain('# one\nnew\n# x\nthree');
  });

  it('takes a paragraph out of its style', async () => {
    const { model } = await read([A(`<$Scr_Ps::0>one<!$Scr_Ps::0>`, [STYLES.heading])]);
    const paragraphs = [{ text: [{ text: 'one' }] }];
    const edits = made(await (await formsOf(model)).paragraphEdits([{ item: 'A', paragraphs }]));
    expect(edits).toEqual([{ item: 'A', edit: { kind: 'style', paragraph: 0, list: null } }]);
  });
});

describe('reading a project to edit', () => {
  it('reads no compile format, so one that cannot be read changes nothing', async () => {
    const { dir, files } = fixtureFiles({ items: [A('one')] });
    const project = await openInMemory(dir, files);
    Object.defineProperty(project, 'compileSettings', {
      get() {
        throw new Error('unreadable');
      },
    });
    const model = await readForEditing(project);
    expect((await typedForms(model, project.binder)).markdown).toContain('one');
  });
});

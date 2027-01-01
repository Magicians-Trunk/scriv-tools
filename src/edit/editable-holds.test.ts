import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles, STYLES } from '../../test/fixture.ts';
import { annotation, footnote, link, PARA, preserved } from '../../test/rtf-builder.ts';
import { projectDocuments } from '../document/document.ts';
import { readParagraphs } from './edit-pieces.ts';
import { asWritten } from './edit-pictures.ts';
import { applyEdits } from './editable.ts';
import type { WrittenParagraph } from './paragraph-edits.ts';
import { markupText } from '../rtf/markup.ts';
import type { MarkupNode } from '../rtf/markup.ts';
import { openInMemory } from '../project/project.ts';
import {
  read,
  formsOf,
  atEnd,
  made,
  save,
  compiled,
  changed,
  restructure,
  A,
  reread,
} from '../../test/editable-project.ts';
import { pngFile } from '../../test/png-file.ts';

/** A made-up folder beside the fixture project, where a test's picture files are. */
const PICTURES = path.join(path.sep, 'memory', 'pictures');

/** The note's nodes after the edit, in a project with the note `rich` writes. */
async function noteAfter(text: string, edit: (paragraphs: WrittenParagraph[]) => void) {
  const { dir, files, model } = await read([A(text)]);
  await restructure(model, edit);
  return (await (await reread(dir, files)).documents.promises.text('A')).paragraphs[0]!.content;
}

const held = (content: MarkupNode[]) =>
  content.flatMap((node) => (node.kind === 'footnote' ? node.content : []));

describe('what the text holds besides its words', () => {
  const ADDRESS = 'https://a.example';
  const RICH = `<$Scr_Cs::0>code<!$Scr_Cs::0> {\\b heavy} ${link(ADDRESS, 'here')} end${footnote('note')}`;

  const rich = (words: string, target: string) =>
    `${words}${footnote(`a {\\b bold} ${link(ADDRESS, 'linked')} ${target}`)}`;

  /**
   * What is left of a paragraph's content, by kind, after a structured edit, with a 4 by 6 PNG
   * at `picture` beside the project when a test names one.
   */
  async function kinds(edit: (paragraphs: WrittenParagraph[]) => void, picture?: string) {
    const { dir, files, model } = await read([A(RICH, [STYLES.codeSpan])]);
    if (picture !== undefined) {
      await files.writeAll([[picture, pngFile(4, 6)]]);
    }
    await restructure(model, edit);
    const [paragraph] = (await (await reread(dir, files)).documents.promises.text('A')).paragraphs;
    return paragraph!.content;
  }

  it('shows them in the structured form', async () => {
    const { model } = await read([A(RICH, [STYLES.codeSpan])]);
    const [document] = (await formsOf(model)).structured;
    expect(document?.paragraphs[0]?.text).toEqual([
      { text: 'code', style: 'Code Span' },
      { text: ' ' },
      { text: 'heavy', bold: true },
      { text: ' ' },
      { text: 'here', link: { kind: 'address', address: ADDRESS } },
      { text: ' end' },
      { text: 'note', note: 'footnote' },
    ]);
  });

  it('keeps them through a structured text change', async () => {
    const content = await kinds((paragraphs) => {
      const last = paragraphs[0]!.text.find(({ text }) => text === ' end')!;
      last.text = ' finish';
    });
    expect(content.map(({ kind }) => kind)).toContain('link');
    expect(content.map(({ kind }) => kind)).toContain('footnote');
    expect(content).toContainEqual(expect.objectContaining({ text: 'heavy' }));
    expect(markupText(content)).toContain(' finish');
    const heavy = content.find((node) => node.kind === 'text' && node.text === 'heavy');
    expect(heavy).toMatchObject({ format: { bold: true } });
  });

  it('keeps them through a structured style change, which makes the text alike', async () => {
    const content = await kinds((paragraphs) => {
      // A Paragraph+Character style makes the text alike, so the form asks for it alike.
      paragraphs[0] = {
        style: 'Heading 1',
        level: 1,
        text: paragraphs[0]!.text.map(({ bold: _bold, style: _style, ...piece }) => piece),
      };
    });
    expect(content.map(({ kind }) => kind)).toEqual(expect.arrayContaining(['link', 'footnote']));
    const heavy = content.find((node) => node.kind === 'text' && node.text.includes('heavy'));
    expect(heavy).toMatchObject({ text: ' heavy ' });
  });

  it('keeps them through a style change in Markdown', async () => {
    const text = `<$Scr_H::1><$Scr_Ps::0>a {\\b heavy} ${link(ADDRESS, 'here')}${footnote('note')}${PARA}<!$Scr_H::1><!$Scr_Ps::0>body`;
    const { dir, files, model } = await read([A(text, [STYLES.heading])]);
    const forms = await formsOf(model);
    await save(model, made(await forms.markdownEdits(forms.markdown.replace('# a', 'a'))));
    const { content } = (await (await reread(dir, files)).documents.promises.text('A'))
      .paragraphs[0]!;
    expect(content.map(({ kind }) => kind)).toEqual(expect.arrayContaining(['link', 'footnote']));
    // The bold is the heading's own look, so out of the heading it takes plain text's.
    const [plain] = content;
    expect(plain).toMatchObject({ kind: 'text', text: 'a heavy ' });
    expect(plain?.kind === 'text' && plain.format.bold).toBeFalsy();
  });

  describe('a note changed beside pieces added or removed', () => {
    it('keeps bold and links with a piece added beside it', async () => {
      const content = await noteAfter(rich('one', 'end'), (paragraphs) => {
        const [words, note] = paragraphs[0]!.text;
        paragraphs[0]!.text = [
          words!,
          { text: 'new', bold: true },
          { ...note!, text: `${note!.text}!` },
        ];
      });
      expect(markupText(held(content))).toContain('end!');
      expect(held(content).map(({ kind }) => kind)).toContain('link');
      expect(held(content)).toContainEqual(
        expect.objectContaining({ text: 'bold', format: expect.objectContaining({ bold: true }) }),
      );
      expect(markupText(content)).toBe('onenew');
    });

    it('keeps them with a piece removed beside it', async () => {
      const content = await noteAfter(`{\\b gone}${rich(' kept', 'end')}`, (paragraphs) => {
        const [, words, note] = paragraphs[0]!.text;
        paragraphs[0]!.text = [words!, { ...note!, text: `${note!.text}!` }];
      });
      expect(held(content).map(({ kind }) => kind)).toContain('link');
      expect(markupText(content)).toBe(' kept');
    });

    it('pairs a changed note with the note it most resembles', async () => {
      const text = `one${footnote('dropped')}${rich(' two', 'end')}`;
      const content = await noteAfter(text, (paragraphs) => {
        const [first, , second, note] = paragraphs[0]!.text;
        paragraphs[0]!.text = [first!, second!, { ...note!, text: `${note!.text}!` }];
      });
      expect(held(content).map(({ kind }) => kind)).toContain('link');
      expect(markupText(held(content))).not.toContain('dropped');
    });

    it('keeps them with a new note written before it', async () => {
      const content = await noteAfter(rich('one', 'end'), (paragraphs) => {
        const [words, note] = paragraphs[0]!.text;
        paragraphs[0]!.text = [
          words!,
          { text: 'aside', note: 'annotation' },
          { ...note!, text: `${note!.text}!` },
        ];
      });
      expect(held(content).map(({ kind }) => kind)).toContain('link');
      expect(content.map(({ kind }) => kind)).toEqual(['text', 'annotation', 'footnote']);
    });

    it('keeps a note when the text before it goes and new text comes after it', async () => {
      const content = await noteAfter(rich('one', 'end'), (paragraphs) => {
        const [, note] = paragraphs[0]!.text;
        paragraphs[0]!.text = [{ ...note!, text: 'a bold linked' }, { text: 'after' }];
      });
      expect(held(content).map(({ kind }) => kind)).toContain('link');
      expect(markupText(content)).toBe('after');
    });
  });

  it('removes one that is taken out of the structured form, and only that', async () => {
    const content = await kinds((paragraphs) => {
      paragraphs[0]!.text = paragraphs[0]!.text.filter(({ link: target }) => !target);
    });
    expect(content.map(({ kind }) => kind)).not.toContain('link');
    expect(content.map(({ kind }) => kind)).toContain('footnote');
  });

  it('adds links, bold, italics and footnotes put in the structured form', async () => {
    const link2 = { kind: 'address', address: 'https://b.example' } as const;
    const content = await kinds((paragraphs) => {
      paragraphs[0]!.text.push(
        { text: 'new', link: link2 },
        { text: 'loud', bold: true, italic: true },
        { text: 'aside', note: 'footnote' },
      );
    });
    expect(content.filter(({ kind }) => kind === 'link')).toHaveLength(2);
    expect(content.filter(({ kind }) => kind === 'footnote')).toHaveLength(2);
    const loud = content.find((node) => node.kind === 'text' && node.text === 'loud');
    expect(loud).toMatchObject({ format: { bold: true, italic: true } });
  });

  it('shows italics, images and notes of every kind', async () => {
    const text = `{\\i slant} \\{$SCRImageLink[1,1]=pic.png\\}${annotation('aside')}${preserved('as is')}`;
    const { model } = await read([A(text)]);
    const pieces = (await formsOf(model)).structured[0]?.paragraphs[0]?.text;
    expect(pieces).toEqual(
      expect.arrayContaining([
        { text: 'slant', italic: true },
        { text: 'pic.png', note: 'image' },
        { text: 'aside', note: 'annotation' },
        { text: 'as is', note: 'preserved' },
      ]),
    );
  });

  it('adds every kind of note in the structured form', async () => {
    const content = await kinds((paragraphs) => {
      paragraphs[0]!.text.push(
        { text: 'kept', note: 'preserved' },
        { text: 'aside', note: 'annotation' },
        { text: 'pic.png', note: 'image', size: { width: 40, height: 30 } },
      );
    });
    expect(content.map(({ kind }) => kind)).toEqual(
      expect.arrayContaining(['preserved', 'annotation', 'image']),
    );
    expect(content).toContainEqual(expect.objectContaining({ kind: 'image', path: 'pic.png' }));
  });

  it('keeps an image as it is when the words beside it change in Markdown', async () => {
    const { dir, files, model } = await read([
      A(String.raw`one \{$SCRImageLink[1,1]=pic.png\} two`),
    ]);
    const forms = await formsOf(model);
    const edits = made(await forms.markdownEdits(forms.markdown.replace(' two', ' three')));
    expect(edits.map(({ edit }) => edit.kind)).toEqual(['replace']);
    await save(model, edits);
    const { content } = (await (await reread(dir, files)).documents.promises.text('A'))
      .paragraphs[0]!;
    expect(content.map(({ kind }) => kind)).toEqual(['text', 'image', 'text']);
    expect(markupText(content)).toBe('one  three');
  });

  it('puts another image where one was, when its file changes', async () => {
    const { dir, files, model } = await read([
      A(String.raw`one \{$SCRImageLink[1,1]=pic.png\} two`),
    ]);
    await restructure(model, (paragraphs) => {
      const image = paragraphs[0]!.text.find(({ note }) => note === 'image')!;
      Object.assign(image, { text: 'other.png', size: { width: 40, height: 30 } });
    });
    const { content } = (await (await reread(dir, files)).documents.promises.text('A'))
      .paragraphs[0]!;
    expect(content.flatMap((node) => (node.kind === 'image' ? [node.path] : []))).toEqual([
      'other.png',
    ]);
    expect(markupText(content)).toBe('one  two');
  });

  it('embeds a picture from its file', async () => {
    const file = path.join(PICTURES, 'shot.PNG');
    const content = await kinds((paragraphs) => {
      paragraphs[0]!.text.push({ text: file, note: 'picture' });
    }, file);
    const picture = content.find((node) => node.kind === 'picture');
    expect(picture).toMatchObject({ picture: { name: 'shot', extension: 'png' } });
    expect(JSON.stringify(picture)).toContain('89504e47');
    expect(JSON.stringify(picture)).toContain('picw4');
    expect(JSON.stringify(picture)).toContain('picwgoal80');
    expect(JSON.stringify(picture)).toContain('pichgoal120');
  });

  it('shows a picture at a size asked for, and keeps its own size', async () => {
    const file = path.join(PICTURES, 'shot.png');
    const content = await kinds((paragraphs) => {
      paragraphs[0]!.text.push({ text: file, note: 'picture', size: { width: 2, height: 3 } });
    }, file);
    const picture = JSON.stringify(content.find((node) => node.kind === 'picture'));
    expect(picture).toContain('picw4');
    expect(picture).toContain('pich6');
    expect(picture).toContain('picwgoal40');
    expect(picture).toContain('pichgoal60');
  });

  it("links an image at its file's own size", async () => {
    const file = path.join(PICTURES, 'shot.png');
    const content = await kinds((paragraphs) => {
      paragraphs[0]!.text.push({ text: file, note: 'image' });
    }, file);
    expect(JSON.stringify(content)).toContain('w:4;h:6');
  });

  it('holds a picture or image as asked where the document holds another file or size', async () => {
    const file = path.join(PICTURES, 'other.png');
    const picture = String.raw`{\*\shppict{\pict {\*\nisusfilename shot}\picw1\pich1\jpegblip ffd8}}`;
    const { files, model } = await read([
      A(String.raw`${picture}\{$SCRImageLink[w:4;h:6]=pic.png\}`),
    ]);
    await files.writeAll([[file, pngFile(4, 6)]]);
    const text: WrittenParagraph['text'] = [
      { text: file, note: 'picture' },
      { text: 'pic.png', note: 'image', size: { width: 40, height: 30 } },
    ];
    const written = await model.documents.promises.text('A');
    expect(await asWritten(model.project.files, written, [{ text }])).toEqual([{ text }]);
    const kept = [{ text: [{ text: 'shot', note: 'picture' as const }] }];
    expect(await asWritten(model.project.files, written, kept)).toEqual(kept);
  });

  it('shows a picture in both forms, and takes one out in the structured form', async () => {
    const picture = String.raw`{\*\shppict{\pict {\*\nisusfilename shot}\picw1\pich1\jpegblip ffd8}}`;
    const { dir, files, model } = await read([A(`one ${picture} two`)]);
    const forms = await formsOf(model);
    const [document] = forms.structured;
    expect(document?.paragraphs[0]?.text).toContainEqual({ text: 'shot', note: 'picture' });
    expect(forms.markdown).toContain('![note](scrivener:note)');
    const text = document!.paragraphs[0]!.text.filter(({ note }) => !note);
    await save(model, made(await forms.paragraphEdits([{ item: 'A', paragraphs: [{ text }] }])));
    const { content } = (await (await reread(dir, files)).documents.promises.text('A'))
      .paragraphs[0]!;
    expect(content.map(({ kind }) => kind)).not.toContain('picture');
  });

  it('lists a picture with no file name in the structured form', async () => {
    const picture = String.raw`{\*\shppict{\pict\picw1\pich1\jpegblip ffd8}}`;
    const { dir, files } = fixtureFiles({ items: [A(`one ${picture}`)] });
    const project = await openInMemory(dir, files);
    const [paragraph] = readParagraphs(
      project,
      await projectDocuments(dir, files).promises.text('A'),
    );
    expect(paragraph?.text).toContainEqual({ text: '', note: 'picture' });
  });

  /** Why a structured edit is refused, when nothing of it is made. */
  async function refusal(edit: (paragraphs: WrittenParagraph[]) => void) {
    const forms = await formsOf((await read([A(RICH, [STYLES.codeSpan])])).model);
    const paragraphs = structuredClone(forms.structured[0]!.paragraphs);
    edit(paragraphs);
    const { edits, refused } = await forms.paragraphEdits([{ item: 'A', paragraphs }]);
    expect(edits).toEqual([]);
    return refused.map(({ reason }) => reason).join();
  }

  it('stops on a picture whose file is not there, or not a picture', async () => {
    expect(
      await refusal((paragraphs) => {
        paragraphs[0]!.text.push({ text: 'shot.png', note: 'picture' });
      }),
    ).toBe('There is no file at shot.png.');
    expect(
      await refusal((paragraphs) => {
        const size = { width: 1, height: 1 };
        paragraphs[0]!.text.push({ text: 'notes.txt', note: 'picture', size });
      }),
    ).toContain('not a picture this can embed');
  });

  it('stops on an image whose file is not there', async () => {
    expect(
      await refusal((paragraphs) => {
        paragraphs[0]!.text.push({ text: 'pic.png', note: 'image' });
      }),
    ).toBe('There is no file at pic.png.');
  });

  it('adds a footnote from Markdown, and shows one as a footnote', async () => {
    const { model } = await read([A(`one${footnote('kept')}`)]);
    const forms = await formsOf(model);
    expect(forms.markdown).toContain('[^1]: kept');
    const edited = atEnd(forms.markdown.replace('one[^1]', 'one[^1] two[^2]'), '[^2]: added');
    const edits = made(await forms.markdownEdits(edited));
    const documents = await applyEdits(model.project, model.documents.promises, edits);
    const { content } = documents.get('A')!.content.paragraphs[0]!;
    expect(content.filter(({ kind }) => kind === 'footnote')).toHaveLength(2);
  });

  it('adds to an empty paragraph, and restyles one', async () => {
    const { dir, files, model } = await read([A(PARA)]);
    await restructure(model, (paragraphs) => {
      paragraphs[0]!.text = [{ text: 'filled', bold: true }];
    });
    expect(await compiled(dir, files)).toContain('filled');
    // A heading's style makes its text alike, so its bold goes.
    const paragraphs = [{ style: 'Heading 1', level: 1, text: [{ text: 'filled' }] }];
    const restyled = await (await formsOf(model)).paragraphEdits([{ item: 'A', paragraphs }]);
    const again = await applyEdits(model.project, model.documents.promises, made(restyled));
    expect(again.get('A')?.content.paragraphs[0]?.content).toContainEqual(
      expect.objectContaining({ kind: 'style', scope: 'paragraph' }),
    );
  });

  it('takes a note left out of a rewritten paragraph as removed', async () => {
    const text = `<$Scr_H::1><$Scr_Ps::0>a${footnote('note')}${PARA}<!$Scr_H::1><!$Scr_Ps::0>body`;
    const out = await changed([A(text, [STYLES.heading])], (markdown) =>
      markdown.replace('# a[^1]', 'other').replace(/\[\^1\]:.*\n/, ''),
    );
    expect(out).toContain('other');
    expect(out).not.toContain('note');
  });
});

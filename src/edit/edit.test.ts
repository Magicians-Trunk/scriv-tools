import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles } from '../../test/fixture.ts';
import { link, PARA } from '../../test/rtf-builder.ts';
import { insertParagraphs, removeParagraphs, setParagraphStyle } from './edit.ts';
import { EditError } from './edit-pieces.ts';
import { shapeTable } from './edit-tables.ts';
import { replaceInlines, replaceRange, replaceText } from './edit-text.ts';
import { run, styled } from '../../test/edit-project.ts';

/** A one-document project. The edit runs on its text, and the test saves and compiles it. */
async function edited(
  text: string,
  styles: string[],
  edit: Parameters<typeof run>[1],
): Promise<string> {
  return await run(fixtureFiles({ items: [{ id: 'A', title: 'A', text, styles }] }), edit);
}

const body = (compiled: string) => compiled.slice(compiled.indexOf('\n') + 1);

/** Tries to replace `find` in a paragraph of text that holds it twice. */
const attempt = (find: string, paragraph = 0) =>
  edited(`aa bb aa`, [], async (project, document) => {
    await replaceText(project, document, paragraph, find, 'x');
  });

describe('insertParagraphs', () => {
  it('adds plain text in the look of the text around it', async () => {
    const out = await edited(`one${PARA}two`, [], async (project, document) => {
      await insertParagraphs(project, document, 1, [{ text: 'new' }]);
    });
    expect(out).toContain('one\nnew\ntwo');
  });

  it('gives the document a paragraph mark when adding after its last paragraph', async () => {
    const out = await edited(`one${PARA}two`, [], async (project, document) => {
      await insertParagraphs(project, document, 2, [{ text: 'new' }]);
      expect(document.paragraphs.map(({ end }) => end.kind)).toEqual([
        'paragraph',
        'paragraph',
        'document',
      ]);
    });
    expect(out).toContain('two\nnew');
  });

  it('stops on a style the project does not have', async () => {
    await expect(
      edited(`one`, [], async (project, document) => {
        await insertParagraphs(project, document, 0, [{ style: 'Nope', text: 'x' }]);
      }),
    ).rejects.toThrow(EditError);
  });

  it('leaves the document alone given nothing to add', async () => {
    expect(
      body(
        await edited(`one`, [], async (project, document) => {
          await insertParagraphs(project, document, 0, []);
        }),
      ),
    ).toContain('one');
  });
});

describe('removeParagraphs', () => {
  it('removes text, and hands the last paragraph the document end', async () => {
    const out = await edited(`one${PARA}two${PARA}three`, [], (_, document) => {
      removeParagraphs(document, 2, 1);
      expect(document.paragraphs.at(-1)?.end.kind).toBe('document');
    });
    expect(out).not.toContain('three');
  });

  it('keeps the mark before a table that ended the document, as an empty last line', async () => {
    const was = await edited(`one${PARA}`, [], () => {});
    const out = await edited(`one`, [], async (project, document) => {
      await shapeTable(project, document, 1, 0, [[[{ text: 'a' }]]]);
      expect(document.paragraphs.map(({ end }) => end.kind)).toEqual(['paragraph', 'row']);
      removeParagraphs(document, 1, 1);
      expect(document.paragraphs.map(({ end }) => end.kind)).toEqual(['paragraph']);
    });
    expect(out).toBe(was);
  });

  it('keeps the mark before a table that goes from between two paragraphs', async () => {
    await edited(`one${PARA}two`, [], async (project, document) => {
      await shapeTable(project, document, 1, 0, [[[{ text: 'a' }]]]);
      removeParagraphs(document, 1, 1);
      expect(document.paragraphs.map(({ end }) => end.kind)).toEqual(['paragraph', 'document']);
    });
  });
});

describe('replaceText', () => {
  it('replaces inside one run', async () => {
    const out = await edited(`hello there`, [], async (project, document) => {
      await replaceText(project, document, 0, 'there', 'world');
    });
    expect(out).toContain('hello world');
  });

  it('replaces inside a link, keeping the link', async () => {
    const out = await edited(
      `see ${link('https://a.example', 'old text')}`,
      [],
      async (project, document) => {
        await replaceText(project, document, 0, 'old', 'new');
      },
    );
    expect(out).toContain('new text');
  });

  it('stops on text it cannot find, finds twice, or a missing paragraph', async () => {
    await expect(attempt('zz')).rejects.toThrow('does not hold');
    await expect(attempt('aa')).rejects.toThrow('more than once');
    await expect(attempt('bb', 4)).rejects.toThrow('no paragraph 4');
  });

  it('replaces a whole link and the text after it', async () => {
    const out = await edited(
      `${link('https://a.example', 'old')} rest`,
      [],
      async (project, document) => {
        await replaceText(project, document, 0, 'old rest', 'new');
      },
    );
    expect(out).toContain('new');
    expect(out).not.toContain('a.example');
  });

  it('replaces text and the whole link after it', async () => {
    const out = await edited(
      `see ${link('https://a.example', 'old')}`,
      [],
      async (project, document) => {
        await replaceText(project, document, 0, 'see old', 'new');
      },
    );
    expect(out).toContain('new');
    expect(out).not.toContain('a.example');
  });

  it('replaces a placeholder with the text around it', async () => {
    const out = await edited('one <$n> two', [], async (project, document) => {
      await replaceText(project, document, 0, 'e <$n> t', 'e and t');
    });
    expect(out).toContain('one and two');
  });

  it('replaces part of a placeholder, which is read again as what the change leaves', async () => {
    const named = await edited('one <$n> two', [], async (project, document) => {
      await replaceText(project, document, 0, '<$n', '<$title');
    });
    expect(named).toContain('one A two');
    const typed = await edited('one <$n> two', [], async (project, document) => {
      await replaceText(project, document, 0, 'e <', 'e ');
    });
    expect(typed).toContain('one $n> two');
  });

  it('stops part of the way through a link', async () => {
    await expect(
      edited(`see ${link('https://a.example', 'old text')}`, [], async (project, document) => {
        await replaceText(project, document, 0, 'see old', 'x');
      }),
    ).rejects.toThrow('The change ends partway through a link, footnote or annotation.');
  });
});

describe('replaceRange', () => {
  it('writes into an empty paragraph', async () => {
    const out = await edited(`one${PARA}${PARA}two`, [], async (project, document) => {
      await replaceRange(project, document, 1, { start: 0, end: 0 }, 'filled');
    });
    expect(out).toContain('one\nfilled\ntwo');
  });
});

describe('replaceInlines', () => {
  it('adds pieces to an empty paragraph', async () => {
    const out = await edited(`one${PARA}${PARA}two`, [], async (project, document) => {
      await replaceInlines(project, document, 1, 0, 0, [{ text: 'filled' }]);
    });
    expect(out).toContain('one\nfilled\ntwo');
  });
});

describe('setParagraphStyle', () => {
  it('keeps the text, and leaves the paragraphs around it in their styles', async () => {
    const out = await styled(
      `<$Scr_Ps::0>one${PARA}<!$Scr_Ps::0>two`,
      ['Heading 1'],
      (project, document) => {
        setParagraphStyle(project, document, 1, 'Heading 1');
        setParagraphStyle(project, document, 0, undefined);
      },
    );
    expect(out).toContain('one\n# two');
  });

  it('keeps the character styles in the text', async () => {
    const out = await styled(
      `<$Scr_Cs::0>code<!$Scr_Cs::0> rest`,
      ['Code Span'],
      (project, document) => {
        setParagraphStyle(project, document, 0, 'Heading 1');
      },
    );
    expect(out).toContain('# `code` rest');
  });

  it('takes the style off the only paragraph, whose style runs to the end', async () => {
    const out = await styled(`<$Scr_Ps::0>one`, ['Heading 1'], (project, document) => {
      setParagraphStyle(project, document, 0, undefined);
      expect(document.paragraphs.map(({ content }) => content.map(({ kind }) => kind))).toEqual([
        ['text'],
      ]);
    });
    expect(out).toContain('\none\n');
    expect(out).not.toContain('#');
  });
});

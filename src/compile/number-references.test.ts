import { describe, expect, it } from 'vite-plus/test';
import { link } from '../../test/rtf-builder.ts';
import { compileOn } from '../../test/setting-trial.ts';

/** The compiled text of documents called A, B and so on, each with one text. */
const compiled = async (...texts: string[]) =>
  (
    await compileOn({
      items: texts.map((text, at) => {
        const title = String.fromCodePoint('A'.codePointAt(0)! + at);
        return { id: title, title, text };
      }),
    })
  ).text;

describe('a reference to a number', () => {
  it('gives the number of its keyword, before and after it', async () => {
    // The example of Scrivener's own list of placeholders.
    const text = await compiled(
      '<$n:eg:foo> Example.',
      'See <$n#eg:foo> and <$n#eg:bar>.',
      '<$n:eg:between> Another.',
      '<$n:eg:bar> Last.',
    );
    expect(text).toContain('See 1 and 3.');
  });

  it('stops on a keyword that nothing numbers', async () => {
    await expect(compiled('<$n:eg:foo> and <$n#eg:mistyped>')).rejects.toThrow(
      '<$n#eg:mistyped>, whose keyword has no number in "A" (A). Put <$n:eg:mistyped>',
    );
  });

  it('gives the number that a stream has in the linked document', async () => {
    const text = await compiled(
      `<$t:part> ${link('scrivlnk://C', '<$t#part>')} ${link('scrivlnk://B', '<$t#part>')}`,
      'no number of its own',
      '<$t:part>',
    );
    expect(text).toContain('One Two One');
  });

  it('stops where the linked document has no number', async () => {
    const linked = link('scrivlnk://B', '<$n#part>');
    await expect(compiled('plain', linked)).rejects.toThrow(
      '<$n#part>, linked to a document that the stream has no number in',
    );
  });
});

describe('a restart of a named stream', () => {
  it('starts each stream of the name again, and keeps the numbers of its keywords', async () => {
    const text = await compiled('<$n:fig:a><$r:fig><$n:fig><$rst_fig><$n:fig:b><$r:fig><$n#fig:a>');
    expect(text).toContain('1i21i1');
  });
});

describe('a restart with no name', () => {
  it('starts the number right after it again, and changes no number after other text', async () => {
    expect(await compiled('<$n> <$n> <$rst><$n> <$n>')).toContain('1 2 1 2');
    expect(await compiled('<$n> <$n> <$rst> <$n>')).toContain('1 2  3');
    expect(await compiled('<$n> <$rst>', '<$n>')).toMatch(/1 *\n[^]*\n2$/);
  });
});

describe('a restart of the hierarchical numbers', () => {
  it('counts no document that holds a link on the number of another alone', async () => {
    const text = await compiled('<$hn>', link('scrivlnk://DRAFT', '<$hn>'), '<$hn>');
    expect(text.match(/^(\d+|\?\?)$/gm)).toEqual(['1', '??', '2']);
  });

  it('starts the numbers again from its document', async () => {
    const text = await compiled('<$hn>', '<$hn>', '<$rst_hn><$hn>', '<$hn>');
    expect(text.match(/^\d+$/gm)).toEqual(['1', '2', '1', '2']);
  });
});

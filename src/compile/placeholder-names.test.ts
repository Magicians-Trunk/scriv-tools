import { describe, expect, it } from 'vite-plus/test';
import { link } from '../../test/rtf-builder.ts';
import { compileOn } from '../../test/setting-trial.ts';

/** The compile of one document called First, in the Draft folder. */
const compiled = (text: string, item = {}) => compileOn({ text, item });

describe('a placeholder in other capitals', () => {
  it('has the value of its name', async () => {
    const { text } = await compiled(
      '<$POSITION> <$N:<$POSITION>> <$SubDocCount> <$Title> <$R> <$r>',
    );
    expect(text).toContain('1 1 0 First I i');
  });

  it('puts a name of the project into capitals, by any of its names', async () => {
    const { text } = await compiled('<$DRAFTTITLE>|<$draftTitle>|<$Abbreviated_Title>|<$AUTHOR>');
    expect(text).toContain('DRAFT|Draft|Fix|ADA QUILL');
  });

  it('puts the value of a document into capitals too', async () => {
    expect((await compiled('<$TITLE>|<$title>')).text).toContain('FIRST|First');
  });

  it('restarts and refers as in small letters', async () => {
    expect((await compiled('<$n:x> <$RST_x><$n:x> <$N#x>')).text).toContain('1 1 1');
  });

  it('includes a document', async () => {
    const { text } = await compileOn({
      topLevel: [{ id: 'ASIDE', title: 'Aside', text: 'brought in' }],
      text: `<$Include:Aside> ${link('scrivlnk://ASIDE', '<$INCLUDE>')}`,
    });
    expect(text).toContain('brought in brought in');
  });
});

describe('a placeholder of a page', () => {
  it('stays as written, and is told', async () => {
    const names = ['<$p-r>', '<$P-R>', '<$pagecount>', '<$pageGroupTitle>', '<$sectionTitle>'];
    const { text, leftAsWritten } = await compiled(names.join(' '));
    // Scrivener writes two of them by another of their names.
    const written = '<$p> <$p> <$pagecount> <$sectiontitle> <$sectionTitle>';
    expect(text).toContain(written);
    expect(leftAsWritten.toSorted()).toEqual([...new Set(written.split(' '))].toSorted());
  });

  it('writes nothing for a page left blank', async () => {
    expect((await compiled('a<$BLANK_PAGE>b')).text).toContain('ab');
  });
});

describe('a link on <$hn>', () => {
  it('writes ?? where the linked document has no number', async () => {
    expect((await compiled(link('scrivlnk://DRAFT', '<$hn>'))).text).toContain('??');
  });
});

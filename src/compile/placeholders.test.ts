import { describe, expect, it } from 'vite-plus/test';
import { fixtureProject } from '../../test/fixture.ts';
import { BoundText } from '../rtf/bound-text.ts';
import { Placeholders } from './placeholders.ts';
import type { BinderItem } from '../binder/binder-item.ts';
import { compileInput, readModel } from '../project/model.ts';
import { findItem } from '../project/project.ts';
import { settingLabel } from './register/setting-stop.ts';

const input = compileInput(
  await readModel(
    await fixtureProject({
      items: [
        {
          id: 'PART',
          type: 'Folder',
          title: 'Big Part',
          children: [
            {
              id: 'CHAPTER',
              title: 'A Chapter',
              label: '1',
              status: '2',
              children: [
                { id: 'SCENE', title: 'Scene', children: [{ id: 'BEAT', title: 'Beat' }] },
              ],
            },
          ],
        },
      ],
    }),
  ),
);
const names = {
  projectTitle: 'Project',
  abbreviatedTitle: 'Proj',
  author: 'Ada',
  forename: '',
  surname: '',
};
const fresh = () => new Placeholders(input, names);
const item = (id: string) => findItem(input.index, id);
const dated = (created: string): BinderItem => ({ ...item('BEAT'), created });
const evaluate = async (placeholders: Placeholders, source: string, described?: BinderItem) =>
  (await placeholders.evaluate(BoundText.of(source), described)).text.text;

describe('Placeholders', () => {
  it('spells numbers in words past nineteen', async () => {
    const words = (await evaluate(fresh(), '<$w> '.repeat(21))).trim().split(' ');
    expect(words.slice(-2)).toEqual(['twenty', 'twenty-one']);
  });

  it.each(['l', 'L'])('repeats the letter of <$%s> past z', async (type) => {
    const letters = await evaluate(fresh(), `<$${type}>`.repeat(27));
    expect(letters.slice(-3).toLowerCase()).toBe('zaa');
  });

  it('writes a reference before its stream as ?', async () => {
    expect(await evaluate(fresh(), '<$n#figure>')).toBe('?');
  });

  it('formats binder dates with Unicode patterns, including names and quoted text', async () => {
    expect(
      await evaluate(
        fresh(),
        "<$createdDate:yy MMMM MMM M d H ss 'at' HH>",
        dated('2026-03-05 07:08:09 -0500'),
      ),
    ).toBe('26 March Mar 3 5 7 09 at 07');
  });

  it.each([
    [
      '<$createdDate:yyyy VV>',
      `${settingLabel('placeholders-items/created-date-pattern')}: date pattern VV. Take VV out of the date pattern`,
    ],
  ])('stops on %s', async (source, feature) => {
    await expect(evaluate(fresh(), source, dated('2026-03-05 07:08:09 -0500'))).rejects.toThrow(
      `Unsupported: ${feature}`,
    );
  });

  it('stops on a binder date it cannot read', async () => {
    await expect(evaluate(fresh(), '<$createdDate:yyyy>', dated(''))).rejects.toThrow(
      'Unreadable binder date',
    );
  });

  it('reads document variables, with empty labels, statuses and synopses when there are none', async () => {
    expect(
      await evaluate(
        fresh(),
        '<$level1_title_no_spaces>|<$label>|<$status>|<$synopsis>|<$descendantCount>',
        item('CHAPTER'),
      ),
    ).toBe('BigPart|Blue|Done||2');
    expect(await evaluate(fresh(), '<$label>|<$status>', item('SCENE'))).toBe('No Label|No Status');
  });

  it.each([
    ['<$parenttitle>', 'DRAFT'],
    ['<$position>', 'DRAFT'],
    ['<$parentposition>', 'PART'],
    ['<$parentposition>', 'DRAFT'],
  ])('stops on %s where the binder has no such item, for %s', async (source, id) => {
    await expect(evaluate(fresh(), source, item(id))).rejects.toThrow(
      'above the top of the binder',
    );
  });

  it("stops on a field of today's date pattern that it does not write, on that pattern", async () => {
    const placeholders = new Placeholders(input, names, {
      numbers: new Map(),
      positions: new Map(),
      documents: 0,
      now: new Date(),
    });
    await expect(evaluate(placeholders, '<$date:VV>', item('PART'))).rejects.toThrow(
      `Unsupported: ${settingLabel('placeholders-project/today-pattern')}: date pattern VV.`,
    );
  });

  it('stops on <$hn_levelN> of a document that the compile gives no number', async () => {
    const placeholders = new Placeholders(input, names, {
      numbers: new Map(),
      positions: new Map(),
      documents: 0,
      now: new Date(),
    });
    await expect(evaluate(placeholders, '<$hn_level2>', item('PART'))).rejects.toThrow(
      `Unsupported: ${settingLabel('placeholders-numbers/hn-level')}: <$hn_level2> of a document that has no number. Put <$hn_level2> in the document itself`,
    );
  });

  it('evaluates a placeholder inside another first, and escapes either with one backslash', async () => {
    const placeholders = fresh();
    expect(
      await evaluate(
        placeholders,
        '<$n:toc:<$title_no_spaces>> <$n:toc:<$title_no_spaces>> <$n:toc:x> \\<$n:toc:<$title>>',
        item('CHAPTER'),
      ),
    ).toBe('1 1 2 <$n:toc:<$title>>');
    expect(await evaluate(fresh(), '<$n:a:\\<$title>>', item('CHAPTER'))).toBe('1');
  });

  it('writes an escaped placeholder as written, inner escapes too, without its backslash', async () => {
    const escaped = '\\<$img:\\<$custom:G>> \\<$cc> \\<$template_firstName>';
    expect(await evaluate(fresh(), escaped, item('PART'))).toBe(
      '<$img:<$custom:G>> <$cc> <$template_firstName>',
    );
  });

  it('keeps the backslash before <$linkID>, <$include> and <$np>, as Scrivener does', async () => {
    const kept = '\\<$linkID> \\<$include> \\<$include:Title> \\<$np>';
    expect(await evaluate(fresh(), kept, item('PART'))).toBe(kept);
  });

  it('leaves an unknown placeholder as written with its argument evaluated', async () => {
    expect(await evaluate(fresh(), '<$nope:\\<$title>> <$nope:<$title>>', item('PART'))).toBe(
      '<$nope:<$title>> <$nope:Big Part>',
    );
  });

  it('evaluates what it can before replacements, and leaves the rest for after them', async () => {
    const known = await fresh().evaluateKnown(
      BoundText.of('<$title> \\<$title> <$custom:Nowhere> <$toc> <$nope> <$n:x:<$custom:No>>'),
      item('PART'),
    );
    expect(known.text).toBe(
      'Big Part \\<$title> <$custom:Nowhere> <$toc> <$nope> <$n:x:<$custom:No>>',
    );
    // Layout text waits for the replacements, but for its <$title>.
    const layout = BoundText.join(['<$title> ', BoundText.deferred('<$title> <$projecttitle>')]);
    expect((await fresh().evaluateKnown(layout, item('PART'))).text).toBe(
      'Big Part Big Part <$projecttitle>',
    );
    await expect(
      fresh().evaluateKnown(BoundText.of('<$createdDate>'), dated('bad')),
    ).rejects.toThrow('Unreadable binder date');
  });

  it('evaluates a last paragraph between replacements, leaving what the second pass decides', async () => {
    const text = BoundText.of('<$title>\n<$title> \\<$title> <$custom:Nowhere>');
    expect((await fresh().evaluateFrom(text, 9, item('PART'))).text).toBe(
      '<$title>\nBig Part \\<$title> <$custom:Nowhere>',
    );
  });

  it('reads text that only looks like a placeholder as text', async () => {
    expect(await evaluate(fresh(), '<$ x> <$1> <$n;x> <$n:open <$n>', item('CHAPTER'))).toBe(
      '<$ x> <$1> <$n;x> <$n:open 1',
    );
  });

  it('leaves anything that is not a documented placeholder as written', async () => {
    expect(await evaluate(fresh(), '<$nonsense> <$template_projectName>', item('PART'))).toBe(
      '<$nonsense> <$template_projectName>',
    );
    await expect(evaluate(fresh(), '<$hn_level3>', item('PART'))).rejects.toThrow('<$hn_level3>');
    expect(
      await evaluate(fresh(), '<$p> <$np> <$include> <$include:nothing here>', item('PART')),
    ).toBe('<$p> <$np> <$include> <$include:nothing here>');
  });

  it('needs an item for document variables, and a whole compile for <$hn>', async () => {
    await expect(evaluate(fresh(), '<$title>')).rejects.toThrow(
      'Unsupported: placeholder <$title>',
    );
    await expect(evaluate(fresh(), '<$hn>', item('PART'))).rejects.toThrow(
      '<$hn> outside a whole compile. Compile the whole project, with `scriv-tools project compile`',
    );
    await expect(evaluate(fresh(), '<$doccount>')).rejects.toThrow(
      '<$doccount> outside a whole compile. Compile the whole project, with `scriv-tools project compile`',
    );
  });
});

import { describe, expect, it } from 'vite-plus/test';
import { copiesIn, GIT_MODES, likeness, MAX_SCORE, renamePairs } from './file-likeness.ts';
import type { DiffSide } from './file-likeness.ts';
import { RENAME_LIMIT } from './moved-files-settings.ts';

/** Ten lines of text, with the lines `changed` names written with `mark` in place of the number. */
function ten(changed: readonly number[] = [], mark = 'X'): string {
  return Array.from({ length: 10 }, (_, at) => {
    const number = changed.includes(at + 1) ? mark : String(at + 1);
    return `Line number ${number} of the file\n`;
  }).join('');
}

/** A file of one side, whose bytes are its text and whose id is the text itself. */
const side = (path: string, text: string, mode: number = GIT_MODES.file): DiffSide => ({
  path,
  bytes: new TextEncoder().encode(text),
  oid: text,
  mode,
});

/** Git's likeness as the percentage `git diff -M` prints. */
const percent = (from: string, to: string) =>
  Math.floor((likeness(side('a', from), side('b', to)) * 100) / MAX_SCORE);

/** A line of 150 capitals, then a short one. */
const LONG = `${'A'.repeat(150)}\ntail line\n`;

describe('copiesIn', () => {
  it('names the files with the same bytes and a mode that agrees, where more than one is there', () => {
    const { symlink, executable } = GIT_MODES;
    const gone = [side('a', 'one'), side('link', 'one', symlink), side('b', 'two')];
    const came = [side('c', 'one', executable), side('d', 'one'), side('link2', 'one', symlink)];
    expect(copiesIn(gone, [...came, side('e', 'two')])).toEqual([
      { oid: 'one', from: ['a'], to: ['c', 'd'] },
    ]);
    expect(copiesIn([side('a', 'one'), side('b', 'one')], [])).toEqual([]);
  });
});

describe('likeness', () => {
  it('scores files as git does, ignoring a CR before an LF in text', () => {
    expect(percent(ten(), ten([7]))).toBe(90);
    expect(percent(ten(), ten([1, 2, 3, 4, 5]))).toBe(50);
    expect(percent(ten(), ten([1, 2, 3, 4, 5, 6]))).toBeLessThan(50);
    expect(percent('x\r\ny\r\nz\r\n', 'x\ny\nz\n')).toBe(66);
    expect(percent(LONG, LONG.replace('line', 'line!'))).toBe(93);
    expect(
      percent(
        'first line here\nsecond line here\nthird',
        'first line here\nsecond line here\nthird!',
      ),
    ).toBe(84);
  });

  it('counts a CR in a binary file, and scores files of far other sizes 0', () => {
    expect(percent('bin\0ary\r\nmore\r\nlines\r\n', 'bin\0ary\nmore\nlines\n')).toBeLessThan(50);
    expect(percent('ab\n', 'ab\ncd\nef\nghij\n')).toBe(0);
    expect(percent('ab\n', '')).toBe(0);
  });
});

describe('renamePairs', () => {
  it('pairs files as git does: same name first, then the most alike, each once', () => {
    const gone = [
      side('b.dat', 'bin\0ary\r\nmore\r\nlines\r\n'),
      side('long.md', LONG),
      side('s1.md', ten([1], 'Q')),
      side('s2.md', ten([1, 2], 'Q')),
      side('s3.md', ten([1, 2, 3], 'Q')),
      side('s4.md', ten([1, 2, 3, 4], 'Q')),
      side('s5.md', ten([1, 2, 3, 4, 5], 'Q')),
      side('solo.md', ten()),
      side('x/page.md', ten()),
    ];
    const pick = ten([1, 2], 'Q').replace('number 3 ', 'number R ');
    const came = [
      side('b2.dat', 'bin\0ary\nmore\nlines\n'),
      side('long2.md', LONG.replace('line', 'line!')),
      side('other.md', ten([1], 'Z')),
      side('pick.md', pick),
      side('y/page.md', ten([1, 2], 'Z')),
      side('z/solo.md', ten([1, 2, 3, 4], 'W')),
    ];
    expect(renamePairs(gone, came)).toEqual([
      { from: 'long.md', to: 'long2.md' },
      { from: 's3.md', to: 'pick.md' },
      { from: 's4.md', to: 'z/solo.md' },
      { from: 'solo.md', to: 'other.md' },
      { from: 'x/page.md', to: 'y/page.md' },
    ]);
  });

  it('takes the old file of the same name among those with the same bytes', () => {
    const gone = [side('a/one.md', 'same\n'), side('b/two.md', 'same\n')];
    expect(renamePairs(gone, [side('c/two.md', 'same\n')])).toEqual([
      { from: 'b/two.md', to: 'c/two.md' },
    ]);
  });

  it('pairs files that share a name with others by likeness alone', () => {
    const gone = [side('a/page.md', ten([1, 2, 3, 4, 5])), side('b/page.md', ten())];
    expect(renamePairs(gone, [side('c/page.md', ten([1]))])).toEqual([
      { from: 'b/page.md', to: 'c/page.md' },
    ]);
  });

  it('compares no files by likeness past the rename limit, and all of them with a limit of 0', () => {
    const gone = Array.from({ length: RENAME_LIMIT + 1 }, (_, at) =>
      side(`old${at}.md`, `${ten()}${at}\n`),
    );
    const came = Array.from({ length: RENAME_LIMIT }, (_, at) =>
      side(`new${at}.md`, `${ten()}${at}!\n`),
    );
    expect(renamePairs(gone, came)).toEqual([]);
    const few = [side('a.md', ten()), side('b.md', ten([2]))];
    const now = [side('c.md', ten([1])), side('d.md', ten([1, 2]))];
    expect(renamePairs(few, now, { limit: 1 })).toEqual([]);
    expect(renamePairs(few, now, { limit: 0 })).toEqual([
      { from: 'a.md', to: 'c.md' },
      { from: 'b.md', to: 'd.md' },
    ]);
  });

  it('takes the threshold in percent, by likeness and by name, and at 100 pairs the same bytes alone', () => {
    const gone = [side('a.md', ten()), side('same.md', 'same\n'), side('x/page.md', ten([], 'Q'))];
    const came = [side('b.md', ten([1, 2, 3])), side('same2.md', 'same\n')];
    const same = { from: 'same.md', to: 'same2.md' };
    const moved = { from: 'a.md', to: 'b.md' };
    expect(renamePairs(gone, came, { likeness: 70 })).toEqual([moved, same]);
    expect(renamePairs(gone, came, { likeness: 71 })).toEqual([same]);
    // Lines in another order have a likeness of 100%, with other bytes.
    const turned = side('b.md', ten().split('\n').toReversed().slice(1).join('\n').concat('\n'));
    expect(renamePairs(gone, [turned], { likeness: 99 })).toEqual([moved]);
    expect(renamePairs(gone, [turned], { likeness: 100 })).toEqual([]);
    // At 40%, two files of one name pair first at 70% alike, before a more alike one of another.
    const named = [side('a/page.md', ten()), side('b/other.md', ten([1]))];
    const page = [side('c/page.md', ten([1, 2, 3]))];
    expect(renamePairs(named, page, { likeness: 40 })).toEqual([
      { from: 'a/page.md', to: 'c/page.md' },
    ]);
    expect(renamePairs(named, page)).toEqual([{ from: 'b/other.md', to: 'c/page.md' }]);
  });

  it('pairs the same bytes only where the modes agree, or both are files', () => {
    const gone = [side('link', 'target\n', GIT_MODES.symlink), side('run.sh', 'echo\n')];
    const came = [side('file', 'target\n'), side('run2.sh', 'echo\n', GIT_MODES.executable)];
    expect(renamePairs(gone, came)).toEqual([{ from: 'run.sh', to: 'run2.sh' }]);
  });

  it('scores a symbolic link as alike to nothing, as git does', () => {
    const link = side('a', ten(), GIT_MODES.symlink);
    expect(likeness(link, side('b', ten([1])))).toBe(0);
    expect(likeness(side('b', ten([1])), link)).toBe(0);
  });
});

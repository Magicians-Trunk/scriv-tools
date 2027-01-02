import { describe, expect, it } from 'vite-plus/test';
import { again, SECTION_GAPS, taken } from '../../test/ingest-again.ts';
import { compiled, escaping, fromFolder, inUse } from '../../test/ingested-folder.ts';
import { uncompiled } from '../../test/uncompiled-again.ts';
import { BoundText } from '../rtf/bound-text.ts';
import type { StepToRunBack } from '../steps/runs-back.ts';
import { stepReasons } from './step-reasons.ts';
import { wordReasons } from './text-reasons.ts';

const COMMANDS = [
  { command: 'item ingest', run: again },
  { command: 'project uncompile', run: uncompiled },
];

const FILE = 'One.\n\nTwo.\n';
const between = (text: string) => `One.\n\n${text}\n\nTwo.\n`;
const inCell = (text: string) => between(`| a | b |\n| :----- | :----- |\n| ${text} | d |`);

/** A line break in the text of a cell, in each form of its tag. */
const BREAKS = ['c<br/>e', 'c<br />e', 'c<BR>e'];

const BREAK = 'write the cell on one line';
const MARKS = 'put the marks inside the brackets';
const SMART = 'turn the option off';

describe.each(COMMANDS)('$command: text that no compile writes', ({ run }) => {
  it.each([
    ['a no-break space that starts a cell', inCell('\u00a0c'), 'take the space away'],
    ['a bold link in a cell', inCell('**[c](https://example.com)** x'), MARKS],
    ['a bold link', between('**[c](https://example.com)** x'), MARKS],
    ['a link in italics', between('*[c](https://example.com)*'), MARKS],
    ['a link title in a cell', inCell('[c](https://example.com "t")'), 'Take the title off'],
    ['a link title', between('[c](https://example.com "t")'), 'Take the title off'],
    ['curly quotes in a cell', inCell('“c”'), SMART],
    ['a curly apostrophe', between('it’s'), SMART],
  ])('stays out with what to do: %s', async (_, now, advice) => {
    const project = await taken({ 'a.md': FILE }, undefined, inUse);
    const { files, leftOut } = await run(project, { 'a.md': now });
    expect(files).toEqual({ 'a.md': FILE });
    expect(leftOut).toEqual([expect.stringContaining(advice)]);
    expect(leftOut.join()).not.toMatch(/compiles to other text|Prefix|HTML/);
  });

  it.each([inCell('“c”'), between('it’s')])(
    'takes in curly quotes where the project was blank before its files: %j',
    async (now) => {
      const project = await taken({ 'a.md': FILE });
      const { files, leftOut } = await run(project, { 'a.md': now });
      expect({ files, leftOut }).toEqual({ files: { 'a.md': now }, leftOut: [] });
    },
  );

  it.each(BREAKS)('takes in a line break in a cell as it is written: %s', async (cell) => {
    const project = await taken({ 'a.md': FILE });
    const { files, leftOut } = await run(project, { 'a.md': inCell(cell) });
    expect({ files, leftOut }).toEqual({ files: { 'a.md': inCell(cell) }, leftOut: [] });
  });

  it('takes in a bold word inside the brackets of a link', async () => {
    const project = await taken({ 'a.md': FILE });
    const now = inCell('[**c**](https://example.com) x');
    const { files, leftOut } = await run(project, { 'a.md': now });
    expect({ files, leftOut }).toEqual({ files: { 'a.md': now }, leftOut: [] });
  });
});

describe('a line break in a cell, where the compile escapes it', () => {
  it.each(BREAKS)(
    'comes in by an ingest as raw markup in the text, and settles: %s',
    async (cell) => {
      const project = await taken({ 'a.md': FILE }, escaping);
      const now = { 'a.md': inCell(cell) };
      const { files, leftOut } = await again(project, now);
      expect({ files, leftOut }).toEqual({ files: now, leftOut: [] });
      expect(await compiled(project)).toEqual(now);
      expect(await again(project)).toMatchObject({ leftOut: [], changedItems: 0, files: now });
    },
  );

  it.each(BREAKS)('stays out of an uncompile, with what to do: %s', async (cell) => {
    const project = await taken({ 'a.md': FILE }, escaping);
    const { files, leftOut } = await uncompiled(project, { 'a.md': inCell(cell) });
    expect(files).toEqual({ 'a.md': FILE });
    expect(leftOut).toEqual([expect.stringContaining(BREAK)]);
    expect(leftOut.join()).not.toMatch(/compiles to other text|Prefix|HTML tags/);
  });
});

describe.each(COMMANDS)('$command: a numbered list beside another', ({ run }) => {
  const said = 'so "c" is number 3 in the project';

  it.each([
    ['with an empty line between', '1. a\n2. b\n\n1. c\n2. d', '1. a\n2. b\n\n3. c\n4. d'],
    ['with no empty line', '1. a\n2. b\n1. c\n2. d', '1. a\n2. b\n3. c\n4. d'],
  ])('comes in as one list, and a line says so: %s', async (_, lists, written) => {
    const project = await taken({ 'a.md': FILE });
    const result = await run(project, { 'a.md': between(lists) });
    const { files, leftOut } = result;
    expect({ files, leftOut }).toEqual({ files: { 'a.md': between(written) }, leftOut: [] });
    const lines = 'otherwise' in result ? result.otherwise : result.standing;
    expect(lines).toEqual([expect.stringContaining(said)]);
    expect(await run(project)).toMatchObject({ leftOut: [], standing: [], changedItems: 0 });
  });

  it.each([
    ['with an empty line between', '1. a\n2. b\n\n1. c\n2. d', '1. a\n2. b\n\n3. c\n4. d'],
    ['with no empty line', '1. a\n2. b\n1. c\n2. d', '1. a\n2. b\n3. c\n4. d'],
  ])(
    'comes in so where the style of a list ends in a break, and a line says so: %s',
    async (_, lists, written) => {
      const project = await taken({ 'a.md': FILE }, undefined, fromFolder);
      const result = await run(project, { 'a.md': between(lists) });
      const { files, leftOut } = result;
      expect({ files, leftOut }).toEqual({ files: { 'a.md': between(written) }, leftOut: [] });
      const lines = 'otherwise' in result ? result.otherwise : result.standing;
      expect(lines).toEqual([expect.stringContaining(said)]);
      expect(await run(project)).toMatchObject({ leftOut: [], standing: [], changedItems: 0 });
    },
  );

  it.each(
    SECTION_GAPS.flatMap(
      ({ gap, make }) =>
        [
          [gap, 'a list', '1. a\n2. b', '1. a\n2. b\n1. c\n2. d', '1. a\n2. b\n3. c\n4. d', make],
          [
            gap,
            'a list with bullets in it',
            '1. a\n2. b\n    * x',
            '1. a\n2. b\n    * x\n1. c\n2. d\n    * y',
            '1. a\n2. b\n    * x\n3. c\n4. d\n    * y',
            make,
          ],
        ] as const,
    ),
  )(
    'goes on with the one that the project has, and a line says so, with %s between sections: %s',
    async (_gap, _name, was, lists, written, make) => {
      const project = await taken({ 'a.md': between(was) }, undefined, make);
      const result = await run(project, { 'a.md': between(lists) });
      const { files, leftOut } = result;
      expect({ files, leftOut }).toEqual({ files: { 'a.md': between(written) }, leftOut: [] });
      const lines = 'otherwise' in result ? result.otherwise : result.standing;
      expect(lines).toEqual([expect.stringContaining(said)]);
      expect(await run(project)).toMatchObject({ leftOut: [], standing: [], changedItems: 0 });
    },
  );

  it('says nothing of the numbers where the change stays out', async () => {
    const project = await taken({ 'a.md': between('1. a\n2. b') });
    const result = await run(project, { 'a.md': between('1. a\n2. b\n\n1. c\n2. d') });
    expect(result).toMatchObject({ files: { 'a.md': between('1. a\n2. b') }, standing: [] });
    expect(result.leftOut).toEqual([expect.stringContaining('The style and spacing')]);
  });

  it('says nothing of a list whose items all have one number', async () => {
    const project = await taken({ 'a.md': FILE });
    const result = await run(project, { 'a.md': between('1. a\n1. b\n1. c') });
    expect(result).toMatchObject({ leftOut: [], standing: [] });
    expect('otherwise' in result ? result.otherwise : []).toEqual([]);
  });
});

/** A style's compile settings that write nothing around its text. */
const PLAIN = {
  prefix: '',
  suffix: '',
  paraPrefix: '',
  deleteText: false,
  paragraphOnly: false,
  rawMarkup: false,
};

describe('stepReasons', () => {
  const styles = {
    Plain: PLAIN,
    Note: { ...PLAIN, prefix: '> ' },
    Aside: { ...PLAIN, prefix: '> ' },
  };
  const step: StepToRunBack = { bypassed: false, type: 'styles', settings: { styles } };
  const named = (touched: string[], ...words: string[]) =>
    stepReasons({ chain: [], steps: [step] }, { styles: new Set(touched), words }).map(
      ({ reason }) => reason,
    );

  it('gives the reason of a style only for a change that touches it', () => {
    expect(named([], 'a word')).toEqual([]);
    expect(named(['Plain'])).toEqual(['style-unmarked']);
    expect(named(['Aside'])).toEqual(['styles-alike']);
    expect(named([], '> a word')).toEqual(['styles-alike']);
  });
});

describe('wordReasons', () => {
  it('gives no reason for a form that the text had before the change', () => {
    const was = '[c](https://example.com "t") one';
    const now = '[c](https://example.com "t") two';
    const change = {
      part: { kind: 'text' as const, item: 'A' },
      was: { start: 0, end: was.length },
      now: { start: 0, end: now.length },
    };
    expect(wordReasons([], BoundText.of(was), now, [change], false)).toEqual([]);
    expect(wordReasons([], BoundText.of('one'), now, [change], false)).toHaveLength(1);
  });
});

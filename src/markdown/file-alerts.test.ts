import { describe, expect, it } from 'vite-plus/test';
import { blank, compiled, ingested, modelOf } from '../../test/ingested-folder.ts';
import { plainly } from '../../test/plain-ingest.ts';
import { listFormats } from '../compile/compile-format.ts';
import type { Project } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import { NO_HTML } from './markdown-refusals.ts';

/** Takes the styles of a format that a filter leaves out from the format and from the project. */
const withoutStyles =
  (format: string, leftOut: (name: string) => boolean) => async (project: Project) => {
    const { model, ...found } = (await listFormats(project)).find(({ name }) => name === format)!;
    model.styles = model.styles!.filter(({ name }) => !leftOut(name));
    project.styles = project.styles.filter(({ name }) => !leftOut(name));
    await saveProject(project, { formats: [{ ...found, model }] });
  };

/** Whether a style writes an alert of its kind. */
const isAlertStyle = (name: string) =>
  ['Note', 'Tip', 'Important', 'Warning', 'Caution'].includes(name);

/** Alerts, each with the text around it, that a compile has to give back byte for byte. */
const ALERTS: [string, string][] = [
  ['of one line', '# T\n\nBefore.\n\n> [!NOTE]\n> An alert here.\n\nAfter.\n'],
  ['that ends the file', '# T\n\n> [!NOTE]\n> One.\n'],
  ['of two lines', '# T\n\n> [!TIP]\n> One\n> more.\n\nAfter.\n'],
  ['of two paragraphs', '# T\n\n> [!WARNING]\n> One.\n>\n> Two.\n\nAfter.\n'],
  ['with a list', '# T\n\n> [!TIP]\n> * a\n> * b\n\nAfter.\n'],
  ['with an empty line after its kind', '# T\n\n> [!NOTE]\n>\n> One.\n\nAfter.\n'],
  ['with no text', '# T\n\n> [!NOTE]\n\nAfter.\n'],
  ['of a kind that no style writes', '# T\n\n> [!DANGER]\n> One.\n\nAfter.\n'],
  ['after another kind', '# T\n\n> [!NOTE]\n> One.\n\n> [!TIP]\n> Two.\n\nAfter.\n'],
  ['with bold text and code', '# T\n\n> [!NOTE]\n> A **b** and `c`.\n\nAfter.\n'],
];

/** An alert of two paragraphs, which comes in as raw markup, with this text in it. */
const partedAlert = (text: string) => `> [!WARNING]\n> One${text}.\n>\n> Two.\n`;

/** The same, with text that refers to a definition. */
const REFERRING: [string, string][] = [
  ['a footnote', `# T\n\n${partedAlert('[^1]')}\nAfter.\n\n[^1]: Note *text*.\n`],
  ['a link', `# T\n\n${partedAlert(' [docs][l]')}\nAfter.\n\n[l]: https://a.example/x\n`],
  ['a picture', `# T\n\n${partedAlert(' ![p][l]')}\nAfter.\n\n[l]: https://a.example/x.png "T"\n`],
  [
    'a footnote that the text after it refers to',
    `# T\n\n${partedAlert('[^1]')}\nAfter[^1].\n\n[^1]: Note.\n`,
  ],
  [
    'a footnote that refers to a link',
    `# T\n\n${partedAlert('[^1]')}\nAfter.\n\n[^1]: Note [d][l].\n\n[l]: https://a.example/x\n`,
  ],
  [
    'a footnote with a name of the compile, beside another',
    `# T\n\n${partedAlert('[^cf1]')}\nAfter[^b].\n\n[^cf1]: Note.\n\n[^b]: Other.\n`,
  ],
];

const FORMATS = ['GitHub', 'MultiMarkdown'];

describe.each(FORMATS)('an alert in a file that comes in for the %s format', (format) => {
  it.each(ALERTS)('stays as it is with no classification, %s', async (_, text) => {
    const held = await blank({ 'a.md': text });
    expect((await plainly(held, format)).problems).toEqual([]);
    expect(await compiled(held, format)).toEqual({ 'a.md': text });
    expect(await plainly(held, format)).toMatchObject({ edits: [], added: [] });
  });
});

describe('an alert after another of its kind in the GitHub format', () => {
  it('comes in as an alert of its own, with one empty line more between the two', async () => {
    const held = await blank({
      'a.md': '# T\n\n> [!NOTE]\n> One.\n\n> [!NOTE]\n> Two.\n\nAfter.\n',
    });
    expect((await plainly(held, 'GitHub')).problems).toEqual([]);
    expect(await compiled(held, 'GitHub')).toEqual({
      'a.md': '# T\n\n> [!NOTE]\n> One.\n\n\n> [!NOTE]\n> Two.\n\nAfter.\n',
    });
    expect(await plainly(held, 'GitHub')).toMatchObject({ edits: [], added: [] });
  });
});

/** Alerts that hold a quote mark alone on a line. */
const PARTED = ALERTS.filter(([, text]) => text.includes('>\n'));

describe.each(FORMATS)(
  'an alert with a quote mark alone, by the rules in the %s format',
  (format) => {
    it.each(PARTED)('stays as it is, %s', async (_, text) => {
      const held = await blank({ 'a.md': text });
      const { classification } = await ingested(held, format);
      expect(classification.files[0]!.otherwise).toBeUndefined();
      expect(await compiled(held, format)).toEqual({ 'a.md': text });
      const { result } = await ingested(held, format);
      expect(result).toMatchObject({ newItems: 0, changedItems: 0, leftOut: [] });
      expect(await compiled(held, format)).toEqual({ 'a.md': text });
    });
  },
);

describe.each(FORMATS)('a raw alert that refers to a definition, in the %s format', (format) => {
  it.each(REFERRING)('keeps %s', async (_, text) => {
    const held = await blank({ 'a.md': text });
    expect((await plainly(held, format)).problems).toEqual([]);
    expect(await compiled(held, format)).toEqual({ 'a.md': text });
    expect(await plainly(held, format)).toMatchObject({ edits: [], added: [] });
  });

  it('keeps a definition that a link outside refers to too', async () => {
    const text = `# T\n\n${partedAlert(' [d][l]')}\nAfter [e][l].\n\n[l]: https://a.example/x\n`;
    const held = await blank({ 'a.md': text });
    expect((await plainly(held, format)).problems).toEqual([]);
    const written = text.replace('[e][l]', '[e](https://a.example/x)');
    expect(await compiled(held, format)).toEqual({ 'a.md': written });
  });

  it('names what else in the file has no place', async () => {
    const held = await blank({ 'a.md': `${partedAlert('')}\n<div>a</div>\n` });
    const { problems, edits } = await plainly(held, format);
    expect(problems).toEqual([`a.md: "<div>a</div>" has no place. ${NO_HTML}`]);
    expect(edits).toEqual([]);
  });
});

describe('an alert that no style of the format writes', () => {
  it('comes in as raw markup with no classification, and names the style that the format gets', async () => {
    const text = ALERTS[0]![1];
    const texts = { 'a.md': text, 'b.md': text.replace('NOTE', 'TIP'), 'c.md': '# C\n\nPlain.\n' };
    const held = await blank(texts, withoutStyles('GitHub', isAlertStyle));
    const { rawStyle } = await plainly(held, 'GitHub');
    expect(rawStyle).toEqual({ style: 'Raw Markup', format: 'GitHub' });
    expect(await compiled(held)).toEqual(texts);
  });

  it('comes in as raw markup by the rules', async () => {
    const texts = Object.fromEntries(ALERTS.map(([, text], at) => [`${at}.md`, text]));
    const held = await blank(texts, withoutStyles('GitHub', isAlertStyle));
    await ingested(held);
    expect(await compiled(held)).toEqual(texts);
  });

  it('stops the ingest where the format can take no raw markup style', async () => {
    const text = ALERTS[0]![1];
    const held = await blank({ 'a.md': text });
    const { project } = await modelOf(held, 'MultiMarkdown');
    const { file } = (await listFormats(project)).find(({ name }) => name === 'MultiMarkdown')!;
    const outside = '/formats/Outside.scrformat';
    await held.files.writeAll([[outside, await held.files.promises.readFile(file)]]);
    const { problems, edits } = await plainly(held, outside);
    expect(edits).toEqual([]);
    expect(problems).toEqual([
      expect.stringMatching(/^a\.md: The compile format .* has no raw markup style/),
    ]);
  });
});

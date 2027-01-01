import { describe, expect, it } from 'vite-plus/test';
import { include } from '../../test/compile-project.ts';
import { fencedBy, project, saved, opened } from '../../test/fence-languages-project.ts';
import type { ItemSpec } from '../../test/binder-items.ts';
import { fixtureFiles, STYLES } from '../../test/fixture.ts';
import type { FixtureFiles } from '../../test/fixture.ts';
import { PARA } from '../../test/rtf-builder.ts';
import type { CompileWarning } from './compile-contents.ts';
import { compileModel } from './compile.ts';
import { listFormats } from './compile-format.ts';
import { longerCodeFences } from './code-fences.ts';
import { readFormatDesign } from './format-design.ts';
import { setFormatDesign } from './format-edit.ts';
import type { Scrformat } from './scrformat.ts';
import { readModel } from '../project/model.ts';
import { saveProject } from '../project/save.ts';

/** Code whose own text has two ``` lines, in a ```` fence, then a paragraph. */
const INNER = '````\none\n```\ntwo\n```\n````\n\nafter\n';

/** A project whose format fences its Code Block as given, with this Markdown in item A. */
async function holding(markdown: string, prefix = '```\n', suffix = '\n```\n') {
  const fixture = project(fencedBy(prefix, suffix));
  await saved(fixture, markdown);
  return fixture;
}

/** The compile's output, and what it warns of. */
async function compiled(fixture: FixtureFiles) {
  const warnings: CompileWarning[] = [];
  const output = await compileModel(await readModel(await opened(fixture)), {
    onLeftAsWritten: () => {},
    onWarning: (warning) => warnings.push(warning),
  });
  return { output, warnings };
}

/** The warning for these words after the document and line, with this fence as its fix. */
const warning = (where: string, inner: string, style: string, fence: string, item = 'A') => ({
  message: `${where}: a ${inner} line inside "${style}" ends its fence early. Use ${fence} fences in this format's fenced code styles.`,
  item,
  fix: { kind: 'longer-code-fence', format: 'Fixture Format', fence },
});

/** Makes the fix a warning offers to the project's format, and gives the styles it comes to. */
async function fixed(fixture: FixtureFiles, fence: string) {
  const { project: held } = await readModel(await opened(fixture));
  const [found] = await listFormats(held);
  await setFormatDesign(held, found!, {
    styles: longerCodeFences(readFormatDesign(found!).styles, fence),
  });
  await saveProject(held, { formats: [found!] });
  return readFormatDesign((await listFormats((await readModel(await opened(fixture))).project))[0]!)
    .styles;
}

/**
 * A project of documents A and B, each all Code Block, in a format that fences it with ```, and
 * with a style Wide fenced as given.
 */
const documents = (a: string[], b: string[], wide?: string) =>
  fixtureFiles({
    items: [a, b].map((lines, index) => ({
      id: 'AB'[index]!,
      title: 'AB'[index]!,
      text: `<$Scr_Ps::0>${lines.join(PARA)}<!$Scr_Ps::0>`,
      styles: [STYLES.codeBlock],
    })),
    format: (format) => {
      const code = format.styles!.find(({ name }) => name === 'Code Block')!;
      fencedBy('```\n', '\n```')(code, format);
      if (wide === undefined) {
        return;
      }
      format.styles!.push({
        ...code,
        name: 'Wide',
        id: 'F-WIDE',
        prefix: `${wide}\n`,
        suffix: `\n${wide}`,
      });
    },
  });

describe('a line of backticks inside a fenced code style', () => {
  it('warns once for the document, at its first line, with longer fences as the fix', async () => {
    const { output, warnings } = await compiled(await holding(INNER));
    expect(warnings).toEqual([warning('"A", line 2 and 1 more line', '```', 'Code Block', '````')]);
    // The format's own prefix and suffix, exactly: the compile picks no longer fence itself.
    expect(output).toContain('```\none\n```\ntwo\n```\n```\n\nafter');
  });

  it('names only the line when there is one, and counts more than one other as lines', async () => {
    expect((await compiled(await holding('````\n```\n````\n'))).warnings).toEqual([
      warning('"A", line 1', '```', 'Code Block', '````'),
    ]);
    expect((await compiled(await holding('````\n```\n  ```  \n```\n````\n'))).warnings).toEqual([
      warning('"A", line 1 and 2 more lines', '```', 'Code Block', '````'),
    ]);
  });

  it('finds a style for code in a language by its fence, and keeps the language in the fix', async () => {
    const fixture = await holding('````ts\none\n```\n````\n');
    expect((await compiled(fixture)).warnings).toEqual([
      warning('"A", line 2', '```', 'Code Block ts', '````'),
    ]);
    const ts = (await fixed(fixture, '````')).find(({ name }) => name === 'Code Block ts')!;
    expect([ts.prefix, ts.suffix]).toEqual(['````ts\n', '\n````\n']);
    expect((await compiled(fixture)).warnings).toEqual([]);
  });

  it('goes by the fence the style has: a ```` fence ends at ````, not ```', async () => {
    expect(
      (await compiled(await holding('`````\none\n````\n`````\n', '````\n', '\n````\n'))).warnings,
    ).toEqual([warning('"A", line 2', '````', 'Code Block', '`````')]);
    expect(
      (await compiled(await holding('````\n```\n````\n', '````\n', '\n````\n'))).warnings,
    ).toEqual([]);
  });

  it('does not warn of code with no such line, or in a format with no fenced code style', async () => {
    expect((await compiled(await holding('```\none\n```\n'))).warnings).toEqual([]);
    expect((await compiled(await holding(INNER, '~~~\n', '\n~~~\n'))).warnings).toEqual([]);
    // A fence with no line break after it has the code on its line, and a suffix must close it.
    expect((await compiled(await holding(INNER, '```', '```'))).warnings).toEqual([]);
    expect((await compiled(await holding(INNER, '```\n', '\n~~~\n'))).warnings).toEqual([]);
  });

  it('gives every document the one fence longer than any such line in the compile', async () => {
    const fixture = documents(['one', '```'], ['`````', 'two', '```']);
    expect((await compiled(fixture)).warnings).toEqual([
      warning('"A", line 2', '```', 'Code Block', '``````'),
      warning('"B", line 1 and 1 more line', '`````', 'Code Block', '``````', 'B'),
    ]);
  });

  it('never offers a fence shorter than one the format has', async () => {
    const fixture = documents(['```'], ['two'], '`````');
    expect((await compiled(fixture)).warnings).toEqual([
      warning('"A", line 1', '```', 'Code Block', '`````'),
    ]);
    const styles = (await fixed(fixture, '`````')).filter(({ name }) =>
      ['Code Block', 'Wide'].includes(name),
    );
    expect(styles.map(({ prefix, suffix }) => [prefix, suffix])).toEqual([
      ['`````\n', '\n`````'],
      ['`````\n', '\n`````'],
    ]);
  });

  it('is cleared by its fix, which writes the longer fences around the code', async () => {
    const fixture = await holding(INNER);
    await fixed(fixture, '````');
    const { output, warnings } = await compiled(fixture);
    expect(warnings).toEqual([]);
    expect(output).toContain('````\none\n```\ntwo\n```\n````\n\nafter');
  });
});

/** The styles a document here names: Code Block as `Ps::0`, and Code Span as `Cs::1`. */
const CODE = [STYLES.codeBlock, STYLES.codeSpan];

/** A document with code that the compile leaves out. */
const held = (id: string, text: string): ItemSpec => ({
  id,
  title: id,
  text,
  styles: CODE,
  include: false,
});

/** Fences Code Block with ```. */
const fenced = (format: Scrformat) =>
  fencedBy('```\n', '\n```')(
    format.styles!.find(({ name }) => name === 'Code Block')!,
    format,
  );

/** A project in a format that fences Code Block with ```, where A is compiled and B is not. */
const including = (a: string, b: string, rest: ItemSpec[] = []) =>
  fixtureFiles({
    items: [{ id: 'A', title: 'A', text: a, styles: CODE }, held('B', b), ...rest],
    format: fenced,
  });

/** Paragraphs in Code Block. */
const code = (...lines: string[]) => `<$Scr_Ps::0>${lines.join(PARA)}<!$Scr_Ps::0>`;

describe('the first line of code whose fence says more, in a document an include link brings in', () => {
  const STYLE = 'Code Block with Fence Line';

  /** What the compile warns of where A includes B, whose code starts with this line. */
  async function warnedOf(line: string) {
    const fixture = fixtureFiles({
      items: [
        { id: 'A', title: 'A', text: include('B') },
        { ...held('B', code(line, 'let x')), styles: ['S-SAID'] },
      ],
      styles: [{ name: STYLE, id: 'S-SAID', type: 'Para' }],
      format: ({ styles }) =>
        void styles!.push({
          name: STYLE,
          id: 'F-SAID',
          type: 'Para',
          prefix: '```',
          suffix: '\n```\n',
        }),
    });
    return (await compiled(fixture)).warnings;
  }

  it.each([
    ['is not in the style of the line', 'js one', 'is not in the "Fence Line" style'],
    ['has a backtick', 'js `one`', 'reads no code block after a fence with a backtick'],
  ])('names the included document where the line %s', async (_, line, said) => {
    const warnings = await warnedOf(line);
    expect(warnings).toEqual([expect.objectContaining({ item: 'B' })]);
    expect(warnings[0]!.message).toMatch(/^"B", line 1: /);
    expect(warnings[0]!.message).toContain(said);
  });
});

describe('a line of backticks in a document an include link brings in', () => {
  it('warns for the document where a layout includes it', async () => {
    const fixture = fixtureFiles({
      items: [
        { id: 'A', title: 'A', text: 'one' },
        { ...held('B', code('one', '```', 'two')), section: 'T-HEADING' },
      ],
      format: (format) => {
        fenced(format);
        const own = format.sectionLayouts.find(({ name }) => name === 'Text Section')!;
        own.titles = { prefix: { text: '<$include:B> ' } };
      },
    });
    expect((await compiled(fixture)).warnings).toEqual([
      warning('"B", line 2', '```', 'Code Block', '````', 'B'),
    ]);
  });

  it('warns for the included document, at its own line, as the compile writes it inside the fence', async () => {
    const fixture = including(
      ['before', include('B'), 'after'].join(PARA),
      code('one', '```', 'two'),
    );
    const { output, warnings } = await compiled(fixture);
    expect(warnings).toEqual([warning('"B", line 2', '```', 'Code Block', '````', 'B')]);
    expect(output).toContain('```\none\n```\ntwo\n```');
  });

  it('warns of it beside the lines of the document that includes it, with the one fence', async () => {
    const fixture = including(code('`````') + PARA + include('B'), code('one', '```', '```'));
    expect((await compiled(fixture)).warnings).toEqual([
      warning('"A", line 1', '`````', 'Code Block', '``````'),
      warning('"B", line 2 and 1 more line', '```', 'Code Block', '``````', 'B'),
    ]);
  });

  it('warns once for a document however often it is brought in, and when it is compiled too', async () => {
    const twice = including([include('B'), include('B')].join(PARA), code('```'), [
      { id: 'C', title: 'C', text: include('B') },
    ]);
    expect((await compiled(twice)).warnings).toEqual([
      warning('"B", line 1', '```', 'Code Block', '````', 'B'),
    ]);
    const compiledToo = fixtureFiles({
      items: [
        { id: 'A', title: 'A', text: include('B') },
        { id: 'B', title: 'B', text: code('one', '```'), styles: [STYLES.codeBlock] },
      ],
      format: (format) =>
        fencedBy('```\n', '\n```')(
          format.styles!.find(({ name }) => name === 'Code Block')!,
          format,
        ),
    });
    expect((await compiled(compiledToo)).warnings).toEqual([
      warning('"B", line 2', '```', 'Code Block', '````', 'B'),
    ]);
  });

  it('follows an include link inside an included document', async () => {
    const fixture = including(include('B'), `in B${PARA}${include('C')}`, [
      { id: 'C', title: 'C', text: code('```'), styles: [STYLES.codeBlock], include: false },
    ]);
    expect((await compiled(fixture)).warnings).toEqual([
      warning('"C", line 1', '```', 'Code Block', '````', 'C'),
    ]);
  });

  it('does not warn of an included line outside a fenced code style', async () => {
    const plain = `\`\`\`${PARA}${PARA}<$Scr_Cs::1>\`\`\`<!$Scr_Cs::1>`;
    const fixture = including(include('B'), `${code('one')}${PARA}${plain}`);
    expect((await compiled(fixture)).warnings).toEqual([]);
  });
});

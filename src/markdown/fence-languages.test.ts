import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import {
  compiled,
  FENCED_TS,
  fencedBy,
  markdownOf,
  opened,
  OTHER_FORMAT,
  secondFormat,
  project,
  refusalOf,
  saved,
  writeText,
} from '../../test/fence-languages-project.ts';
import { formsOf, made, save } from '../../test/editable-project.ts';
import type { FixtureFiles } from '../../test/fixture.ts';
import { readDocumentText } from '../document/document.ts';
import { readTextAsync } from '../project/files.ts';
import { readParagraphs } from '../edit/edit-pieces.ts';
import { readForEditing } from '../edit/editable.ts';
import { copyFormat } from '../compile/format-changes.ts';
import { listFormats } from '../compile/compile-format.ts';
import { readFormatDesign } from '../compile/format-design.ts';
import { writeScrformat } from '../compile/scrformat.ts';
import type { Scrformat } from '../compile/scrformat.ts';
import type { FormatStyleModel } from '../compile/scrformat-layouts.ts';
import type { ProjectStyle } from '../project/project-styles.ts';
import { saveProject } from '../project/save.ts';

/** What a format holds that a write of it would lose: text beside its elements. */
const STRAY = 'Mystery';
/** An element that scriv-tools does not know, which a write of the format keeps. */
const ELEMENT = '<Mystery/>';
const FORMAT_FILE = path.join('Settings', 'Compile Formats', 'Fixture-Format.scrformat');

/** A project whose format holds what scriv-tools does not know: text beside its elements, or `unknown`. */
async function unknownIn(
  code: (style: FormatStyleModel, format: Scrformat) => void,
  unknown = STRAY,
) {
  const fixture = project(code);
  const file = path.join(fixture.dir, FORMAT_FILE);
  const held = await readTextAsync(fixture.files.promises, file);
  await writeText(
    fixture.files,
    file,
    held.replace('</CompileFormat>', `${unknown}</CompileFormat>`),
  );
  return fixture;
}

describe('a code fence with a language', () => {
  it('becomes a style of its own, which a ``` format fences with the language', async () => {
    const fixture = project(fencedBy('```\n', '\n```\n'));
    const model = await readForEditing(await opened(fixture));
    const code = model.project.styles.find(({ name }) => name === 'Code Block')!;
    Object.assign(code, {
      fontChange: 'Face+Size',
      box: [0.5, 0.25, 1],
      shortcut: '7',
      next: code.id,
      format: readDocumentText('{\\rtf1\\ansi{\\fonttbl\\f0 Menlo;}\\f0\\fs22 Code}'),
    });
    await saved(fixture, FENCED_TS, model);
    const { project: held } = await readForEditing(await opened(fixture));
    const inLanguage = held.styles.find(({ name }) => name === 'Code Block ts')!;
    const was = held.styles.find(({ name }) => name === 'Code Block')!;
    expect(held.styles.indexOf(inLanguage)).toBe(held.styles.indexOf(was) + 1);
    expect(inLanguage).toEqual({
      name: 'Code Block ts',
      id: inLanguage.id,
      type: was.type,
      fontChange: 'Face+Size',
      box: [0.5, 0.25, 1],
      next: inLanguage.id,
      format: was.format,
    });
    expect(inLanguage.id).not.toBe(was.id);
    const [format] = await listFormats(held);
    const styles = readFormatDesign(format!).styles;
    const fenced = styles.find(({ name }) => name === 'Code Block ts')!;
    const plain = styles.find(({ name }) => name === 'Code Block')!;
    expect(styles.indexOf(fenced)).toBe(styles.indexOf(plain) + 1);
    expect(fenced).toEqual({ ...plain, id: fenced.id, name: 'Code Block ts', prefix: '```ts\n' });
    expect(await compiled(fixture)).toContain('```ts\nlet x;\n```\n');
    expect(await markdownOf(fixture)).toBe(FENCED_TS);
  });

  it('puts the language right after ~~~, keeping the suffix as it is', async () => {
    const fixture = project(fencedBy('~~~\n', '\n~~~'));
    await saved(fixture, FENCED_TS);
    const [format] = await listFormats((await readForEditing(await opened(fixture))).project);
    const fenced = readFormatDesign(format!).styles.find(({ name }) => name === 'Code Block ts');
    expect(fenced).toMatchObject({ prefix: '~~~ts\n', suffix: '\n~~~' });
    expect(await compiled(fixture)).toContain('~~~ts\nlet x;\n~~~');
  });

  it('takes the style it made back as it is, and changes no format the second time', async () => {
    const fixture = project(fencedBy('```\n', '\n```\n'));
    await saved(fixture, FENCED_TS);
    const markdown = '```ts\nlet x;\nlet y;\n```\n';
    const again = await saved(fixture, markdown);
    expect(again.formats).toBeUndefined();
    expect(await markdownOf(fixture)).toBe(markdown);
    expect(await compiled(fixture)).toContain('```ts\nlet x;\nlet y;\n```\n');
  });

  it('gives each language its own style and fence, apart from code with none', async () => {
    const fixture = project(fencedBy('```\n', '\n```\n'));
    const markdown = '```ts\nlet x;\n```\n\n```py\nx = 1\n```\n\n```\nplain\n```\n';
    await saved(fixture, markdown);
    expect(await markdownOf(fixture)).toBe(markdown);
    const text = await compiled(fixture);
    expect(text).toContain('```ts\nlet x;\n```');
    expect(text).toContain('```py\nx = 1\n```');
  });

  it('gives the style only to the formats with a Code Block', async () => {
    const fixture = project(fencedBy('```\n', '\n```\n'));
    const other = { ...(await readForEditing(await opened(fixture))).project };
    const file = path.join(fixture.dir, 'Settings', 'Compile Formats', 'Other.scrformat');
    const format = (await listFormats(other))[0]!.model;
    await writeText(
      fixture.files,
      file,
      writeScrformat({
        ...format,
        name: 'Other',
        id: 'OTHER',
        styles: format.styles!.filter(({ name }) => name !== 'Code Block'),
      }),
    );
    const { formats } = await saved(fixture, FENCED_TS);
    expect(formats!.map(({ name }) => name)).toEqual(['Fixture Format']);
  });

  it("leaves a format's own style for the language as it is, and gives no other style a fence", async () => {
    const fixture = project((style, format) => {
      fencedBy('```\n', '\n```\n')(style, format);
      format.styles!.push({ name: 'Code Block ts', id: 'F-TS', type: 'Para', prefix: '<ts>' });
    });
    const { formats } = await saved(fixture, `## Title\n\n${FENCED_TS}`);
    expect(formats).toBeUndefined();
    const { project: held } = await readForEditing(await opened(fixture));
    expect(held.styles.map(({ name }) => name)).toEqual(
      expect.arrayContaining(['Heading 2', 'Code Block ts']),
    );
    const styles = readFormatDesign((await listFormats(held))[0]!).styles;
    expect(styles.filter(({ name }) => name.startsWith('Code Block ts'))).toEqual([
      expect.objectContaining({ id: 'F-TS', prefix: '<ts>' }),
    ]);
    expect(styles.map(({ name }) => name)).not.toContain('Heading 2');
  });

  it('refuses a format whose Code Block is a tab indent, naming the format', async () => {
    const fixture = project((style) => {
      style.prefix = '';
      style.suffix = '';
    });
    expect(await refusalOf(fixture)).toEqual({
      edits: [],
      problems: [
        'A [A].md: The compile format "Fixture Format" indents its "Code Block" by a tab, as its code blocks style, with no fence for a language to follow: take the language off the fence to import its code without it.',
      ],
      added: [],
      renames: [],
    });
    expect(
      (await readForEditing(await opened(fixture))).project.styles.map(({ name }) => name),
    ).not.toContain('Code Block ts');
  });

  it("refuses a format whose Code Block's fence has no line break after it, saying what to change", async () => {
    const fixture = project(() => {});
    expect((await refusalOf(fixture)).problems).toEqual([
      'A [A].md: The compile format "Fixture Format": its "Code Block" prefix has no line break after the fence, so no language can follow it. In the compile format, add a line break after ``` in the "Code Block" style\'s prefix, and one before ``` in its suffix.',
    ]);
  });

  it('refuses a format it cannot write before any edit, naming what it holds', async () => {
    const fixture = await unknownIn(fencedBy('```\n', '\n```\n'));
    const before = (await readForEditing(await opened(fixture))).project.styles;
    const result = await refusalOf(fixture);
    expect(result).toEqual({
      edits: [],
      problems: [
        `A [A].md: The compile format "Fixture Format" holds text beside the elements of CompileFormat, which scriv-tools does not know. A write of the format would lose it, so scriv-tools cannot give it a language's style: take the language off the fence to import its code without it.`,
      ],
      added: [],
      renames: [],
    });
    expect((await readForEditing(await opened(fixture))).project.styles).toEqual(before);
    expect((await refusalOf(fixture, '```\nlet x;\n```\n')).problems).toEqual([]);
  });

  it('takes an edited item in beside a format that the compile cannot read', async () => {
    const fixture = await unknownIn(fencedBy('```\n', '\n```\n'));
    const model = await readForEditing(await opened(fixture));
    const forms = await formsOf(model, ['A']);
    await save(model, made(await forms.markdownEdits(forms.markdown.replace('old', '> new'))));
    expect(await markdownOf(fixture)).toBe('> new\n');
  });

  it('gives a format that holds an element it does not know the style, and keeps the element', async () => {
    const fixture = await unknownIn(fencedBy('```\n', '\n```\n'), ELEMENT);
    await saved(fixture, FENCED_TS);
    const held = await readTextAsync(fixture.files.promises, path.join(fixture.dir, FORMAT_FILE));
    expect(held).toContain(ELEMENT);
    expect(held).toContain('Code Block ts');
    expect(await styleOfA(fixture)).toEqual(['Code Block ts']);
  });

  it('takes a language in when the format it cannot write already has its style', async () => {
    const fixture = await unknownIn((style, format) => {
      fencedBy('```\n', '\n```\n')(style, format);
      format.styles!.push({ name: 'Code Block ts', id: 'F-TS', type: 'Para', prefix: '<ts>' });
    });
    const { problems, formats } = await refusalOf(fixture);
    expect(problems).toEqual([]);
    expect(formats).toBeUndefined();
  });
});

/** Code in a language whose name could be a style's own words. */
const FENCED_WIDE = '```Wide\nlet x;\n```\n';

/** The text of the other format's file. */
const otherFile = ({ dir, files }: FixtureFiles) =>
  readTextAsync(files.promises, path.join(dir, OTHER_FORMAT));

describe('a format that the compile does not use and that takes no language', () => {
  const fence = fencedBy('```\n', '\n```\n');
  const without = 'So it has no "Code Block ts", and code in that style compiles with no fence.';

  type Other = Parameters<typeof secondFormat>[1];

  /** A project with a fence in the format that it compiles with, and another format as given. */
  async function besides(change: Other, unread?: boolean) {
    const fixture = project(fence);
    const text = await secondFormat(await opened(fixture), change, unread);
    await writeText(fixture.files, path.join(fixture.dir, OTHER_FORMAT), text);
    return fixture;
  }

  it.each([
    [
      'holds what scriv-tools does not know',
      () => {},
      true,
      `The compile format "Other" holds text beside the elements of CompileFormat, which scriv-tools does not know. A write of the format would lose it, so scriv-tools cannot give it a language's style. ${without}`,
    ],
    [
      'has no fence',
      (style: FormatStyleModel) => void (style.prefix = ''),
      false,
      `The compile format "Other" writes no fence on a line of its own before its "Code Block" for a language to follow. ${without}`,
    ],
  ])('keeps what it has where it %s, and the ingest says so', async (_, change, unread, said) => {
    const fixture = await besides(change, unread);
    const before = await otherFile(fixture);
    const { formats, passedOver } = await saved(fixture, FENCED_TS);
    expect(formats!.map(({ name }) => name)).toEqual(['Fixture Format']);
    expect(passedOver).toEqual([said]);
    expect(await otherFile(fixture)).toBe(before);
    expect(await compiled(fixture)).toContain('```ts\nlet x;\n```');
  });

  it('keeps its bytes where its file is no compile format, and the ingest says why', async () => {
    const fixture = await besides(() => {});
    const file = path.join(fixture.dir, OTHER_FORMAT);
    const damaged = (await otherFile(fixture)).replace('</CompileFormat>', '');
    await writeText(fixture.files, file, damaged);
    const { formats, passedOver } = await saved(fixture, FENCED_TS);
    expect(formats!.map(({ name }) => name)).toEqual(['Fixture Format']);
    expect(passedOver).toEqual([
      expect.stringMatching(
        /Other\.scrformat is not well-formed XML, .* So it takes no "Code Block ts" style\.$/s,
      ),
    ]);
    expect(await otherFile(fixture)).toBe(damaged);
  });

  it('is named once for two languages where its file is no compile format', async () => {
    const fixture = await besides(() => {});
    await writeText(fixture.files, path.join(fixture.dir, OTHER_FORMAT), '<CompileFormat>');
    const { passedOver } = await saved(fixture, `${FENCED_TS}\n${FENCED_WIDE}`);
    expect(passedOver).toEqual([
      expect.stringMatching(/So it takes no "Code Block ts", "Code Block Wide" styles\.$/),
    ]);
  });

  it('stops the ingest where the damaged file is the format that the project compiles with', async () => {
    const fixture = await besides(() => {});
    const file = path.join(fixture.dir, FORMAT_FILE);
    const text = await readTextAsync(fixture.files.promises, file);
    await writeText(fixture.files, file, text.replace('</CompileFormat>', ''));
    await expect(refusalOf(fixture)).rejects.toThrow('is not well-formed XML');
  });

  it('is passed over with no word where it has the style, or the project had it before', async () => {
    const holding = await besides((style, format) => {
      style.prefix = '';
      format.styles!.push({ name: 'Code Block ts', id: 'F-TS', type: 'Para' });
    });
    expect((await saved(holding, FENCED_TS)).passedOver).toBeUndefined();
    const again = await besides(() => {}, true);
    await saved(again, FENCED_TS);
    expect((await saved(again, `new\n\n${FENCED_TS}`)).passedOver).toBeUndefined();
  });

  it('stops the ingest where the project does not say which format it compiles with', async () => {
    const fixture = await besides(() => {}, true);
    const model = await readForEditing(await opened(fixture));
    model.project.compileSettings!.lastUsedFormats = {};
    await saveProject(model.project);
    expect((await refusalOf(fixture)).problems).toEqual([
      expect.stringContaining('The compile format "Other" holds text beside the elements'),
    ]);
  });
});

/** Item A's one paragraph's style, read again from the project. */
async function styleOfA(fixture: FixtureFiles) {
  const { project: held, documents } = await readForEditing(await opened(fixture));
  return readParagraphs(held, await documents.promises.text('A')).map(({ style }) => style);
}

/** Changes a project style as given and saves the project. */
async function restyled(
  fixture: FixtureFiles,
  name: string,
  change: (style: ProjectStyle) => void,
) {
  const model = await readForEditing(await opened(fixture));
  change(model.project.styles.find((style) => style.name === name)!);
  await saveProject(model.project);
}

describe('a style named for a language', () => {
  it("still fences its code when the Code Block's look changes, and imports back as it is", async () => {
    const fixture = project(fencedBy('```\n', '\n```\n'));
    await saved(fixture, FENCED_TS);
    await restyled(fixture, 'Code Block', (code) => {
      code.fontChange = 'Face+Size';
      code.format = readDocumentText('{\\rtf1\\ansi{\\fonttbl\\f0 Courier;}\\f0\\fs30 Code}');
    });
    expect(await markdownOf(fixture)).toBe(FENCED_TS);
    const styles = (await readForEditing(await opened(fixture))).project.styles;
    const again = await saved(fixture, FENCED_TS);
    expect(again).toEqual({ edits: [], problems: [], added: [], renames: [], fileOf: new Map() });
    expect((await readForEditing(await opened(fixture))).project.styles).toEqual(styles);
  });

  const failing: [string, (style: ProjectStyle) => void][] = [
    ['has a shortcut', (style) => Object.assign(style, { shortcut: '8' })],
    ['takes another style next', (style) => delete style.next],
    ['is not of the Code Block type', (style) => Object.assign(style, { type: 'Para' })],
  ];

  it.each(failing)('is a styled paragraph, and no fence, when it %s', async (_, change) => {
    const fixture = project(fencedBy('```\n', '\n```\n'));
    await saved(fixture, FENCED_WIDE);
    expect(await markdownOf(fixture)).toBe(FENCED_WIDE);
    await restyled(fixture, 'Code Block Wide', change);
    expect(await markdownOf(fixture)).toBe('let x;\n');
    expect(await styleOfA(fixture)).toEqual(['Code Block Wide']);
  });

  it('is no fence when the project has no Code Block to take its type from', async () => {
    const fixture = project(fencedBy('```\n', '\n```\n'));
    await saved(fixture, FENCED_WIDE);
    await restyled(fixture, 'Code Block', (code) => Object.assign(code, { name: 'Code' }));
    expect(await markdownOf(fixture)).toBe('let x;\n');
  });

  it('refuses a fence naming a style that is not one for code in that language, naming it', async () => {
    const fixture = project(fencedBy('```\n', '\n```\n'));
    await saved(fixture, FENCED_WIDE);
    await restyled(fixture, 'Code Block Wide', (style) => Object.assign(style, { shortcut: '8' }));
    const before = (await readForEditing(await opened(fixture))).project.styles;
    expect(await refusalOf(fixture, '```Wide\nlet y;\n```\n')).toEqual({
      edits: [],
      problems: [
        'A [A].md: Its code fence is tagged "Wide", and the project\'s "Code Block Wide" style is not one for code in it. A style for code has no shortcut, takes itself as its next style and is of "Code Block"\'s type. Take the tag off the fence to import its code without it.',
      ],
      added: [],
      renames: [],
    });
    expect(await markdownOf(fixture)).toBe('let x;\n');
    expect((await readForEditing(await opened(fixture))).project.styles).toEqual(before);
  });
});

/** Writes a project format named Other, as the fixture's is but for its styles. */
async function otherFormat(
  fixture: FixtureFiles,
  styles: (held: FormatStyleModel[]) => FormatStyleModel[],
) {
  const formats = await listFormats((await readForEditing(await opened(fixture))).project);
  const { model: format } = formats.find(({ name }) => name === 'Fixture Format')!;
  await writeText(
    fixture.files,
    path.join(fixture.dir, 'Settings', 'Compile Formats', 'Other.scrformat'),
    writeScrformat({ ...format, name: 'Other', id: 'OTHER', styles: styles(format.styles!) }),
  );
}

/** The project's format of a name, copied under another and saved; the copy's style names. */
async function copied(fixture: FixtureFiles, from: string, name: string) {
  const { project: held } = await readForEditing(await opened(fixture));
  await saveProject(held, await copyFormat(held, name, from));
  const copy = (await listFormats((await readForEditing(await opened(fixture))).project)).find(
    (format) => format.name === name,
  )!;
  return readFormatDesign(copy).styles;
}

describe('a format copied after a language has its style', () => {
  it('gets the style, so compiling with the copy keeps the language', async () => {
    const fixture = project(fencedBy('```\n', '\n```\n'));
    await saved(fixture, FENCED_TS);
    await otherFormat(fixture, (styles) => styles.filter(({ name }) => name !== 'Code Block ts'));
    const styles = await copied(fixture, 'Other', 'Copy');
    const plain = styles.find(({ name }) => name === 'Code Block')!;
    const fenced = styles.find(({ name }) => name === 'Code Block ts')!;
    expect(styles.indexOf(fenced)).toBe(styles.indexOf(plain) + 1);
    expect(fenced).toEqual({ ...plain, id: fenced.id, name: 'Code Block ts', prefix: '```ts\n' });
    expect(await compiled(fixture)).toContain('```ts\nlet x;\n```\n');
  });

  it('gets none for a style that is not one for code in its language', async () => {
    const fixture = project(fencedBy('```\n', '\n```\n'));
    await saved(fixture, FENCED_WIDE);
    await restyled(fixture, 'Code Block Wide', (style) => Object.assign(style, { shortcut: '8' }));
    await otherFormat(fixture, (styles) => styles.filter(({ name }) => name !== 'Code Block Wide'));
    expect((await copied(fixture, 'Other', 'Copy')).map(({ name }) => name)).not.toContain(
      'Code Block Wide',
    );
  });

  it('gets none when it has no Code Block, or one no language can follow', async () => {
    const fixture = project(fencedBy('```\n', '\n```\n'));
    await saved(fixture, FENCED_TS);
    await otherFormat(fixture, (styles) =>
      styles.filter(({ name }) => !name.startsWith('Code Block')),
    );
    expect((await copied(fixture, 'Other', 'Copy')).map(({ name }) => name)).not.toContain(
      'Code Block ts',
    );
    await otherFormat(fixture, (styles) =>
      styles
        .filter(({ name }) => name !== 'Code Block ts')
        .map((style) => (style.name === 'Code Block' ? { ...style, prefix: '```ts\n' } : style)),
    );
    expect((await copied(fixture, 'Other', 'Again')).map(({ name }) => name)).not.toContain(
      'Code Block ts',
    );
  });
});

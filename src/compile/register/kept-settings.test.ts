import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles } from '../../../test/fixture.ts';
import { compileModel } from '../compile.ts';
import { readFormatFile, writeFormat } from '../compile-format.ts';
import { readFormatDesign } from '../format-design.ts';
import { setFormatDesign } from '../format-edit.ts';
import { readTextAsync } from '../../project/files.ts';
import { readModel } from '../../project/model.ts';
import { openInMemory } from '../../project/project.ts';
import type { CompileWarning } from '../compile-contents.ts';

/** What Scrivener writes that the schema does not read, and that changes nothing in Markdown. */
const ADDED = [
  // An attribute before one the schema reads, which stays before it.
  ['<Before Type="Double"/>', '<Before RespectIndents="Yes" Type="Double"/>'],
  // An element with CDATA, and one written open and closed.
  [
    '    </Transformations>',
    [
      '        <ConvertUnderlineToItalics></ConvertUnderlineToItalics>',
      '    </Transformations>',
    ].join('\n'),
  ],
  [
    '    <MMD>',
    [
      '    <PlainText>',
      '        <Extension>txt</Extension>',
      '        <ImageString><![CDATA[[image]]]></ImageString>',
      '    </PlainText>',
      '    <MMD>',
    ].join('\n'),
  ],
  // An attribute of an element that holds only text, which the element around it keeps.
  [
    '<BlankLineSeparator SkipStyles="Yes"></BlankLineSeparator>',
    '<BlankLineSeparator SkipStyles="Yes"></BlankLineSeparator>\n            <UppercasedFirstWords SmallCaps="Yes">0</UppercasedFirstWords>',
  ],
  // An attribute of a replacement row, which the window does not show.
  ['<Replacement>', '<Replacement Variable="No">'],
] as const;

/** A project whose format holds what `ADDED` adds, and the format's file as it holds it. */
async function holding() {
  const { dir, files } = fixtureFiles({
    items: [{ id: 'A', title: 'First', text: 'one' }],
    format: (model) => void (model.replacements = [{ replace: 'one', with: '1' }]),
  });
  const file = path.join(dir, 'Settings', 'Compile Formats', 'Fixture-Format.scrformat');
  let held = await readTextAsync(files.promises, file);
  const plain = held;
  for (const [from, to] of ADDED) {
    expect(held).toContain(from);
    held = held.replace(from, to);
  }
  await files.writeAll([[file, new TextEncoder().encode(held)]]);
  return { dir, files, file, held, plain, project: await openInMemory(dir, files) };
}

describe('a format with settings that its schema keeps and does not read', () => {
  it('writes each one back, byte for byte', async () => {
    const { file, files, held } = await holding();
    expect(writeFormat(await readFormatFile(file, files.promises))).toBe(held);
  });

  it('compiles as it does without them, and says nothing of them', async () => {
    const { project, dir, files, file, plain } = await holding();
    const warnings: CompileWarning[] = [];
    const onWarning = (warning: CompileWarning) => void warnings.push(warning);
    const text = await compileModel(await readModel(project), { onWarning });
    await files.writeAll([[file, new TextEncoder().encode(plain)]]);
    expect(text).toBe(await compileModel(await readModel(await openInMemory(dir, files))));
    expect(warnings).toEqual([]);
  });

  it('keeps each one through a change of the design', async () => {
    const { project, file, files } = await holding();
    const found = await readFormatFile(file, files.promises);
    const design = readFormatDesign(found);
    await setFormatDesign(project, found, {
      folderSeparators: { ...design.folderSeparators, before: 'Single' },
      replacements: [...design.replacements, { replace: 'two', with: '2' }],
    });
    const written = writeFormat(found);
    expect(written).toContain('<Before RespectIndents="Yes" Type="Single"/>');
    expect(written).toContain('<Replacement Variable="No">');
    expect(written).toContain('<UppercasedFirstWords SmallCaps="Yes">0</UppercasedFirstWords>');
    expect(written).toContain('<ImageString><![CDATA[[image]]]></ImageString>');
  });
});

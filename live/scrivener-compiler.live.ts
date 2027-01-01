/**
 * The register against the Scrivener installed on this computer. It reads the labels of the compile
 * window out of the app's interface files, and compiles a small project with each format that the
 * app ships. The tests check the register against itself and against the schemas, so only this
 * check shows what a new version of Scrivener adds, renames or takes away.
 *
 * It must show: each label of a setting in the compile window is a label of a register entry or
 * text of the window that sets nothing, each label that the register gives is in the window, and each
 * shipped format compiles for each of its file types, or stops on a setting that the register names.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles } from '../test/fixture.ts';
import { compileModel } from '../src/compile/compile.ts';
import { readFormatFile } from '../src/compile/compile-format.ts';
import { fileTypesOf } from '../src/compile/file-type.ts';
import type { FileType } from '../src/compile/file-type.ts';
import { SETTINGS } from '../src/compile/register/register.ts';
import { WINDOW_TEXT } from '../src/compile/register/window-text.ts';
import { readModel } from '../src/project/model.ts';
import { openInMemory } from '../src/project/project.ts';
import { NO_WAY_PAST, UnsupportedError } from '../src/project/unsupported.ts';
import { nibTexts } from './nib-archive.ts';
import type { NibText } from './nib-archive.ts';

/** The resources of the installed Scrivener. */
const RESOURCES = '/Applications/Scrivener.app/Contents/Resources';

/** The interface files of the compile window: the compile panel, the format designer and its sheets. */
const COMPILE_NIBS = [
  'CompileDraft',
  'CompileFormatEditorView',
  'CompileSectionsLayoutChooser',
  'ToCSheet',
];

/** The folder of the formats that the app ships. */
const SHIPPED_FORMATS = path.join(RESOURCES, 'Default Support Folder', 'CompileFormats');

/** The keys under which a control holds its text. */
const TEXT_KEYS = new Set(['NSContents']);

/** Whether a text is a label of a setting: a checkbox's title, or a field's label, which ends in a colon. */
const isLabel = ({ className, text }: NibText) =>
  className === 'NSButtonCell' || (className === 'NSTextFieldCell' && text.trim().endsWith(':'));

/** The labels of the settings that one interface file shows. */
const labelsIn = (nib: string) =>
  nibTexts(fs.readFileSync(path.join(RESOURCES, 'Base.lproj', `${nib}.nib`)), TEXT_KEYS)
    .filter(isLabel)
    .map(({ text }) => text.trim());

/** Each label of the compile window. */
const WINDOW = new Set(COMPILE_NIBS.flatMap(labelsIn));

/** Each label that the register gives, with the text of the window that sets nothing. */
const REGISTERED = new Set([
  ...[...SETTINGS.values()].flatMap(({ labels = [] }) => labels),
  ...WINDOW_TEXT.keys(),
]);

/**
 * A project of two documents in memory, with a shipped format beside the fixture's own, compiled for
 * a file type. A format with no Markdown type names none, and stops.
 */
async function compiledWith(file: string, fileType: FileType | undefined) {
  const { dir, files } = fixtureFiles({
    items: [
      { id: 'A', title: 'First', text: 'one' },
      { id: 'B', title: 'Second', text: 'two' },
    ],
  });
  const held = path.join(dir, 'Settings', 'Compile Formats', path.basename(file));
  await files.writeAll([[held, fs.readFileSync(file)]]);
  const { name } = await readFormatFile(file);
  const project = await openInMemory(dir, files);
  return await compileModel(await readModel(project, { format: name, fileType }));
}

/** What a compile with a shipped format ends in: its text, or the stop or error that it gave. */
async function outcomeOf(file: string, fileType: FileType | undefined): Promise<string | Error> {
  try {
    return await compiledWith(file, fileType);
  } catch (error) {
    return error instanceof Error ? error : new Error(String(error));
  }
}

/** The outcome of a shipped format for each type of Markdown that it compiles to, one at a time. */
async function outcomesOf(file: string) {
  const { model } = await readFormatFile(file);
  const types = fileTypesOf(model);
  const outcomes = [];
  for (const type of types.length > 0 ? types : [undefined]) {
    const name = `${path.basename(file)} for ${type ?? 'no Markdown'}`;
    outcomes.push({ name, outcome: await outcomeOf(file, type) });
  }
  return outcomes;
}

/** Whether a compile stopped on something that the register does not name. */
const stopsUnnamed = (outcome: string | Error) =>
  typeof outcome !== 'string' &&
  (!(outcome instanceof UnsupportedError) ||
    (outcome.message.includes(NO_WAY_PAST) && !outcome.message.includes('the setting “')));

describe('the register against the installed Scrivener', () => {
  it('names each label of a setting that the compile window shows', () => {
    expect([...WINDOW].filter((label) => !REGISTERED.has(label))).toEqual([]);
  });

  it('gives no label that the compile window does not show', () => {
    expect([...REGISTERED].filter((label) => !WINDOW.has(label))).toEqual([]);
  });

  it('compiles each format that Scrivener ships for each of its file types, or stops on a setting that it names', async () => {
    const files = fs
      .readdirSync(SHIPPED_FORMATS)
      .filter((file) => file.endsWith('.scrformat'))
      .map((file) => path.join(SHIPPED_FORMATS, file));
    // One project in memory at a time, not one for each format and type.
    const unnamed: string[] = [];
    for (const file of files) {
      for (const { name, outcome } of await outcomesOf(file)) {
        if (stopsUnnamed(outcome)) {
          unnamed.push(`${name}: ${String(outcome)}`);
        }
      }
    }
    expect(files.length).toBeGreaterThan(0);
    expect(unnamed).toEqual([]);
  });
});

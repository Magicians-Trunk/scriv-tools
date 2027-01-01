/**
 * What scriv-tools makes of its own, against the files that Scrivener wrote. The originals stay
 * outside the repository, in the folder that `SCRIVENER_ORIGINALS` names. With no such folder, the
 * check fails.
 *
 * It must show: a new format, the stock code block and the blank project hold what Scrivener's do,
 * but for the differences that this file lists by name. Each fixture has the items, the texts, their
 * looks and the compile of the project that Scrivener saved, but for those too. A rewrite of each text that Scrivener wrote keeps
 * it, and a fixture or a small case of the tests has each run of control words in it.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { formatFace, textFace } from '../src/compare/format-face.ts';
import { documentFaces } from '../src/compare/paragraph-faces.ts';
import { compileModel } from '../src/compile/compile.ts';
import { listFormats } from '../src/compile/compile-format.ts';
import { designedAs } from '../src/compile/format-files.ts';
import { newFormatModel } from '../src/compile/new-format-model.ts';
import { scrformat, writeScrformat } from '../src/compile/scrformat.ts';
import { projectDocuments } from '../src/document/document.ts';
import type { DocumentText } from '../src/document/document.ts';
import { sampleOf } from '../src/document/sample-look.ts';
import { stockCodeBlock } from '../src/project/blank/blank-styles.ts';
import { blankTemplate } from '../src/project/blank/blank-template.ts';
import { latin1Text, utf8Text } from '../src/project/files.ts';
import { readModel } from '../src/project/model.ts';
import { flatten, openInMemory } from '../src/project/project.ts';
import type { Project } from '../src/project/project.ts';
import { UnsupportedError } from '../src/project/unsupported.ts';
import { markupText } from '../src/rtf/markup.ts';
import { randomIds } from '../src/project/project-ids.ts';
import { stylesFile } from '../src/project/project-styles.ts';
import { readTemplate } from '../src/project/template.ts';
import { newUnread } from '../src/xml/xml-codec.ts';
import { parseXml } from '../src/xml/xml.ts';
import { heldFixture, heldFolder, heldProject } from '../test/held-fixture.ts';
import { describeFiles, descriptionOf } from '../test/described-files.ts';
import { DESCRIBED, MADE_FIXTURES } from '../test/made-fixtures.ts';
import { keepsAround, readsTheSame, staysAsItIs } from '../test/rewrite-checks.ts';
import { runsOfRtf, SCRIVENER_RTF } from '../test/scrivener-rtf.ts';
import { formsOf, SCRIVENER_FORMS, SCRIVENER_PROJECTS } from '../test/scrivener-forms.ts';

const ORIGINALS = process.env['SCRIVENER_ORIGINALS'] ?? '';
const PACKAGE = path.join(ORIGINALS, 'packages/scriv-tools');
if (ORIGINALS === '' || !fs.existsSync(PACKAGE)) {
  throw new Error(
    `SCRIVENER_ORIGINALS names no folder of the files that Scrivener wrote: "${ORIGINALS}". Set it to the folder that holds packages/scriv-tools of the originals.`,
  );
}

/** The made fixtures that are whole projects. */
const PROJECTS = [...MADE_FIXTURES.keys()].filter((name) => name.endsWith('.scriv'));

const FIXTURES = path.join(PACKAGE, 'test/fixtures');
const OUR_FIXTURES = path.join(import.meta.dirname, '../test/fixtures');

const NEW_FORMAT = path.join(
  FIXTURES,
  'sitting-new-format.scriv/Settings/Compile Formats/Sitting New Format.scrformat',
);
const STOCK_STYLES = path.join(PACKAGE, 'src/project/blank/stock-styles.xml');
const BLANK = path.join(PACKAGE, 'src/project/blank/blank.scrivtemplate');

const read = (file: string) => fs.readFileSync(file, 'utf8');

/**
 * A file's lines, but for the two that say only which macOS wrote the RTF: its version, and the
 * table of exact colors where it holds none.
 */
const linesOf = (text: string) =>
  text
    .replaceAll(/\\cocoartf\d+/g, '')
    .split('\n')
    .filter((line) => line !== String.raw`{\*\expandedcolortbl;;}`);

/** The lines of one text that the other does not hold, each once. */
function onlyIn(one: string, other: string) {
  const held = new Set(linesOf(other));
  return [...new Set(linesOf(one))].filter((line) => !held.has(line));
}

const UUID = /[0-9A-F]{8}(?:-[0-9A-F]{4}){3}-[0-9A-F]{12}/g;
const DATE = /\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} [+-]\d{4}/g;

/** A file's lines, with each ID by its place among them, and no date. */
function linesApart(text: string): string[] {
  const ids: string[] = [];
  const numbered = (id: string) => {
    if (!ids.includes(id)) {
      ids.push(id);
    }
    return `ID ${ids.indexOf(id)}`;
  };
  return linesOf(text.replaceAll(DATE, 'DATE').replaceAll(UUID, numbered));
}

/** Files of Scrivener's blank project that ours leaves out: a preview for the Finder. */
const NOT_MADE = ['QuickLook/Preview.html'];

/** What a file of Scrivener's blank project says otherwise than ours, and what ours says there. */
interface Difference {
  file: string;
  theirs: string;
  ours: string;
}

/** Each difference of the blank project, by its name. IDs, dates and the macOS version don't count. */
const DIFFERENCES: Readonly<Record<string, Difference>> = {
  'the category that the template was in': {
    file: 'Settings/templateinfo.xml',
    theirs: '<Category Custom="GrimSpec">',
    ours: '<Category>',
  },
  'the row that was open in the outline': {
    file: 'Settings/ui.plist',
    theirs:
      '\t<dict>\n\t\t<key>ID 0</key>\n\t\t<dict>\n\t\t\t<key>Row</key>\n\t\t\t<integer>-1</integer>\n\t\t</dict>\n\t</dict>',
    ours: '\t<dict/>',
  },
  "the window's place on the screen": {
    file: 'Settings/ui.plist',
    theirs: '\t<key>mainWindowFrame</key>\n\t<string>1252 420 1000 678 0 0 2560 1415 </string>\n',
    ours: '',
  },
};

/** The files of the blank project that hold samples as RTF, which the looks compare. */
const WITH_LOOKS = /\.scrformat$|styles\.xml$/;

/** Each RTF text of a folder, those in its styles and formats too, once, with a file that holds it. */
function textsIn(folder: string): Map<string, string> {
  const texts = new Map<string, string>();
  for (const file of fs.readdirSync(folder, { recursive: true, encoding: 'utf8' })) {
    if (/\.(?:rtf|xml|scrformat)$/.test(file)) {
      const source = latin1Text(new Uint8Array(fs.readFileSync(path.join(folder, file))));
      const held = file.endsWith('.rtf')
        ? [source]
        : [...source.matchAll(/<!\[CDATA\[(\{\\rtf1[\s\S]*?)\]\]>/g)].map(([, text]) => text!);
      for (const text of held) {
        texts.set(text, texts.get(text) ?? file);
      }
    }
  }
  return texts;
}

/** The model of a format's file. */
const formatOf = (text: string) =>
  scrformat.read(parseXml(text, scrformat.name, scrformat.ordered)!, newUnread());

/** Each style of a styles file as a person sees it, by its name. */
function stylesOf(text: string) {
  const { styles } = stylesFile.read(parseXml(text, stylesFile.name)!, newUnread());
  const names = new Map(styles.map(({ id, name }) => [id, name]));
  return styles.map(({ id: _id, next, format, ...style }) => ({
    ...style,
    next: next && names.get(next),
    format: textFace(format),
  }));
}

/** A picture's size on the page, in twips. */
const PRINTED = /\\picwgoal\d+\\pichgoal\d+/;

/** A picture by its size on the page. The rich text project's picture is one of our own. */
const heldFace = (held: unknown) =>
  typeof held === 'object' && held !== null && 'rtf' in held
    ? PRINTED.exec(String(held.rtf))?.[0]
    : held;

/** What a person sees of a text: its paragraphs' formatting, and its runs' looks. */
const looksOf = (project: Project, text: DocumentText) =>
  documentFaces(project, text).map(({ format, looks }, at) => ({
    words: markupText(text.paragraphs[at]!.content),
    format,
    looks: looks.map(({ held, ...look }) => ({ ...look, held: heldFace(held) })),
  }));

/** What a project compiles to with a format, or what stops the compile. */
async function compiledWith(project: Project, format: string, now: Date): Promise<string> {
  try {
    return await compileModel(await readModel(project, format), { now });
  } catch (error) {
    if (error instanceof UnsupportedError) {
      return error.message;
    }
    throw error;
  }
}

/** Each item of a project by its place: its kind, its title, and its text with its looks. */
async function itemsOf(project: Project) {
  const documents = projectDocuments(project.dir, project.files);
  const items = [];
  for (const { id, type, title, children: inside } of flatten(project.binder)) {
    const text = looksOf(project, await documents.promises.text(id));
    items.push({ type, title, inside: inside.length, text });
  }
  return items;
}

describe("what scriv-tools makes, against Scrivener's files", () => {
  it('is a new format that differs only in the CSS for scripts, which ours leaves out', () => {
    const theirs = read(NEW_FORMAT);
    const { name, id } = scrformat.read(
      parseXml(theirs, scrformat.name, scrformat.ordered)!,
      newUnread(),
    );
    const ours = writeScrformat(newFormatModel(name, id));
    const settings = onlyIn(theirs, ours).filter(
      (line) => !/^\s*(?:<ScriptSettings|\.)/.test(line),
    );
    expect(settings).toEqual([]);
    // The write leaves out the script settings of a format that has no CSS for scripts.
    expect(onlyIn(ours, theirs)).toEqual([]);
  });

  it('is a code block style with the same look', () => {
    const { styles } = stylesFile.read(parseXml(read(STOCK_STYLES), stylesFile.name)!, newUnread());
    const theirs = styles.find(({ name }) => name === 'Code Block')!;
    const ours = stockCodeBlock(randomIds);
    expect({ type: ours.type, fontChange: ours.fontChange, goesOn: ours.next === ours.id }).toEqual(
      { type: theirs.type, fontChange: theirs.fontChange, goesOn: theirs.next === theirs.id },
    );
    expect(ours.format.paragraphs).toEqual(theirs.format.paragraphs);
    expect(ours.format.paragraphs).not.toEqual(
      sampleOf({ font: 'Menlo-Regular', size: 11 }).paragraphs,
    );
  });

  it('is a blank project of the same files, but for the differences listed', async () => {
    const { files: theirs } = await readTemplate(BLANK);
    const { files: ours } = blankTemplate();
    const made = [...theirs.keys()].filter((file) => !NOT_MADE.includes(file));
    expect([...ours.keys()].toSorted()).toEqual(made.toSorted());
    const apart = made.filter((file) => !WITH_LOOKS.test(file));
    expect(apart).toContain('Settings/compile.xml');
    const found = new Set<string>();
    for (const file of apart) {
      let text = linesApart(utf8Text(theirs.get(file)!).text).join('\n');
      for (const [name, difference] of Object.entries(DIFFERENCES)) {
        if (difference.file === file && text.includes(difference.theirs)) {
          text = text.replace(difference.theirs, difference.ours);
          found.add(name);
        }
      }
      expect({ file, lines: text.split('\n') }).toEqual({
        file,
        lines: linesApart(utf8Text(ours.get(file)!).text),
      });
    }
    expect([...found]).toEqual(Object.keys(DIFFERENCES));
  });

  it('is a blank project whose styles and formats look the same', async () => {
    const { files: theirs } = await readTemplate(BLANK);
    const { files: ours } = blankTemplate();
    const [their, our] = [theirs, ours].map(
      (files) => utf8Text(files.get('Files/styles.xml')!).text,
    );
    expect(stylesOf(our!)).toEqual(stylesOf(their!));
    const formats = [...theirs.keys()].filter((file) => file.endsWith('.scrformat'));
    expect(formats).toHaveLength(3);
    for (const file of formats) {
      const model = formatOf(utf8Text(theirs.get(file)!).text);
      const copy = { name: model.name, id: model.id, model };
      const designed = designedAs(copy, formatOf(utf8Text(ours.get(file)!).text));
      expect({ file, face: JSON.parse(formatFace(designed)) }).toEqual({
        file,
        face: JSON.parse(formatFace(model)),
      });
    }
  });

  it('is a rewrite that keeps each text', () => {
    const texts = [...textsIn(ORIGINALS)];
    expect(texts.length).toBeGreaterThan(0);
    const failed = (keeps: (source: string) => boolean) =>
      texts.filter(([source]) => !keeps(source)).map(([, file]) => file);
    expect(failed(staysAsItIs)).toEqual([]);
    expect(failed(readsTheSame)).toEqual([]);
    expect(failed(keepsAround)).toEqual([]);
  });

  it('is tests that have each run of control words in those texts', () => {
    const ours = [...textsIn(OUR_FIXTURES).keys(), ...Object.values(SCRIVENER_RTF)];
    const tested = new Set(ours.flatMap((source) => [...runsOfRtf(source)]));
    const theirs = new Set(
      [...textsIn(ORIGINALS).keys()].flatMap((source) => [...runsOfRtf(source)]),
    );
    expect(theirs.size).toBeGreaterThan(0);
    expect([...theirs].filter((run) => !tested.has(run))).toEqual([]);
  });

  it('is a recorded list of forms that names each of theirs, and no other', () => {
    const forms = SCRIVENER_PROJECTS.flatMap((name) => [
      ...formsOf(
        heldFolder(path.join(PACKAGE, 'test/fixtures', name))
          .held()
          .all(),
      ),
    ]);
    expect([...new Set(forms)].toSorted()).toEqual([...SCRIVENER_FORMS].toSorted());
  });

  it.each(DESCRIBED)('is a description of %s that says what those files say', (name) => {
    const { dir, held } = heldFolder(path.join(FIXTURES, name));
    const theirs = [...held().all()].map(
      ([file, bytes]) => [path.relative(dir, file), bytes] as const,
    );
    expect(theirs.length).toBeGreaterThan(0);
    expect(describeFiles(theirs)).toEqual(descriptionOf(name));
  });

  it.each(PROJECTS)(
    'is a fixture %s with the same items, texts, looks and compile',
    async (name) => {
      const theirs = await heldProject(path.join(FIXTURES, name));
      const { dir, held } = heldFixture(name);
      const ours = await openInMemory(dir, held());
      expect(await itemsOf(ours)).toEqual(await itemsOf(theirs));
      const now = new Date(2026, 9, 31, 12);
      for (const format of await listFormats(ours)) {
        const [our, their] = [ours, theirs].map((project) =>
          compiledWith(project, format.name, now),
        );
        expect(await our).toBe(await their);
      }
    },
  );
});

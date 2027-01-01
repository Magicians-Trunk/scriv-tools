/**
 * Writes the formats, the styles and the preferences of a project again, each from our own: `node
 * test/make-again.ts <file or folder ...>` takes a `.scrformat` file, a `.scriv` folder or a
 * `.scrivtemplate` file. A format that a person changed nothing of comes from the code of our own
 * format of its name. Each other file comes from its description, as the described fixtures do.
 * It keeps the names and the IDs.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { formatFace } from '../src/compare/format-face.ts';
import { designedAs } from '../src/compile/format-files.ts';
import { newFormatModel } from '../src/compile/new-format-model.ts';
import { scrformat, writeScrformat } from '../src/compile/scrformat.ts';
import type { Scrformat } from '../src/compile/scrformat.ts';
import { githubFormat, multiMarkdownFormat } from '../src/project/blank/blank-formats.ts';
import { textBytes, utf8Text } from '../src/project/files.ts';
import { memoryFiles } from '../src/project/memory-files.ts';
import { derivedIds } from '../src/project/project-ids.ts';
import { readTemplate, writeTemplate } from '../src/project/template.ts';
import { newUnread } from '../src/xml/xml-codec.ts';
import { parseXml } from '../src/xml/xml.ts';
import { describeFiles, makeFiles } from './described-files.ts';

/** What this writes again of a project: its formats, its styles and its preferences. */
const MADE = /\.scrformat$|^Files\/styles\.xml$|^Settings\/projectpreferences\.xml$/;

/** Our own formats, by name. */
const OURS: Readonly<Record<string, () => Scrformat>> = {
  Default: () => newFormatModel('Default', ''),
  GitHub: () => githubFormat('GitHub', derivedIds('made again')),
  MultiMarkdown: () => multiMarkdownFormat('MultiMarkdown', derivedIds('made again')),
};

const formatOf = (text: string) =>
  scrformat.read(parseXml(text, scrformat.name, scrformat.ordered)!, newUnread());

/** Our own format of a format's name, under that format's IDs, where nothing else sets it apart. */
function ourFormat(text: string): string | undefined {
  const model = formatOf(text);
  const make = OURS[model.name];
  // The write gives each text a font, so ours goes through it before the comparison.
  const ours =
    make && designedAs({ name: model.name, id: model.id, model }, formatOf(writeScrformat(make())));
  return ours && formatFace(ours) === formatFace(model) ? writeScrformat(ours) : undefined;
}

/** A file's bytes, made again. */
function madeAgain(file: string, bytes: Uint8Array): Uint8Array {
  const ours = file.endsWith('.scrformat') ? ourFormat(utf8Text(bytes).text) : undefined;
  return ours === undefined
    ? makeFiles(describeFiles([[file, bytes]])).get(file)!
    : textBytes(ours);
}

/** Makes the files of a project's folder again. */
function makeProject(dir: string) {
  const files = fs
    .readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((file) => MADE.test(file));
  for (const file of files) {
    const full = path.join(dir, file);
    fs.writeFileSync(full, madeAgain(file, new Uint8Array(fs.readFileSync(full))));
  }
}

/** Makes a template's files again. */
async function makeTemplate(file: string) {
  const { files, name, ...info } = await readTemplate(file);
  const dir = `/${name}.scriv`;
  const made = [...files].map(([inside, bytes]): [string, Uint8Array] => [
    `${dir}/${inside}`,
    MADE.test(inside) ? madeAgain(inside, bytes) : bytes,
  ]);
  const project = { dir, file: `${dir}/${name}.scrivx`, files: memoryFiles(made) };
  await writeTemplate(project, file, info);
}

const targets = process.argv.slice(2);
if (targets.length === 0) {
  console.error('usage: make-again.ts <.scrformat, .scriv or .scrivtemplate ...>');
  process.exit(1);
}
for (const target of targets) {
  if (target.endsWith('.scrivtemplate')) {
    await makeTemplate(target);
  } else if (fs.statSync(target).isDirectory()) {
    makeProject(target);
  } else {
    const bytes = new Uint8Array(fs.readFileSync(target));
    fs.writeFileSync(target, madeAgain(path.basename(target), bytes));
  }
  process.stdout.write(`${target}\n`);
}

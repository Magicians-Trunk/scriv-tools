/**
 * The runs of RTF control words that Scrivener's files have and no fixture's do, each as a small
 * document typed by hand. The live check of the originals finds each run of theirs in a fixture or
 * here, so none is missed.
 */
import { readRtfSyntax } from '../src/rtf/rtf-syntax.ts';
import type { RtfControl, RtfToken } from '../src/rtf/rtf-syntax.ts';

/** The groups whose words are values, such as fonts and colors, and no run of their own. */
const TABLES = new Set(['fonttbl', 'colortbl', 'expandedcolortbl', 'pict']);

/** A control word, with what its number is: 0, 1, another number, or one below 0. */
function wordOf({ word, parameter }: RtfControl): string {
  if (parameter === undefined) {
    return `\\${word}`;
  }
  const isOwn = parameter === 0 || parameter === 1;
  return `\\${word}${isOwn ? parameter : parameter < 0 ? '-N' : 'N'}`;
}

const isLineBreak = (token: RtfToken) => token.kind === 'text' && /^[\r\n]*$/.test(token.text);

/** Adds the runs of some RTF to a set: the control words that stand side by side, as one. */
function addRuns(tokens: readonly RtfToken[], runs: Set<string>): void {
  let run = '';
  for (const token of tokens) {
    if (token.kind === 'control') {
      run += wordOf(token);
    } else if (!isLineBreak(token)) {
      runs.add(run);
      run = '';
    }
    if (token.kind === 'group') {
      const first = token.tokens.find((inner) => inner.kind === 'control');
      if (!TABLES.has(first?.word ?? '')) {
        addRuns(token.tokens, runs);
      }
    }
  }
  runs.add(run);
}

/** Each run of control words that an RTF text has. */
export function runsOfRtf(source: string): Set<string> {
  const runs = new Set<string>();
  addRuns(readRtfSyntax(source), runs);
  runs.delete('');
  return runs;
}

/** A document of three fonts and two colors around a body. */
const cocoa = (body: string) =>
  String.raw`{\rtf1\ansi\ansicpg1252\cocoartf2822
\cocoatextscaling0\cocoaplatform0{\fonttbl\f0\fswiss\fcharset0 Helvetica;\f1\fnil\fcharset0 Menlo-Regular;\f2\fswiss\fcharset0 Helvetica-Bold;}
{\colortbl;\red255\green255\blue255;\red85\green170\blue255;}
` + `${body}}`;

const PLAIN = String.raw`\pard\pardirnatural\partightenfactor0

\f0\fs24 \cf0 `;
const TABS = String.raw`\pard\tx560\tx1120\tx1680\tx2240\tx2800\tx3360\tx3920\tx4480\tx5040\tx5600\tx6160\tx6720\pardirnatural\partightenfactor0

\f0\fs24 \cf0 `;

/** The start of a row, a cell of it, and the start of a cell's text. */
const ROW = String.raw`
\itap1\trowd \taflags1 \trgaph108\trleft-108 `;
const CELL = String.raw`\clvertalt \gaph\cellx4320
`;
const IN_CELL = String.raw`\pard\intbl\itap1\pardeftab720\partightenfactor0
`;
const LOOK = String.raw`\f0\fs24 \cf0 `;
const TWO_CELLS = `${ROW}${CELL}${CELL}${IN_CELL}${LOOK}`;
const NEXT_CELL = String.raw`\cell ${IN_CELL}${LOOK}`;
const LAST_ROW = String.raw`\cell \lastrow\row
`;

/** The edges of a table with no lines, and a cell of it. */
const TOP_EDGE = String.raw`\trbrdrt\brdrnil `;
const EDGES = String.raw`\trbrdrl\brdrnil \trbrdrt\brdrnil \trbrdrr\brdrnil `;
const BARE_CELL = String.raw`\clvertalt \clshdrawnil \clbrdrt\brdrnil \clbrdrl\brdrnil \clbrdrb\brdrnil \clbrdrr\brdrnil \clpadl100 \clpadr100 \gaph\cellx4320
`;
const BARE_ROW = `${ROW}${TOP_EDGE}${EDGES}${BARE_CELL}${BARE_CELL}${IN_CELL}`;
const NEXT_BARE_ROW = `${ROW}${EDGES}${BARE_CELL}${BARE_CELL}${IN_CELL}\\cf0 `;

/** A cell of a nested table, with a line on each side. */
const LINE = String.raw`\brdrs\brdrw20\brdrcf2 `;
const NESTED_ROW =
  String.raw`
\itap2\trowd \taflags1 \trgaph108\trleft-108 ${TOP_EDGE}${EDGES}\clvertalc \clshdrawnil ` +
  String.raw`\clbrdrt${LINE}\clbrdrl${LINE}\clbrdrb${LINE}\clbrdrr${LINE}\clpadl100 \clpadr100 \gaph\cellx4320
\pard\intbl\itap2\pardeftab720\partightenfactor0
\cf0 `;

/** Each small document, by what it shows. */
export const SCRIVENER_RTF: Readonly<Record<string, string>> = {
  'bold and italic side by side': cocoa(String.raw`${PLAIN}One {\b\i two}`),
  'characters by their numbers, with no letters in their place': String.raw`{\rtf1\ansi\ansicpg1252\uc0
One \u8212 two}`,
  'text with no look, before and after a paragraph starts': cocoa(String.raw`\deftab720
\uc0 One\
\pard\pardirnatural\partightenfactor0
Two`),
  'a letter outside the first plane': cocoa(String.raw`${PLAIN}\uc0 One \u-10179 \u-8704  two`),
  'such a letter between two fonts':
    cocoa(String.raw`\pard\pardeftab720\pardirnatural\partightenfactor0

\f1 \cf2 \uc0\u55357 \u56832 
\f0 \cf2  one`),
  'a word by its numbers alone': cocoa(String.raw`${PLAIN}One {\uc0 two}`),
  'a paragraph that starts after them': cocoa(String.raw`${PLAIN}One\
\uc0 \pard\sa280\pardirnatural\partightenfactor0

\f0\fs24 \cf0 Two`),
  'a paragraph that starts its look over': cocoa(String.raw`\uc0 \pard\plain One`),
  'a list item that starts its look over':
    cocoa(String.raw`\pard\li720\pardirnatural\partightenfactor0
\plain \f1\fs24 \cf0 One`),
  'a list marker with a look': cocoa(String.raw`\pard\li720\pardirnatural\partightenfactor0
{\listtext\f0\fs24 	1.	}One\
{\listtext\plain\f0\fs24 \cf0 	2.	}Two`),
  'a centered paragraph with space after it':
    cocoa(String.raw`\pard\qc\sa280\pardirnatural\partightenfactor0

\f0\fs24 \cf0 One`),
  'a right-aligned paragraph with an indent':
    cocoa(String.raw`\pard\qr\li720\sa280\pardirnatural\partightenfactor0

\f0\fs24 \cf0 One`),
  'text with its spacing and kerning at 0':
    cocoa(String.raw`\uc1 \pard\pardeftab720\partightenfactor0

\f0\fs24 \cf2 \expnd0\expndtw0\kerning0
One`),
  'a paragraph with its kerning at 0':
    cocoa(String.raw`\pard\tx220\tx720\tx1440\li720\sb120\sa120\pardirnatural\partightenfactor0

\f0\fs24 \cf2 \kerning0 One`),
  'a size in thousandths of a point': cocoa(String.raw`${PLAIN}One
\f1\fs29\fsmilli14700 \b two
\f2\fs29\fsmilli14700 \b0 \cf2 \expnd0\expndtw0\kerning0
three
\f2\fs29\fsmilli14700 \cf2 four
\fs29\fsmilli14700 \cf0 \kerning1 five
\fs24 \b six`),
  'italic that starts and stops with its font': cocoa(String.raw`${PLAIN}One
\f2\i \cf2 two
\f2\i0 \cf2 three`),
  'a table, a justified cell and a paragraph after it': cocoa(
    String.raw`${TABS}${TWO_CELLS}One${NEXT_CELL}Two\cell \row
${ROW.trimStart()}${CELL}${CELL}\pard\intbl\itap1\pardeftab720\qj\partightenfactor0
${LOOK}Three${NEXT_CELL}Four${LAST_ROW}\pard\pardirnatural\partightenfactor0
After`,
  ),
  'a table of three columns': cocoa(
    String.raw`${TABS}${ROW}${CELL}${CELL}${CELL}${IN_CELL}${LOOK}One${NEXT_CELL}Two${NEXT_CELL}Three${LAST_ROW}${PLAIN}After`,
  ),
  'a cell over two rows': cocoa(
    String.raw`${TABS}${TWO_CELLS}One${NEXT_CELL}Two\cell \row
${ROW.trimStart()}\clvmgf ${CELL}${CELL}${IN_CELL}${LOOK}Three${NEXT_CELL}Four\cell \row
${ROW.trimStart()}\clvmrg ${CELL}${CELL}${IN_CELL}${LOOK}${NEXT_CELL}Five\cell \row
${ROW.trimStart()}${CELL}${CELL}${IN_CELL}${LOOK}Six${NEXT_CELL}Seven${LAST_ROW}${PLAIN}After`,
  ),
  'a table with no lines': cocoa(
    String.raw`${PLAIN}Before\
${BARE_ROW}One\cell ${IN_CELL}Two\cell \row
${NEXT_BARE_ROW.trimStart()}Three\cell ${IN_CELL}\cf0 Four${LAST_ROW}${PLAIN}After`,
  ),
  'a table in a cell of another': cocoa(
    String.raw`${PLAIN}Before\
${BARE_ROW}\cf0 One\cell${NESTED_ROW}Inner\nestcell \lastrow\nestrow\cell \row
${NEXT_BARE_ROW.trimStart()}Three\cell ${IN_CELL}\cf0 Four${LAST_ROW}${PLAIN}After`,
  ),
};

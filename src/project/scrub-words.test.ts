import { describe, expect, it } from 'vite-plus/test';
import {
  checkWordMap,
  swapRtfWords,
  swapSnapshotTitles,
  swapTextWords,
  swapWords,
} from './scrub-words.ts';

const WORDS = checkWordMap({ my: 'la', name: 'lore', is: 'ip', ansel: 'lorem', and: 'uno' });

/** RTF with its words swapped, and the words the map did not hold. */
function swapRtf(rtf: string) {
  const missing = new Set<string>();
  return { rtf: swapRtfWords(rtf, WORDS, missing), missing: [...missing] };
}

/** Why a word map's entry for `word` is refused. */
const refused = (word: string) =>
  `The word map's "${word}" is not a lower case word and letters of its length.`;

describe('checkWordMap', () => {
  it('gives each swap in lower case', () => {
    expect(checkWordMap({ my: 'La', and: 'UNO' })).toEqual({ my: 'la', and: 'uno' });
  });

  it('refuses what is not an object of words', () => {
    for (const words of [null, ['my'], 'my']) {
      expect(() => checkWordMap(words)).toThrow(
        'A word map is an object of words and the words they become.',
      );
    }
  });

  it('refuses a word that is not lower case letters, or a swap not letters of its length', () => {
    expect(() => checkWordMap({ My: 'la' })).toThrow(refused('My'));
    expect(() => checkWordMap({ my: 'lor' })).toThrow(refused('my'));
    expect(() => checkWordMap({ my: 'l1' })).toThrow(refused('my'));
    expect(() => checkWordMap({ my: 12 })).toThrow(refused('my'));
  });
});

describe('swapWords', () => {
  it("swaps each word, laying the word's case on its swap", () => {
    const missing = new Set<string>();
    expect(swapWords('My name is ANSEL, and ansel!', WORDS, missing)).toBe(
      'La lore ip LOREM, uno lorem!',
    );
    expect(missing.size).toBe(0);
  });

  it('leaves web addresses and placeholders as written', () => {
    const text = 'my https://my.name.example/is www.name.example <$name> <!$name>';
    expect(swapWords(text, WORDS, new Set())).toBe(
      'la https://my.name.example/is www.name.example <$name> <!$name>',
    );
  });

  it("swaps a word cut by Scrivener's style markers whole when the map holds it whole", () => {
    expect(swapWords('an<$Scr_Cs::1>sel<!$Scr_Cs::1> is', WORDS, new Set())).toBe(
      'lo<$Scr_Cs::1>rem<!$Scr_Cs::1> ip',
    );
  });

  it('swaps it part by part when the map does not hold it whole', () => {
    const missing = new Set<string>();
    expect(swapWords('<$Scr_Cs::4>Name<!$Scr_Cs::4>s my<$Scr_Cs::4>x', WORDS, missing)).toBe(
      '<$Scr_Cs::4>Lore<!$Scr_Cs::4>s la<$Scr_Cs::4>x',
    );
    expect([...missing]).toEqual(['s', 'x']);
  });

  it('leaves a word the map does not hold, and says so', () => {
    const missing = new Set<string>();
    expect(swapWords('My Zorvane', WORDS, missing)).toBe('La Zorvane');
    expect([...missing]).toEqual(['zorvane']);
  });
});

describe('swapRtfWords', () => {
  it('changes only the letters of the text, every control word and group as written', () => {
    const rtf = String.raw`{\rtf1\ansi{\fonttbl\f0\fswiss Name;}{\*\expandedcolortbl;;}\f0\fs24 My {\b name}\b0  is\
Ansel.}`;
    expect(swapRtf(rtf)).toEqual({
      rtf: String.raw`{\rtf1\ansi{\fonttbl\f0\fswiss Name;}{\*\expandedcolortbl;;}\f0\fs24 La {\b lore}\b0  ip\
Lorem.}`,
      missing: [],
    });
  });

  it('swaps a word that formatting or a new line cuts as one word, each letter where it was', () => {
    expect(swapRtf(String.raw`{\rtf1 {\b A}{n}s` + '\nel}').rtf).toBe(
      String.raw`{\rtf1 {\b L}{o}r` + '\nem}',
    );
  });

  it('ends a word at a paragraph, a tab, an escape or a link', () => {
    const rtf = String.raw`{\rtf1 my\par is\tab my\'e9is\emdash my{\field{\*\fldinst{HYPERLINK "https://x"}}{\fldrslt name}}is}`;
    expect(swapRtf(rtf).rtf).toBe(
      String.raw`{\rtf1 la\par ip\tab la\'e9ip\emdash la{\field{\*\fldinst{HYPERLINK "https://x"}}{\fldrslt lore}}ip}`,
    );
  });

  it("reads the escapes in a web address, leaving it whole, and a picture's data alone", () => {
    const rtf = String.raw`{\rtf1 https://my.name.example/\{is\}/and {\pict\pngblip aaaabbbb}}`;
    expect(swapRtf(rtf)).toEqual({ rtf, missing: [] });
  });

  it('leaves the characters that stand in for a \\u as written, for as many as \\uc says', () => {
    const rtf = String.raw`{\rtf1\uc2 {\uc1 my\u233 e is}\u8217 \'92eis\u8217 \|\'92my\uc0\u8217 is}`;
    expect(swapRtf(rtf)).toEqual({
      rtf: String.raw`{\rtf1\uc2 {\uc1 la\u233 e ip}\u8217 \'92eip\u8217 \|\'92la\uc0\u8217 ip}`,
      missing: [],
    });
  });

  it('gives the words the map does not hold, leaving them', () => {
    expect(swapRtf(String.raw`{\rtf1 my Zorvane}`)).toEqual({
      rtf: String.raw`{\rtf1 la Zorvane}`,
      missing: ['zorvane'],
    });
  });

  it('refuses a word with a letter it would change written as an escape', () => {
    expect(() => swapRtf(String.raw`{\rtf1 m\'79 name}`)).toThrow(
      'The letter y of a word is an escape.',
    );
    expect(() => swapRtf(String.raw`{\rtf1\uc0 m\u121  name}`)).toThrow(
      'The letter y of a word is an escape.',
    );
  });
});

/** A snapshot index around the snapshots given. */
const index = (snapshots: string) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<Snapshots Version="1.0">\n${snapshots}</Snapshots>`;
/** A snapshot of an index, with the title element given. */
const SNAPSHOT = (title: string) =>
  `    <Snapshot>\n        ${title}\n        <Date>2026-10-24 22:41:10 -0400</Date>\n` +
  `        <StyleIDs>34E393A7-97E2-44CD-8169-D2F540735C11</StyleIDs>\n    </Snapshot>\n`;

describe('swapSnapshotTitles', () => {
  const FILE = 'Snapshots/A.snapshots/index.xml';
  /** The index with its titles swapped, and the words the map did not hold. */
  function swap(xml: string) {
    const missing = new Set<string>();
    return { xml: swapSnapshotTitles(FILE, xml, WORDS, missing), missing: [...missing] };
  }

  it('swaps the words of each title, its entities and every other byte as written', () => {
    const xml = index(
      SNAPSHOT('<Title>Ansel&apos;s name&amp;my Zorvane</Title>') +
        SNAPSHOT('<Title>My name</Title>') +
        '    <Snapshot>\n        <Date>2026-10-25 09:00:00 +0100</Date>\n    </Snapshot>\n',
    );
    expect(swap(xml)).toEqual({
      xml: xml
        .replace('Ansel&apos;s name&amp;my', 'Lorem&apos;s lore&amp;la')
        .replace('My name', 'La lore'),
      missing: ['s', 'zorvane'],
    });
  });

  it('leaves an index without titles as written', () => {
    const xml = index(
      '    <Snapshot>\n        <Date>2026-10-24 22:41:10 -0400</Date>\n    </Snapshot>\n',
    );
    expect(swap(xml)).toEqual({ xml, missing: [] });
  });

  it('refuses an index holding more than plain titles, dates and style IDs, or none', () => {
    const refusal = `${FILE} holds more than snapshots' titles, dates and style IDs as plain text, so scrub cannot swap its words.`;
    for (const xml of [
      '<SnapshotIndexes/>',
      index(SNAPSHOT('<Title>My name</Title><Notes>my name</Notes>')),
      index(SNAPSHOT('<Title><![CDATA[My name]]></Title>')),
      index(SNAPSHOT('<Title lang="en">My name</Title>')),
      index(SNAPSHOT('<Title>My name</Title><!-- my name -->')),
    ]) {
      expect(() => swap(xml)).toThrow(refusal);
    }
  });
});

/** Bytes with their words swapped, and the words the map did not hold. */
function swapBytes(bytes: readonly number[]) {
  const missing = new Set<string>();
  const out = swapTextWords(Uint8Array.from(bytes), WORDS, missing);
  return { bytes: [...out], missing: [...missing] };
}
const ascii = (text: string) => [...Buffer.from(text, 'latin1')];
const BOM = [0xef, 0xbb, 0xbf];

describe('swapTextWords', () => {
  it('swaps the words, keeping a byte-order mark and UTF-8 letters as written', () => {
    const cafe = [...Buffer.from(' café: ', 'utf8')];
    expect(swapBytes([...BOM, ...ascii('My name'), ...cafe, ...ascii('Ansel')])).toEqual({
      bytes: [...BOM, ...ascii('La lore'), ...cafe, ...ascii('Lorem')],
      missing: ['caf'],
    });
  });

  it('keeps bytes that are not UTF-8 as written, each ending a word as a letter outside ASCII does', () => {
    // A lone continuation byte, a lead byte with the ASCII byte after it, and a cut-off sequence.
    const bytes = [...ascii('my'), 0x80, ...ascii('name'), 0xc3, ...ascii('is'), 0xe2, 0x82];
    expect(swapBytes(bytes)).toEqual({
      bytes: [...ascii('la'), 0x80, ...ascii('lore'), 0xc3, ...ascii('ip'), 0xe2, 0x82],
      missing: [],
    });
  });
});

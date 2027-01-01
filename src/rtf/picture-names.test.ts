/** Names and addresses in RTF that its bytes do not hold as they are. */
import { describe, expect, it } from 'vite-plus/test';
import { documentRtf, readDocumentText } from '../document/document.ts';
import { latin1Bytes, latin1Text } from '../project/files.ts';
import { linkField } from './link-target.ts';
import { pictureFile, pictureNameGroup } from './rich-text-pictures.ts';
import { readRtfSyntax } from './rtf-syntax.ts';

const NAMES = [
  'Żaba',
  'Screenshot 2026-12-30 at 9.41.00\u202fAM',
  'party 🎉 time',
  '{open',
  'close}',
  String.raw`back\slash`,
  'café',
  'Ü',
];

/** A document with this RTF in it, written to the bytes of a file and read back. */
const fromBytes = (rtf: string, before = '') =>
  readDocumentText(latin1Text(latin1Bytes(`{\\rtf1\\ansi${before} one ${rtf} two}`)));

const picture = (name: string) =>
  `{\\*\\shppict{\\pict ${pictureNameGroup(name)}\\picw1\\pich1\\pngblip 89}}`;

describe("a picture's name", () => {
  it.each(NAMES)('comes back from the bytes of a file: %s', (name) => {
    for (const before of ['', '\\uc0', '\\uc2']) {
      const document = fromBytes(picture(name), before);
      const { content } = document.paragraphs[0]!;
      expect(content).toMatchObject([
        { kind: 'text', text: 'one ' },
        { kind: 'picture', picture: { name, extension: 'png' } },
        { kind: 'text', text: ' two' },
      ]);
      const again = readDocumentText(latin1Text(latin1Bytes(documentRtf(document))));
      expect(again.paragraphs[0]!.content[1]).toMatchObject({ picture: { name } });
    }
  });

  it('reads an escape by the \\uc before the picture', () => {
    const rtf = String.raw`{\*\shppict{\pict {\*\nisusfilename \u379 aba}\pngblip 89}}`;
    const names = ['\\uc0', '\\uc1'].map(
      (before) => fromBytes(rtf, before).paragraphs[0]!.content[1],
    );
    expect(names).toMatchObject([{ picture: { name: 'Żaba' } }, { picture: { name: 'Żba' } }]);
  });

  it('skips a character after an escape where nothing says otherwise', () => {
    const tokens = readRtfSyntax(String.raw`{\*\nisusfilename \u379 ?aba}`);
    expect(pictureFile(tokens)).toEqual({ name: 'Żaba' });
  });
});

describe('the address of a link', () => {
  it.each(NAMES)('comes back from the bytes of a file: %s', (name) => {
    const address = `https://site.example/${name}`;
    const document = fromBytes('x');
    const [text] = document.paragraphs[0]!.content;
    const field = linkField({ kind: 'address', address });
    if (text?.kind !== 'text') {
      throw new Error('The document starts with text.');
    }
    document.paragraphs[0]!.content = [
      {
        kind: 'link',
        target: { kind: 'address', address },
        content: [{ ...text, format: { ...text.format, field } }],
      },
    ];
    const again = readDocumentText(latin1Text(latin1Bytes(documentRtf(document))));
    expect(again.paragraphs[0]!.content).toMatchObject([{ kind: 'link', target: { address } }]);
  });
});

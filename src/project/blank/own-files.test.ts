/**
 * What a new project and a new format hold is made by scriv-tools. No file of theirs is one that
 * Scrivener wrote, which the hashes of those files tell, with no text of them here.
 */
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { describe, expect, it } from 'vite-plus/test';
import { newFormatModel } from '../../compile/new-format-model.ts';
import { writeScrformat } from '../../compile/scrformat.ts';
import { textBytes } from '../files.ts';
import { blankTemplate } from './blank-template.ts';

/** The SHA-256 of each file that Scrivener wrote of a blank project, a new format and its styles. */
const SCRIVENERS = new Set([
  '01224ac203f1bf80b3635061e105e499ba9269090beb8e23e5951dcb8ce6ae9e',
  '032e6521a135c376c49f2fd7a083fc8e42f53f621746047e09aad4d5a021f9b4',
  '1521397d2109d5c915525169887f002f18832d6761dc40fc6a8ebcfeb8692636',
  '22ed7607166b9761a268a831735fc84623df97f0dc9a45bdd11c83ddbd154608',
  '23e0086e7bce0108d9792346812a2c64f42dfb7e6db29fcd8a9d1e27a02a11be',
  '2bcb01ac466c9a02c04f2b259209bc651c0d6749da3263c2ebca98ee5e9e6de4',
  '2f18f43623cb9f3816fcdcf43b066658261f0f5eeddd4a4f1e903eb6d546c78f',
  '3d6b370fd8d3fc611f4ef0d20dc84e492abe30be96c53923c828f80c0a835635',
  '655f5fb6e3ab9d17393c2da6561c4e4562452b6dd2ba2fc5403bfae66a26837e',
  '659d167cf15cd85075de0c7b75b8a177e2d7459102f007a554266ac734c2f73a',
  '7683296de455a074e9cc801453e83f88986f52372f78679c68330d23c223b3fc',
  '84630380878db7a4b4754f86f7b3183a9ce3fe6b105b767ee17f29af108469d7',
  '949e4cd45e3c964ffc1151bea49db69c2cda7a7107dd79750f3d9d680f0e44e0',
  '9d8fb232306647a5d5ed0e6d2511a82aaa49f54c979ed49cde899acc5d65564d',
  'b645d7a672c99f2e96112913fae9be9daddf99174bd976b57784616a5ca33b3a',
  'ba77bf2fdf8ac4ef869428960d96be4421c9fa85d4ff4ea8085541093b7cb4ca',
  'd4d2deb407362826c141dd629fb0204a8cd3c081da4ab7747e43a5eba06e69f1',
  'da8219a6b447662416c698e8296e30a8abdcb95e0df8598d8bb5292c989fb1fc',
  'dcdda58d195f67a6d51b7b68e9b291d9eb4765c665546b344a8ed150175c5053',
  'e6a906cad63555bcd08693001ea64c451c41476eb29cb682cae89470d9e791b4',
  'f0d0df5836804d58258aa9d87e6334f8d8d0ffb8acd03ee59637b07659bb44b5',
  'f49947f9e9a34bde0b41a811264d873b98b90750d0b1c10436a42d92ce16e203',
]);

/** The name and the ID of the new format that Scrivener wrote. */
const SCRIVENERS_FORMAT = {
  name: 'Sitting New Format',
  id: '922612E0-7DB1-4086-9189-E5CAF2CB65BD',
};

const hashOf = (bytes: Uint8Array) => bytesToHex(sha256(bytes));

describe('the files that scriv-tools makes', () => {
  it('are none of the files that Scrivener wrote', () => {
    const made = [...blankTemplate().files].filter(([, bytes]) => bytes.length > 2);
    expect(made.length).toBeGreaterThan(8);
    expect(made.filter(([, bytes]) => SCRIVENERS.has(hashOf(bytes)))).toEqual([]);
  });

  it("are not Scrivener's New Format, under its own name and ID", () => {
    const { name, id } = SCRIVENERS_FORMAT;
    const made = textBytes(writeScrformat(newFormatModel(name, id)));
    expect(SCRIVENERS.has(hashOf(made))).toBe(false);
  });
});

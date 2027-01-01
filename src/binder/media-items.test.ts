import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { newBinderItem } from './binder-item.ts';
import { itemFace } from './binder-compare.ts';
import { mergeBinder } from '../compare/binder-merge.ts';
import type { ValueConflict } from '../compare/value-compare.ts';
import { flatten } from '../project/project.ts';
import { writeScrivx } from '../project/scrivx.ts';
import { unreadList } from '../xml/xml-codec.ts';
import { heldFixture, heldProject } from '../../test/held-fixture.ts';

/** The files that Scrivener imported into Research, with a synopsis and a note on the PNG. */
const IMPORTED = heldFixture('sitting-imported-items.scriv');

const opened = async () => await heldProject(IMPORTED.dir);

describe('the items that Scrivener imported', () => {
  it('keep their kind, their card and the address that a web page came from', async () => {
    const { binder, unsupported } = await opened();
    const items = flatten(binder).filter(({ metadata }) => metadata?.fileExtension !== undefined);
    expect(unreadList(unsupported.scrivx)).toEqual([]);
    expect(
      items.map(({ type, metadata, mediaSettings }) => [
        type,
        metadata!.fileExtension,
        metadata!.showSynopsisImage,
        mediaSettings?.originalUrl,
      ]),
    ).toEqual([
      ['Image', 'jpg', true, undefined],
      ['PDF', 'pdf', undefined, undefined],
      ['Image', 'png', undefined, undefined],
      ['WebArchive', 'webarchive', undefined, 'https://example.com'],
    ]);
  });

  it('go back into the project file byte for byte', async () => {
    const project = await opened();
    const file = path.basename(project.file);
    const held = IMPORTED.held().all().get(path.join(IMPORTED.dir, file))!;
    expect(writeScrivx(project)).toBe(new TextDecoder().decode(held));
  });
});

describe('the script mode of a text', () => {
  const plain = { ...newBinderItem('Text', 'One'), id: 'A' };
  const script = { ...plain, textSettings: { textMode: 'Script', textSelection: [29, 0] } };
  const other = { ...plain, textSettings: { textMode: 'Other', textSelection: [0, 0] } };

  it('is a part of the item that a comparison shows', () => {
    expect(itemFace(script).textMode).toBe('Script');
  });

  it('comes through a merge from the side that set it', () => {
    const moved = { ...plain, textSettings: { textSelection: [3, 1] } };
    const [merged] = mergeBinder([plain], [moved], [script], [], []);
    expect(merged!.textSettings).toEqual({ textMode: 'Script', textSelection: [3, 1] });
  });

  it('is a conflict where both sides set it to a different one', () => {
    const values: ValueConflict[] = [];
    mergeBinder([plain], [script], [other], [], values);
    expect(values.map((conflict) => conflict.path)).toEqual([['binder', 'A', 'textMode']]);
  });
});

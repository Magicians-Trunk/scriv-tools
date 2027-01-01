import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { heldFixture } from '../../test/held-fixture.ts';
import { readFormatFile } from './compile-format.ts';
import { compileSettingsXml, compileXml } from './compile-xml.ts';
import { writeScrformat } from './scrformat.ts';
import { newUnread, unreadList } from '../xml/xml-codec.ts';
import { parseXml } from '../xml/xml.ts';

/**
 * Formats as Scrivener saved them in the sitting: GrimSpec's GitHub format, whose settings are off
 * or empty, and a format with a change in each pane, cut to one layout and one style.
 */
const FORMATS = heldFixture('sitting-formats');

/** Compile settings that Scrivener saved with Convert rich text and Preserve Formatting on. */
const SETTINGS = heldFixture('sitting-options');

const textOf = (file: Uint8Array) => new TextDecoder().decode(file);

describe('a compile format that Scrivener saved', () => {
  it.each(['GitHub', 'Every Pane'])(
    'reads whole, and is written byte for byte: %s',
    async (name) => {
      const files = FORMATS.held();
      const file = path.join(FORMATS.dir, `${name}.scrformat`);
      const { model, unsupported } = await readFormatFile(file, files.promises);
      expect(unreadList(unsupported)).toEqual([]);
      expect(writeScrformat(model)).toBe(textOf(files.all().get(file)!));
    },
  );

  it('keeps the CSS of its scripts, and leaves the element out where it is empty and off', async () => {
    const files = FORMATS.held();
    const { model } = await readFormatFile(
      path.join(FORMATS.dir, 'GitHub.scrformat'),
      files.promises,
    );
    expect(model.ebook!.scriptSettings).toEqual({ hasScriptFormatting: false, css: '' });
    model.ebook!.scriptSettings.css = 'p {}';
    expect(writeScrformat(model)).toContain(
      '<ScriptSettings HasScriptFormatting="No"><![CDATA[p {}]]></ScriptSettings>',
    );
    model.ebook!.scriptSettings = { hasScriptFormatting: true, css: '' };
    expect(writeScrformat(model)).toContain('<ScriptSettings HasScriptFormatting="Yes">');
  });

  it('keep script settings that are off where the file gave them another attribute', async () => {
    const files = FORMATS.held();
    const file = path.join(FORMATS.dir, 'GitHub.scrformat');
    const marked = '<ScriptSettings HasScriptFormatting="No" Mark="x"/>';
    const held = textOf(files.all().get(file)!);
    await files.promises.writeFile(
      file,
      held.replace('</EBookSettings>', `${marked}</EBookSettings>`),
    );
    const { model } = await readFormatFile(file, files.promises);
    expect(model.ebook!.scriptSettings).toMatchObject({ hasScriptFormatting: false, css: '' });
    expect(writeScrformat(model)).toContain('<ScriptSettings HasScriptFormatting="No" Mark="x"');
  });
});

describe('the compile settings that Scrivener saved', () => {
  it('are written byte for byte, each option in its place', () => {
    const file = textOf(SETTINGS.held().all().get(path.join(SETTINGS.dir, 'compile.xml'))!);
    const unread = newUnread();
    const settings = compileXml.read(parseXml(file, compileXml.name, compileXml.ordered)!, unread);
    expect(unreadList(unread)).toEqual([]);
    expect(compileSettingsXml(settings)).toBe(file);
  });
});

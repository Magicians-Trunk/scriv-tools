import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { writtenOn } from '../../test/written-on.ts';
import { scrivxFile } from '../project/scrivx.ts';
import { newUnread, unreadList } from '../xml/xml-codec.ts';
import { parseXml } from '../xml/xml.ts';

const BLANK = path.join(
  import.meta.dirname,
  '..',
  '..',
  'test',
  'fixtures',
  'blank.scriv',
  'blank-scriv-doc.scrivx',
);

/**
 * The blank project Scrivener made, with the two settings where Scrivener 3.2.2 saves them in its
 * own starter projects: a folder's `DefaultChildTemplateUUID` just before its `Children`, and the
 * project's `TemplateFolderUUID` just after `RecentWritingHistory`.
 */
const saved = fs
  .readFileSync(BLANK, 'utf8')
  .replace(
    '</MetaData>\n            <Children>',
    '</MetaData>\n            <DefaultChildTemplateUUID>T</DefaultChildTemplateUUID>\n            <Children>',
  )
  .replace(
    '</RecentWritingHistory>',
    '</RecentWritingHistory>\n    <TemplateFolderUUID>F</TemplateFolderUUID>',
  );

describe("the model, on Scrivener's own form of the template settings", () => {
  it('reads the Templates folder and a default template, and writes them back as they were', () => {
    const unread = newUnread();
    const project = scrivxFile.read(parseXml(saved, 'ScrivenerProject')!, unread);
    expect(project.templateFolderId).toBe('F');
    expect(project.binder[0]).toMatchObject({ type: 'DraftFolder', defaultChildTemplateId: 'T' });
    expect(unreadList(unread)).toEqual([]);
    expect(writtenOn(project, project.device)).toBe(saved);
  });
});

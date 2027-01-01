import { describe, expect, it } from 'vite-plus/test';
import { writeFormat } from './compile-format.ts';
import { readFormatDesign } from './format-design.ts';
import { setFormatDesign } from './format-edit.ts';
import { compiledWith, formatOf, opened } from '../../test/format-design-project.ts';

/** A prefix and a suffix, each with its own line break, as a format holds them. */
const PREFIX = 'Start\n';
const SUFFIX = '\nThe End';

describe("a format's Document prefix and suffix", () => {
  it('are read and written in its Text Layout settings, the prefix before the suffix', async () => {
    const { project } = await opened();
    const found = await formatOf(project);
    expect(readFormatDesign(found)).toMatchObject({ documentPrefix: '', documentSuffix: '' });
    expect(writeFormat(found)).not.toContain('<DocumentPrefix>');
    await setFormatDesign(project, found, { documentPrefix: PREFIX, documentSuffix: SUFFIX });
    expect(readFormatDesign(found)).toMatchObject({
      documentPrefix: PREFIX,
      documentSuffix: SUFFIX,
    });
    expect(writeFormat(found)).toContain(
      `<DocumentPrefix><![CDATA[${PREFIX}]]></DocumentPrefix>\n` +
        `        <DocumentSuffix><![CDATA[${SUFFIX}]]></DocumentSuffix>`,
    );
  });

  it('sit between Widow and orphan control and the blank line separator, as Scrivener writes them', async () => {
    const { project } = await opened();
    const found = await formatOf(project);
    found.model.pageLayout = {
      widowAndOrphanControl: true,
      blankLineSeparator: { text: '* * *' },
    };
    await setFormatDesign(project, found, { documentPrefix: PREFIX, documentSuffix: SUFFIX });
    const names = [...writeFormat(found).matchAll(/<(\w+)>/g)].map(([, name]) => name);
    const inLayout = names.slice(names.indexOf('Layout') + 1, names.indexOf('Layout') + 5);
    expect(inLayout).toEqual([
      'WidowAndOrphanControl',
      'DocumentPrefix',
      'DocumentSuffix',
      'BlankLineSeparator',
    ]);
  });

  it('go from the file when emptied, and leave the rest of it', async () => {
    const { project } = await opened();
    const found = await formatOf(project);
    const before = writeFormat(found);
    await setFormatDesign(project, found, { documentPrefix: PREFIX, documentSuffix: SUFFIX });
    await setFormatDesign(project, found, { documentPrefix: '', documentSuffix: '' });
    expect(writeFormat(found)).toBe(before);
  });

  it('leave a format with no Text Layout settings as it is when emptied', async () => {
    const { project } = await opened();
    const found = await formatOf(project);
    delete found.model.pageLayout;
    await setFormatDesign(project, found, { documentPrefix: '' });
    expect(found.model.pageLayout).toBeUndefined();
  });

  it('give a MultiMarkdown compile the suffix alone', async () => {
    const text = await compiledWith(() => ({ documentPrefix: PREFIX, documentSuffix: SUFFIX }));
    expect(text.startsWith(PREFIX)).toBe(false);
    expect(text.endsWith(SUFFIX)).toBe(true);
  });
});

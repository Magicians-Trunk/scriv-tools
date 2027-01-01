import { describe, expect, it } from 'vite-plus/test';
import { compileProject, layouts } from '../../test/compile-project.ts';
import { field, fixtureProject } from '../../test/fixture.ts';
import { spaced } from '../../test/round-trip.ts';
import { PARA } from '../../test/rtf-builder.ts';
import type { SectionLayoutModel } from './scrformat-layouts.ts';

/** A sample with one empty line before its paragraph and two after, by the size of its text. */
const SPACED = { document: field(String.raw`\pard\sb240\sa480\fs24 x`) };

/** A section prefix with this text in the same spacing. */
const prefix = (text: string) => ({
  document: field(String.raw`\pard\sb240\sa480\fs24 ${text}`),
});

/** What a section with these settings of its layout compiles to, between the marks of others. */
async function sectionWith(settings: Partial<SectionLayoutModel>, text = 'Two', converts = true) {
  const project = await fixtureProject({
    items: [
      { id: 'A', title: 'Alpha', text: 'One' },
      { id: 'B', title: 'Beta', text },
      { id: 'C', title: 'Gamma', text: 'Three' },
    ],
    format: (format) => {
      spaced(format);
      format.transformations!.plainTextConversion!.state = converts ? 'On' : 'Off';
      const between = { type: 'Custom', text: '[-]' };
      format.separatorSettings.textSeparators.between = between;
      Object.assign(layouts(format).textSection, settings);
    },
  });
  return (await compileProject(project)).split('\n[-]\n')[1];
}

const formatting = { override: false, title: SPACED };

describe('the paragraph spacing of a title line', () => {
  it('writes empty lines before the title, and after it for the title and the empty line', async () => {
    expect(await sectionWith({ formatting })).toBe(`\n# Beta${'\n'.repeat(7)}Two`);
  });

  it('writes none with Convert to plain text off', async () => {
    expect(await sectionWith({ formatting }, 'Two', false)).toBe('# Beta\n\nTwo');
  });

  it('writes none for a title that runs into the text', async () => {
    expect(await sectionWith({ formatting, titles: { runInHead: true } })).toBe('Beta Two');
  });

  it('goes by the size of the text', async () => {
    const title = { document: field(String.raw`\pard\sb240\sa480\fs48 x`) };
    expect(await sectionWith({ formatting: { override: false, title } })).toBe(
      `\n# Beta${'\n'.repeat(5)}Two`,
    );
  });

  it('writes empty lines after a title that ends its section', async () => {
    expect(await sectionWith({ formatting, include: { titles: true } })).toBe('\n# Beta\n\n');
  });

  it('is that of a prefix with one paragraph, which runs into the title', async () => {
    expect(await sectionWith({ prefix: prefix('Pre ') })).toBe('\nPre # Beta\n\n\n\nTwo');
  });

  it.each([
    ['two paragraphs', `Pre${PARA}more `, 'Pre\nmore # Beta\n\nTwo'],
    ['an empty last line', `Pre${PARA}`, 'Pre\n# Beta\n\nTwo'],
  ])('is that of the title after a prefix with %s', async (_, text, expected) => {
    expect(await sectionWith({ prefix: { document: field(text) } })).toBe(expected);
  });

  it('is that of the title before a prefix that goes after it', async () => {
    expect(await sectionWith({ formatting, prefix: { ...prefix('Pre '), afterTitle: true } })).toBe(
      `\n# Beta${'\n'.repeat(7)}Pre Two\n\n`,
    );
  });

  it('ends the section where the title has no prefix or text after it', async () => {
    const settings = {
      formatting,
      include: { titles: true },
      prefix: { document: field(''), afterTitle: true },
    };
    expect(await sectionWith(settings)).toBe('\n# Beta\n\n');
  });
});

describe('the paragraph spacing of the subtitles', () => {
  it('writes empty lines before and after each one', async () => {
    const project = await fixtureProject({
      items: [{ id: 'A', title: 'Alpha', text: 'One', synopsis: 'Gist' }],
      format: (format) => {
        spaced(format);
        format.formattingOptions = { notesBeforeText: false, includeSubtitles: true };
        Object.assign(layouts(format).textSection, {
          include: { synopses: true, text: true },
          formatting: { override: false, subtitles: SPACED },
        });
      },
    });
    const text = await compileProject(project);
    expect(text).toMatch(/\n\*\*Synopsis\*\* {2}\n\n\nGist/);
    expect(text).toMatch(/\n\*\*Text\*\* {2}\n\n\nOne/);
  });
});

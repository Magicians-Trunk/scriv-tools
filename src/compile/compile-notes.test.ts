import { describe, expect, it } from 'vite-plus/test';
import type { CompileXml } from './compile-xml.ts';
import { compile, compileProject } from '../../test/compile-project.ts';
import { bareSections } from '../../test/changed-back.ts';
import { fixtureFiles, fixtureProject, STYLES } from '../../test/fixture.ts';
import { readModel } from '../project/model.ts';
import { openInMemory } from '../project/project.ts';
import { PREFERENCES } from '../project/project-files.ts';
import { textBytes } from '../project/files.ts';
import { compileModel } from './compile.ts';
import type { ItemSpec } from '../../test/binder-items.ts';
import { DATE_STYLES, LOCALE } from '../xml/dates.ts';
import {
  PARA,
  annotation,
  footnote,
  link,
  listItem,
  LIST,
  preserved,
} from '../../test/rtf-builder.ts';

// Each text is Scrivener's own, as its sitting saved it in sitting-samples, and each expected
// output is the lines of Scrivener 3.5.2's compile of it there.

/** A note across two paragraphs, between a paragraph before it and one after. */
const across = (note: (text: string) => string) =>
  [
    'Before the note.',
    note(`Note paragraph one.${PARA}Note paragraph two.`),
    'After the note.',
  ].join(PARA);

/** The compile options of the sitting's project: annotations and footnotes as the tests need. */
const options =
  (removeAnnotations: boolean, removeFootnotes = false) =>
  ({ projectSettings }: CompileXml) => {
    projectSettings.options.removeAnnotations = removeAnnotations;
    projectSettings.options.removeFootnotes = removeFootnotes;
  };

const compileText = (text: string, compiled = options(true)) =>
  compile({ items: [{ id: 'N', text }], compile: compiled });

describe('a note across paragraphs', () => {
  it('writes a footnote as its marker on a line of its own, and its paragraphs in one note', async () => {
    const output = await compileText(across(footnote));
    expect(output).toContain('Before the note.\n[^cf1]\nAfter the note.\n');
    expect(output).toContain('\n[^cf1]: Note paragraph one.\n\tNote paragraph two.');
  });

  it('keeps the text around the footnote in the paragraphs it starts and ends in', async () => {
    const text = `Before ${footnote(`one.${PARA}two.${PARA}three.`)} after.`;
    const output = await compileText(text);
    expect(output).toContain('Before [^cf1] after.\n');
    expect(output).toContain('\n[^cf1]: one.\n\ttwo.\n\tthree.');
  });

  it('leaves an empty line where a removed annotation was', async () => {
    expect(await compileText(across(annotation))).toContain('Before the note.\n\nAfter the note.');
  });

  it('keeps the lines of Preserve Formatting as typed', async () => {
    expect(await compileText(across(preserved))).toContain(
      'Before the note.\nNote paragraph one.\nNote paragraph two.\nAfter the note.',
    );
  });

  // No sample shows how Scrivener writes these, so the compile refuses them.
  it.each([
    [
      'a footnote the document never closes',
      `Before \\{\\\\Scrv_fn=one.${PARA}two.`,
      options(true),
    ],
    [
      'a footnote across list items',
      `${LIST}${listItem(1, 0, '1.', footnote(`one.${PARA}`))}${listItem(1, 0, '2.', `two.\\\\end_Scrv_fn\\}`)}`,
      options(true),
    ],
  ])('stops on %s', async (_case, text, compiled) => {
    await expect(() => compileText(text, compiled)).rejects.toThrow(
      /^Unsupported: a footnote, annotation or Preserve Formatting across paragraphs in .+\. No change to the project or its settings gets past this stop$/,
    );
  });
});

it('writes nothing for a footnote across paragraphs that the compile leaves out', async () => {
  const text = `Before ${footnote(`one.${PARA}two.`)} after.`;
  expect(await compileText(text, options(true, true))).toContain('Before  after.');
});

/** A project's preferences with Use footnote marker on or off. */
const preferences = (on: string) => `<?xml version="1.0" encoding="UTF-8"?>
<ProjectPreferences Version="1.0"><FootnoteMarker UseMarker="${on}">*</FootnoteMarker></ProjectPreferences>`;

describe('a linked footnote', () => {
  const note = 'Linked footnote text.';
  /** The sitting's text, which links to a comment marked as a footnote. */
  const linked = (noteText = note, compiled = options(true)) =>
    compile({
      items: [
        {
          id: 'L',
          text: `A linked footnote goes ${link('scrivcmt://C1', 'here')}.`,
          comment: { id: 'C1', text: noteText, footnote: true },
        },
        { id: 'N', text: `An inline one${footnote('Inline text.')}.` },
      ],
      compile: (settings) => {
        compiled(settings);
        settings.projectSettings.options.removeComments = true;
      },
    });

  it('is a footnote after the text that links to it, numbered apart from inline ones', async () => {
    const output = await linked();
    expect(output).toContain('A linked footnote goes here[^fn1].');
    expect(output).toContain('An inline one[^cf1].');
    expect(output).toContain('\n[^fn1]: Linked footnote text.\n\n[^cf1]: Inline text.');
  });

  it('leaves its linked text only when footnotes are removed', async () => {
    expect(await linked(note, options(true, true))).toContain('A linked footnote goes here.');
  });

  it('goes on in one note, where it has more than one paragraph', async () => {
    expect(await linked(`One.${PARA}Two.`)).toContain('\n[^fn1]: One.\n\tTwo.\n\n[^cf1]: Inline');
  });

  it('keeps a style that starts or ends at the mark of Use footnote marker', async () => {
    const { dir, files } = fixtureFiles({
      format: bareSections,
      items: [
        {
          id: 'L',
          text: `${link('scrivcmt://C1', '<$Scr_Ps::0>*')}Head${link('scrivcmt://C2', '*<!$Scr_Ps::0>')}${PARA}plain`,
          styles: [STYLES.codeBlock],
          comment: [
            { id: 'C1', text: 'one', footnote: true },
            { id: 'C2', text: 'two', footnote: true },
          ],
        },
      ],
      compile: options(false),
    });
    await files.writeAll([[`${dir}/${PREFERENCES}`, textBytes(preferences('Yes'))]]);
    const model = await readModel(await openInMemory(dir, files));
    expect(await compileModel(model)).toContain('```[^fn1]Head```[^fn2]\nplain');
  });

  it.each([
    ['Yes', 'Words[^fn1] and here[^fn2].'],
    ['No', 'Words*[^fn1] and here[^fn2].'],
  ])('leaves out the mark of Use footnote marker, where it is set to %s', async (on, text) => {
    const { dir, files } = fixtureFiles({
      items: [
        {
          id: 'L',
          text: `Words${link('scrivcmt://C1', '*')} and ${link('scrivcmt://C2', 'here')}.`,
          comment: [
            { id: 'C1', text: 'one', footnote: true },
            { id: 'C2', text: 'two', footnote: true },
          ],
        },
      ],
      compile: options(false),
    });
    await files.writeAll([[`${dir}/${PREFERENCES}`, textBytes(preferences(on))]]);
    const model = await readModel(await openInMemory(dir, files));
    expect(await compileModel(model)).toContain(text);
  });
});

/** Documents with these texts, compiled with their footnotes. */
const notes = (...texts: string[]) => ({
  items: texts.map((text, at) => ({ id: `N${at}`, text })),
  compile: options(false),
});

describe('a referenced inline footnote', () => {
  it('has the text of the footnote that starts with its reference, in any document', async () => {
    const output = await compile(
      notes(
        `Text${footnote(' [Long] A long note ')}.`,
        `See${footnote('[Long]')}, then${footnote('other')}, and${footnote('[Long]')}.`,
      ),
    );
    expect(output).toContain('Text.');
    expect(output).toContain('See[^cf1], then[^cf2], and[^cf3].');
    expect(output).toMatch(
      /\n\n\[\^cf1\]: A long note\n\n\[\^cf2\]: other\n\n\[\^cf3\]: A long note$/,
    );
  });

  it('joins beside a linked footnote, with its text in a document that another includes', async () => {
    const output = await compile({
      items: [
        {
          id: 'A',
          text: `a${footnote('[R]')} ${link('scrivcmt://C1', 'b')}`,
          comment: { id: 'C1', text: 'linked', footnote: true },
        },
        { id: 'B', text: link('scrivlnk://C', '<$include>') },
      ],
      topLevel: [{ id: 'C', text: `c${footnote('[R] The note')}` }],
      compile: options(false),
    });
    expect(output).toContain('a[^cf1] b[^fn1]');
    expect(output).toContain('[^cf1]: The note');
    expect(output).toContain('[^fn1]: linked');
  });

  it('is one in the form of a citation of Pandoc too, where that is all of its text', async () => {
    const cited = await compile(
      notes(`a${footnote('[@smith2020]')} b${footnote('[@smith2020] argues the opposite.')}`),
    );
    expect(cited).toContain('a[^cf1] b\n');
    expect(cited).toMatch(/\n\n\[\^cf1\]: argues the opposite\.$/);
  });

  it('is a footnote of its own with no text or no place, or with two texts', async () => {
    const alone = await compile(notes(`a${footnote('[R]')} b${footnote('[S] text')}`));
    expect(alone).toMatch(/\[\^cf1\]: \[R\]\n\n\[\^cf2\]: \[S\] text$/);
    const twice = await compile(
      notes(`a${footnote('[R]')} b${footnote('[R] one')} c${footnote('[R] two')}`),
    );
    expect(twice).toContain('a[^cf1] b[^cf2] c[^cf3]');
    expect(twice).toContain('[^cf2]: [R] one');
  });
});

/** An item whose text links to a comment of its own. */
const commented = (id: string, comment: string): ItemSpec => ({
  id,
  text: `Words ${link(`scrivcmt://${comment}`, 'here')}.`,
  comment: { id: comment, text: `note ${comment}` },
});

describe('the comment template', () => {
  it('counts comments once each, apart from the text, and dates them in short format', async () => {
    const now = new Date(2026, 0, 2);
    const output = await compileProject(
      await fixtureProject({
        items: [commented('A', 'C1'), { id: 'B', text: 'Body <$n>.' }, commented('C', 'C2')],
        compile: ({ projectSettings }) => {
          projectSettings.options.removeComments = false;
        },
        format: (format) => {
          format.footnotesAndComments = {
            comments: {
              annotationPrefix: '',
              annotationSuffix: '',
              commentFormat: { use: true, template: '<$lnk> [<$n>|<$n>] <$date>' },
            },
          };
        },
      }),
      { author: 'Ada', now },
    );
    const date = now.toLocaleString(LOCALE, DATE_STYLES.short);
    expect(output).toContain(`Words here [1|1] ${date}.`);
    expect(output).toContain('Body 1.');
    expect(output).toContain(`Words here [2|2] ${date}.`);
  });
});

/**
 * The project that the trial of a setting with no effect starts from. It holds text, items and
 * settings of each kind that such a setting would change, so that an effect shows in the text.
 */
import { STYLES } from '../fixture.ts';
import {
  annotation,
  footnote,
  link,
  LIST,
  listItem,
  PARA,
  PLAIN,
  preserved,
  struck,
  table,
} from '../rtf-builder.ts';
import { inParagraphStyle, inStyle, PICTURE } from '../setting-trial.ts';
import type { Setup } from '../setting-trial.ts';

const OPTIONS = 'CompileSettings/ProjectSettings/Options';
const MATTER = 'CompileSettings/FormatSettings/Format/FrontAndBackMatter';
const LAYOUT = 'CompileFormat/SectionLayouts/Layout';
const BETWEEN = 'CompileFormat/SeparatorSettings/TextSeparators/Between';

/** The text of its first document, a paragraph for each kind of formatting, note and link. */
const TEXT = [
  String.raw`{\i slanted} {\ul under} {\b loud} {\cf1\cb1\highlight1\f1\fs40 bright} ${struck('gone')} <$wc>`,
  `${link('https://a.test', 'site')} ${link('scrivlnk://B', 'Second')} **typed** text`,
  `noted${footnote('inline note')} ${link('scrivcmt://N', 'marked')} ${annotation('remark')} ${link('scrivcmt://C', 'said')}`,
  PICTURE,
  '',
  String.raw`\pard\qr\li400\fi200 \tab indented`,
  `\\pard ${preserved('kept')}`,
  inParagraphStyle('boxed'),
  `a ${inStyle('styled', 1)} word`,
  `${LIST}${listItem(1, 0, '-', 'item')}${PLAIN}`,
].join(PARA);

/** The project, with each option that writes one of these kinds on. */
export const RICH: Setup = {
  items: [
    {
      id: 'PART',
      type: 'Folder',
      title: 'Part',
      synopsis: 'first *part*',
      children: [
        {
          id: 'A',
          title: 'A *starred* title',
          text: `${TEXT}${table([
            [{ text: 'a' }, { text: 'b' }],
            [{ text: 'c' }, { text: 'd' }],
          ])}`,
          synopsis: 'gist *with* stars',
          notes: 'an aside',
          label: '1',
          styles: [STYLES.marked, 'S-LOUD'],
          comment: [
            { id: 'N', text: 'linked note', footnote: true },
            { id: 'C', text: 'comment' },
          ],
        },
        { id: 'B', title: 'Second', text: 'one two three', status: '2' },
      ],
    },
  ],
  topLevel: [
    {
      id: 'FM',
      type: 'Folder',
      title: 'Front',
      children: [{ id: 'COVER', title: 'Cover', text: 'hello' }],
    },
    {
      id: 'BM',
      type: 'Folder',
      title: 'Back',
      children: [{ id: 'THANKS', title: 'Thanks', text: 'goodbye' }],
    },
  ],
  styles: [{ name: 'Loud', id: 'S-LOUD', type: 'Char' }],
  format: (format) => {
    for (const layout of format.sectionLayouts) {
      layout.include = { titles: true, synopses: true, text: true, notes: true };
    }
    format.styles!.push({ name: 'Loud', id: 'F-LOUD', type: 'Char', prefix: '!', suffix: '!' });
    format.replacements = [{ replace: 'two', with: '2' }];
  },
  compile: ({ projectSettings }) =>
    void (projectSettings.replacements = [{ replace: 'three', with: '3' }]),
  set: {
    [`${OPTIONS}/ConvertRichTextToMMD`]: 'Yes',
    [`${OPTIONS}/ConvertLinksToMMD`]: 'Yes',
    [`${LAYOUT}/UppercasedFirstWords`]: '1',
    [`${LAYOUT}/BlankLineSeparator`]: '#',
    [`${LAYOUT}/Titles/Prefix`]: 'Nr ',
    [BETWEEN]: '***',
    [`${BETWEEN}@Type`]: 'Custom',
    'CompileFormat/Layout/DocumentSuffix': 'The end',
    [`${MATTER}/DefaultFrontMatter`]: 'FM',
    [`${MATTER}/DefaultFrontMatter@Add`]: 'Yes',
    [`${MATTER}/DefaultBackMatter`]: 'BM',
    [`${MATTER}/DefaultBackMatter@Add`]: 'Yes',
    // Scrivener's own settings hold Yes for each of these, which would leave their trials no change.
    [`${OPTIONS}/Ebook/StartAfterFrontMatter`]: 'No',
    [`${OPTIONS}/Scriptwriting/IncludeTitles`]: 'No',
    [`${OPTIONS}/Scriptwriting/IncludeSynopses`]: 'No',
    [`${OPTIONS}/Scriptwriting/CommentsAsScriptNotes`]: 'No',
    'CompileFormat/Transformations/UnderlineHyperlinks': 'No',
  },
};

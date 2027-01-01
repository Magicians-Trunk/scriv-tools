/**
 * The small projects that Scrivener opened, changed and compiled, each beside its compile. A
 * description here holds what Scrivener saved in one, and the IDs that tests name.
 */
import type { ItemSpec } from './binder-items.ts';
import type { LayoutSpec, ProjectSpec } from './project-builder.ts';
import { bold, footnote, italic, link, PARA } from './rtf-builder.ts';
import { stripedPng } from './sitting-image.ts';

const BOTH = 'Titles="Yes" Text="Yes"';

/** A layout of the title and the text, with these settings of the title. */
const titled = (name: string, titles: string): LayoutSpec => ({
  name,
  include: BOTH,
  settings: `<Titles>${titles}</Titles>`,
});

/** One text of its own section type for each layout, by the layout's name. */
const oneOfEach = (layouts: LayoutSpec[], item: (name: string) => ItemSpec): ItemSpec[] =>
  layouts.map(({ name }) => ({ section: name, text: `${name} text.`, ...item(name) }));

/** Each section type of the project's own, with the layout of the same name. */
const sameNames = (names: string[]) => Object.fromEntries(names.map((name) => [name, name]));

const CASES = [
  titled(
    'Upper Prefix',
    '<Prefix Case="Uppercase"><![CDATA[part <$n> of <$projecttitle>: ]]></Prefix>',
  ),
  titled('Lower Suffix', '<Suffix Case="Lowercase"><![CDATA[ (In <$projecttitle>)]]></Suffix>'),
  titled('Lower Title', '<TitleCase>Lowercase</TitleCase>'),
];

/** The case of a title, and of what is written around it. */
const cases: ProjectSpec = {
  title: 'Sitting Case Mixed',
  sectionTypes: CASES.map(({ name }) => name),
  formats: [
    {
      name: 'Sitting Case',
      id: 'FC800000-0000-4000-8000-000000000001',
      layouts: CASES,
      assign: {
        Heading: 'Lower Title',
        Section: 'Lower Title',
        ...sameNames(CASES.map(({ name }) => name)),
      },
    },
  ],
  items: oneOfEach(CASES, (name) => ({ title: `${name} Mixed Title` })),
};

const TARGET = (number: number) => `C2000000-0000-4000-8000-00000000000${number}`;

const LINKED = [
  titled('Plain', ''),
  titled('Run In', '<RunInHead>Yes</RunInHead>'),
  titled('No Hashes', '<MMDHashCount>0</MMDHashCount>'),
  titled('Prefix Outside', '<Prefix HashesInside="No"><![CDATA[Part ]]></Prefix>'),
  titled('Suffix Outside', '<Suffix HashesInside="No"><![CDATA[ (end)]]></Suffix>'),
];

/** A link to the target of a layout, by its place among them. */
const linkTo = (at: number) => link(`scrivlnk://${TARGET(at + 1)}`, `${LINKED[at]!.name} Target`);

/** Links to items whose titles have a prefix, a suffix, no hashes, or the text on their line. */
const titleLinks: ProjectSpec = {
  title: 'Sitting Title Links',
  sectionTypes: LINKED.map(({ name }) => name),
  options: { convertLinksToMmd: true },
  formats: [
    {
      name: 'Sitting Title Links',
      id: 'FC200000-0000-4000-8000-000000000001',
      layouts: LINKED,
      assign: { Heading: 'Plain', Section: 'Plain', ...sameNames(LINKED.map(({ name }) => name)) },
    },
  ],
  items: [
    { title: 'Metadata', section: 'Plain', text: `See: ${linkTo(0)}` },
    {
      title: 'Links',
      section: 'Plain',
      text: LINKED.map(({ name }, at) => `To ${name} Target: ${linkTo(at)}`).join(PARA),
    },
    ...oneOfEach(LINKED, (name) => ({
      id: TARGET(LINKED.findIndex((layout) => layout.name === name) + 1),
      title: `${name} Target`,
    })),
  ],
};

const chapter = (title: string, children: ItemSpec[] = []): ItemSpec => ({
  title,
  section: 'Chapter',
  text: `${title === 'Gamma Child' ? 'Gamma child' : title} text.`,
  children,
});

const part = (title: string, text: string, children: ItemSpec[]): ItemSpec => ({
  type: 'Folder',
  title,
  section: 'Part',
  text,
  children,
});

const COLLECTION = '40BEAB08-0F66-4374-8647-E23C8864FAEC';
const ALPHA = 'B77A3F3C-CD55-475F-BFA8-372E4AC811FA';
const GAMMA = '7A95AB55-7BA6-4E27-A13A-44467A54E007';

/** Parts of numbered chapters, front matter, and a collection that the compile filters by. */
const groups: ProjectSpec = {
  title: 'Sitting Groups',
  itemIds: {
    'Part One': '1C264E60-8B9D-4E84-99D0-8A1302D6DD0D',
    Alpha: ALPHA,
    Beta: '35B124B0-4E66-402C-8828-656F46CE0E09',
    'Part Two': '54C28CCC-1E87-4C18-9FCE-EBF21449B1DF',
    Gamma: GAMMA,
  },
  sectionTypes: ['Part', 'Chapter'],
  typeIds: {
    Part: '29980D46-953E-4488-8433-797346178D58',
    Chapter: '98D49FB3-EF08-4816-89A3-AB536DAEB08C',
  },
  collections: [{ id: COLLECTION, title: 'Sitting Collection', items: [ALPHA, GAMMA] }],
  content: {
    treatAsComplete: true,
    includeGroupText: true,
    includeSelectionDescendants: true,
    filter: { state: 'On', exclude: false, type: 'Collection', collectionId: COLLECTION },
  },
  formats: [
    {
      name: 'Sitting Groups',
      id: 'FC300000-0000-4000-8000-000000000001',
      layouts: [
        titled('Part', '<Prefix><![CDATA[Part <$n:part>: ]]></Prefix>'),
        titled('Chapter', '<Prefix><![CDATA[<$n:chapter>. ]]></Prefix>'),
      ],
      assign: { Heading: 'Part', Section: 'Chapter', Part: 'Part', Chapter: 'Chapter' },
    },
  ],
  items: [
    part('Part One', 'Part one text.', [chapter('Alpha'), chapter('Beta')]),
    part('Part Two', 'Part two text.', [
      chapter('Gamma', [chapter('Gamma Child')]),
      chapter('Delta'),
    ]),
  ],
  frontMatter: {
    id: 'C3000000-0000-4000-8000-000000000099',
    type: 'Folder',
    title: 'Front Matter',
    children: [{ title: 'Title Page', section: 'Chapter', text: 'Front matter page.' }],
  },
};

/** The picture's width and height, in pixels, and its dots to the inch: it prints at 72 by 48 points. */
const PICTURE = { width: 288, height: 192, dpi: 288 };
const TWIPS = 1440;

/** The picture as a text holds one, with a name of its own and its size at that many dots. */
function picture(name: string): string {
  const { width, height, dpi } = PICTURE;
  const bytes = Buffer.from(stripedPng(width, height)).toString('hex');
  const goal = (pixels: number) => Math.round((pixels * TWIPS) / dpi);
  return (
    `{\\*\\shppict{\\pict {\\*\\nisusfilename ${name}}\\picw${width}\\pich${height}` +
    `\\picwgoal${goal(width)}\\pichgoal${goal(height)}\\pngblip ${bytes}}}`
  );
}

/** Bold, italics, a link and a footnote that a compile writes as Markdown, and a picture. */
const richText: ProjectSpec = {
  title: 'Sitting Rich Text',
  options: { convertRichTextToMmd: { convert: true }, convertLinksToMmd: true },
  formats: [{ name: 'Sitting Rich Text', id: 'FC500000-0000-4000-8000-000000000001' }],
  items: [
    {
      title: 'Rich Text',
      text: [
        `Plain, ${bold('bold')}, ${italic('italic')}, ${bold(italic('bold italic'))}.`,
        `Nested: ${bold(`bold with ${italic('italic')} inside`)}.`,
        `A web link: ${link('https://example.com/', italic('italic link'))}.`,
        `A note${footnote(`Footnote with ${bold('bold')} inside.`)} here.`,
        bold('Bold to the end of the paragraph'),
      ].join(PARA),
    },
    { title: 'Images', text: `An image follows.${picture('density-300dpi')}` },
  ],
};

/** Titles on the line of the text, whose first two words are in capitals. */
const RUN_IN = {
  'Text Section with Heading':
    '<UppercasedFirstWords>2</UppercasedFirstWords><Titles><RunInHead>Yes</RunInHead></Titles>',
};

/** A format of the project's own, a copy of it, and a new format beside them. */
const newFormat: ProjectSpec = {
  title: 'Sitting New Format',
  formats: [
    {
      name: 'Sitting Old Format',
      id: 'FC600000-0000-4000-8000-000000000001',
      layoutSettings: RUN_IN,
    },
    {
      name: 'Sitting Duplicate',
      id: '3769F658-D8D4-49D0-81C6-EDC9A6EE0BAE',
      layoutSettings: RUN_IN,
    },
  ],
  newFormats: ['Sitting New Format'],
  items: [
    {
      type: 'Folder',
      title: 'Chapter Folder',
      children: [
        { title: 'First Scene', text: 'First scene text.' },
        { title: 'Second Scene', text: 'Second scene text.' },
      ],
    },
  ],
};

export const SAVED_PROJECTS: Record<string, ProjectSpec> = {
  'sitting-case': cases,
  'sitting-groups': groups,
  'sitting-new-format': newFormat,
  'sitting-rich-text': richText,
  'sitting-title-links': titleLinks,
};

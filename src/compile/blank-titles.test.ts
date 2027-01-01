import { describe, expect, it } from 'vite-plus/test';
import type { ItemSpec } from '../../test/binder-items.ts';
import { fixtureProject } from '../../test/fixture.ts';
import { compileOn } from '../../test/setting-trial.ts';
import type { Trial } from '../../test/setting-trial.ts';
import { link } from '../../test/rtf-builder.ts';
import { itemTrails } from '../project/item-trails.ts';
import { indexBinder } from '../project/project.ts';
import { readForEditing } from '../edit/editable.ts';
import { projectStructureAsync } from '../binder/structure.ts';

const LAYOUT = 'CompileFormat/SectionLayouts/Layout';
const LOOKS = 'CompileFormat/FormattingOptions';
const LINKS = { 'CompileSettings/ProjectSettings/Options/ConvertLinksToMMD': 'Yes' };
const PREFIX = { [`${LAYOUT}/Titles/Prefix`]: 'Nr ' };

/** Each placeholder that writes a title. */
const NAMES = '<$title>|<$parenttitle>|<$title_no_spaces>|<$level1_title>';

/** The settings that a title, or its heading, can take part in. */
const FORMATS: Record<string, Trial['set']> = {
  'the plain format': {},
  'a title prefix and suffix': { ...PREFIX, [`${LAYOUT}/Titles/Suffix`]: ' end' },
  'closing hashes': { 'CompileFormat/MMD/AddClosingHashesToTitles': 'Yes' },
  'placeholder titles': { [`${LOOKS}/IncludePlaceholderTitles`]: 'Yes' },
  'plain placeholder titles': {
    ...PREFIX,
    [`${LOOKS}/IncludePlaceholderTitles`]: 'Yes',
    [`${LOOKS}/PlaceholderTitlesOmitPrefixAndSuffix`]: 'Yes',
  },
  'run-in titles': { [`${LAYOUT}/Titles/RunInHead`]: 'Yes' },
  links: LINKS,
  'updated links': {
    ...LINKS,
    ...PREFIX,
    'CompileFormat/TitleLinks/UpdateLinksWithPrefixAndSuffix': 'Yes',
  },
  "Pandoc's syntax": { ...LINKS, 'CompileFormat/MMD/UsePandocSyntax': 'Yes' },
};

/** Items with this title, or none, that name themselves and one another. */
function titledItems(title: string | undefined): ItemSpec[] {
  const named = title === undefined ? {} : { title };
  return [
    { id: 'T', title: 'List', text: `<$toc> ${link('scrivlnk://U', 'to u')}` },
    { id: 'U', ...named, text: `body\\\n${NAMES}` },
    {
      id: 'F',
      type: 'Folder',
      ...named,
      children: [{ id: 'K', title: 'Kid', text: `${NAMES} <$img:gone>` }],
    },
    { id: 'E', ...named, text: '<$img:gone>' },
  ];
}

/** What the commands show of a binder whose items have this title, or none. */
async function shown(title: string | undefined) {
  const model = await readForEditing(await fixtureProject({ items: titledItems(title) }));
  const { binder } = model.project;
  const items = [...indexBinder(binder).byId.values()];
  return {
    structure: await projectStructureAsync(model.project, model.documents.promises),
    trails: await itemTrails(model.project, model.documents.promises, items),
  };
}

describe.each([
  ['an empty title', ''],
  ['a title of spaces alone', '  '],
])('%s is no title', (_what, blank) => {
  it.each(Object.entries(FORMATS))('in a compile with %s', async (_name, set) => {
    const none = await compileOn({ items: titledItems(undefined), set: { ...set } });
    expect(await compileOn({ items: titledItems(blank), set: { ...set } })).toEqual(none);
  });

  it('in the binder that the commands show', async () => {
    expect(await shown(blank)).toEqual(await shown(undefined));
  });
});

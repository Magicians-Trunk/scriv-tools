import { describe, expect, it } from 'vite-plus/test';
import * as path from 'node:path';
import { fixtureFiles } from '../../test/fixture.ts';
import { LIST, PLAIN } from '../../test/rtf-builder.ts';
import { applyEdits, readForEditing } from './editable.ts';
import type { EditingModel } from './editable.ts';
import type { WrittenParagraph } from './paragraph-edits.ts';
import { findItems, parseSelector } from '../binder/selector.ts';
import { markdownItems, readItems, structuredItems } from '../markdown/item-forms.ts';
import { markdownEdits, structuredEdits } from '../markdown/item-imports.ts';
import { styleRoles } from '../markdown/style-mapping.ts';
import { latin1Bytes, latin1Text } from '../project/files.ts';
import { openInMemory } from '../project/project.ts';
import { saveProject } from '../project/save.ts';

/** A heading spaced before, as Scrivener writes one, and a bullet marked in code page bytes. */
const HEADING = String.raw`\pard\tx560\sb294\pardirnatural\partightenfactor0
<$Scr_H::1><$Scr_Ps::0>Isolation<!$Scr_H::1><!$Scr_Ps::0>\
`;
const BYTES = String.raw`{\listtext	\'95	}`;

/** A document whose second item has a `\pard` of its own, though its layout is the first's. */
const OWN_PARD = `${HEADING}${LIST}\\ls1\\ilvl0 ${BYTES}one\\\n${LIST}\\ls1\\ilvl0 ${BYTES}two\\\n${BYTES}three\\\n${PLAIN}after`;

/** Item A's paragraphs in the structured form, and in Markdown, as export writes them. */
type Change = {
  json: (paragraphs: WrittenParagraph[]) => WrittenParagraph[];
  md: (text: string) => string;
};

/**
 * Item A edited in a form, imported and saved: its RTF before and after. `header` changes its RTF
 * first, and `project` the project read to edit it.
 */
async function imported(
  text: string,
  form: 'json' | 'md',
  change: Change,
  header = (rtf: string) => rtf,
  project = (_model: EditingModel) => {},
) {
  const { dir, files } = fixtureFiles({
    items: [{ id: 'A', title: 'A', text, styles: ['Heading 1'] }],
  });
  const file = path.join(dir, 'Files', 'Data', 'A', 'content.rtf');
  await files.writeAll([
    [file, latin1Bytes(header(latin1Text(await files.promises.readFile(file))))],
  ]);
  const before = latin1Text(await files.promises.readFile(file));
  const model = await readForEditing(await openInMemory(dir, files));
  project(model);
  const items = await readItems(
    model,
    await findItems(model.project, model.documents.promises, parseSelector(['id:A']).items!),
  );
  const roles = styleRoles(model.project);
  const compiles = { pieces: new Map([['A', ['A']]]) };
  const { edits, problems } =
    form === 'json'
      ? await structuredEdits(
          model,
          items,
          structuredItems(items, roles, compiles).map((each) => ({
            ...each,
            paragraphs: change.json(each.paragraphs),
          })),
          roles,
        )
      : await markdownEdits(model, items, change.md(markdownItems(items, roles, compiles)), roles);
  expect(problems).toEqual([]);
  await saveProject(model.project, {
    documents: await applyEdits(model.project, model.documents.promises, edits),
  });
  return { before, after: latin1Text(await files.promises.readFile(file)) };
}

/** `was` reworded to `now`, in either form. */
const reworded = (was: string, now: string): Change => ({
  json: (read) =>
    read.map((paragraph) =>
      paragraph.text[0]?.text === was ? { ...paragraph, text: [{ text: now }] } : paragraph,
    ),
  md: (text) => text.replace(`* ${was}\n`, `* ${now}\n`),
});

const FORMS = ['json', 'md'] as const;

describe('a list paragraph written again', () => {
  it.each(FORMS)(
    'keeps its own paragraph definition, and its marker in bytes (%s)',
    async (form) => {
      const { before, after } = await imported(OWN_PARD, form, reworded('two', 'two.  More.'));
      expect(after).toBe(before.replace('two\\', 'two.  More.\\'));
    },
  );

  it.each(FORMS)('names its list again where its source did (%s)', async (form) => {
    const item = `\\ls1\\ilvl0 ${BYTES}`;
    const text = `${LIST}${item}one\\\n${item}two\\\n${PLAIN}after`;
    const { before, after } = await imported(text, form, reworded('two', 'two more'));
    expect(after).toBe(before.replace('two\\', 'two more\\'));
  });

  it.each(FORMS)('leaves the paragraphs after it as they were (%s)', async (form) => {
    const bold = String.raw`{\listtext	\uc0\u8226 	}`;
    const text = `${LIST}\\ls1\\ilvl0 \\b0 ${bold}one\\\n\\uc0 ${BYTES}two\\\n${BYTES}three\\\n${PLAIN}after`;
    const { before, after } = await imported(text, form, reworded('two', 'two more'));
    expect(after).toBe(before.replace(`\\uc0 ${BYTES}two\\`, `\\uc0 ${BYTES}two more\\`));
  });

  it.each(FORMS)(
    'keeps its marker in bytes when it moves, under the list’s `\\pard` (%s)',
    async (form) => {
      const moved: Change = {
        json: ([heading, one, two, three, ...rest]) => [heading!, three!, one!, two!, ...rest],
        md: (text) => text.replace('* one\n* two\n* three\n', '* three\n* one\n* two\n'),
      };
      const { before, after } = await imported(OWN_PARD, form, moved);
      const run = `${LIST}\\ls1\\ilvl0 ${BYTES}three\\\n${BYTES}one\\\n`;
      expect(before).not.toContain(run);
      expect(after).toContain(run);
      expect(after).not.toContain('\\u8226 \t}');
    },
  );
});

/** Paragraphs with `text` added after the one that reads `after`, as it is. */
const added = (after: string, text: string): Change => ({
  json: (read) =>
    read.flatMap((paragraph) =>
      paragraph.text[0]?.text === after
        ? [paragraph, { ...paragraph, text: [{ text }] }]
        : [paragraph],
    ),
  md: (markdown) => markdown.replace(`* ${after}\n`, `* ${after}\n* ${text}\n`),
});

describe('a list paragraph added', () => {
  it.each(FORMS)('joins the list beside it as one more line of it (%s)', async (form) => {
    const text = `${LIST}\\ls1\\ilvl0 \\b0 ${BYTES}one\\\n${BYTES}two\\\n${PLAIN}after`;
    const { before, after } = await imported(text, form, added('two', 'three'));
    expect(after).toBe(before.replace('two\\\n', `two\\\n${BYTES}three\\\n`));
  });
});

/** The project's Bullet List style made a list style, as a new project's is. */
function bulletStyle({ project }: EditingModel) {
  project.styles.find(({ name }) => name === 'Bullet List')!.lists = ['{disc}'];
}

/** A list as Scrivener writes one in no style: `\ls` on its `\pard`'s line, spaced after. */
const SPACED = String.raw`\pard\sa280\pardirnatural\partightenfactor0\ls1\ilvl0
`;

/** Items that read `words` added after the one that reads `two`, as it is. */
const appended = (words: string[]): Change => ({
  json: (read) =>
    read.flatMap((paragraph) =>
      paragraph.text[0]?.text === 'two'
        ? [paragraph, ...words.map((text) => ({ ...paragraph, text: [{ text }] }))]
        : [paragraph],
    ),
  md: (markdown) => markdown.replace('* two\n', `* two\n${words.map((w) => `* ${w}\n`).join('')}`),
});

describe('items added to a list in no style, where a list style exists', () => {
  const list = `${PLAIN}intro\\\n${SPACED}${BYTES}one\\\n${BYTES}two`;
  const cases = FORMS.flatMap((form) => [
    [form, ['three']] as const,
    [form, ['three', 'four']] as const,
  ]);

  it.each(cases)('join it at the document’s end (%s, %j)', async (form, words) => {
    const { before, after } = await imported(
      list,
      form,
      appended([...words]),
      undefined,
      bulletStyle,
    );
    const items = words.map((word) => `\\\n${BYTES}${word}`).join('');
    expect(after).toBe(before.replace(`${BYTES}two}`, `${BYTES}two${items}}`));
  });

  it.each(cases)('join it before what follows (%s, %j)', async (form, words) => {
    const text = `${list}\\\n${PLAIN}after`;
    const { before, after } = await imported(
      text,
      form,
      appended([...words]),
      undefined,
      bulletStyle,
    );
    const items = words.map((word) => `${BYTES}${word}\\\n`).join('');
    expect(after).toBe(before.replace(`${BYTES}two\\\n`, `${BYTES}two\\\n${items}`));
  });

  const starting = FORMS.flatMap((form) => [
    [form, ['zero']] as const,
    [form, ['minus', 'zero']] as const,
  ]);

  it.each(starting)(
    'join it at its start, under the list’s one `\\pard` (%s, %j)',
    async (form, words) => {
      const first: Change = {
        json: (read) =>
          read.flatMap((paragraph) =>
            paragraph.text[0]?.text === 'one'
              ? [...words.map((text) => ({ ...paragraph, text: [{ text }] })), paragraph]
              : [paragraph],
          ),
        md: (md) => md.replace('* one\n', `${words.map((w) => `* ${w}\n`).join('')}* one\n`),
      };
      const { before, after } = await imported(list, form, first, undefined, bulletStyle);
      const items = words.map((word) => `${BYTES}${word}\\\n`).join('');
      expect(after).toBe(before.replace(`${SPACED}${BYTES}one`, `${SPACED}${items}${BYTES}one`));
    },
  );
});

describe('a paragraph whose kind changes', () => {
  it.each(FORMS)('leaves a list for plain text in plain text’s look (%s)', async (form) => {
    const plain: Change = {
      json: (read) =>
        read.map((paragraph) =>
          paragraph.text[0]?.text === 'two' ? { text: paragraph.text } : paragraph,
        ),
      md: (text) => text.replace('* two\n', '\ntwo\n\n'),
    };
    const { before, after } = await imported(OWN_PARD, form, plain);
    const item = `${LIST}\\ls1\\ilvl0 ${BYTES}`;
    // The item written anew names its list as Scrivener does, with no space before its marker.
    const anew = `${LIST}\\ls1\\ilvl0${BYTES}`;
    expect(after).toBe(before.replace(`${item}two\\\n${BYTES}`, `${PLAIN}two\\\n${anew}`));
  });

  it.each(FORMS)('joins the list on either side of it, which stays one list (%s)', async (form) => {
    const item = `${LIST}\\ls1\\ilvl0 ${BYTES}`;
    const text = `${item}one\\\n${PLAIN}mid\\\n${item}two\\\n${PLAIN}after`;
    const listed: Change = {
      json: (read) =>
        read.map((paragraph) =>
          paragraph.text[0]?.text === 'mid' ? { ...paragraph, list: read[0]!.list! } : paragraph,
        ),
      md: (markdown) => markdown.replace('\nmid\n', '\n* mid\n'),
    };
    const { before, after } = await imported(text, form, listed);
    expect(after).toBe(before.replace(`${PLAIN}mid`, `${BYTES}mid`));
  });
});

/** The paragraph that reads `first` made plain text, in either form. */
const firstPlain: Change = {
  json: (read) =>
    read.map((paragraph) =>
      paragraph.text[0]?.text === 'first' ? { text: paragraph.text } : paragraph,
    ),
  md: (markdown) => markdown.replace(/^(?:1\.|\*) first\n/m, '\nfirst\n'),
};

/** A header whose override `\ls2` names list 1, as `\ls1` does. */
const bothOnListOne = (rtf: string) =>
  rtf.replace('\\listid2\\listoverridecount0', '\\listid1\\listoverridecount0');

/** A header whose bullet list writes its first level's marker in code page bytes. */
const bulletInBytes = (rtf: string) => rtf.replace("\\'01\\uc0\\u8226 ;", "\\'01\\'95;");

/** An RTF document's list table, but for its closing brace. */
const listTable = (rtf: string) =>
  rtf.slice(rtf.indexOf('{\\*\\listtable'), rtf.indexOf('}{\\*\\listoverridetable'));

describe('the lists a document defines', () => {
  it.each(FORMS)('lose one an edit leaves with no item (%s)', async (form) => {
    const text = `${LIST}\\ls1\\ilvl0 ${BYTES}one\\\n\\ls2\\ilvl0 {\\listtext\t1.\t}first\\\n${PLAIN}after`;
    const { before, after } = await imported(text, form, firstPlain);
    expect(before).toContain('\\listid2');
    expect(after).not.toContain('\\listid2');
    expect(after).not.toContain('\\ls2');
    expect(after).toContain('\\listoverride\\listid1\\listoverridecount0\\ls1}');
  });

  it.each(FORMS)('keep a list another override still names (%s)', async (form) => {
    const text = `${LIST}\\ls1\\ilvl0 ${BYTES}one\\\n\\ls2\\ilvl0 ${BYTES}first\\\n${PLAIN}after`;
    const { before, after } = await imported(text, form, firstPlain, bothOnListOne);
    expect(before).toContain('\\listoverride\\listid1\\listoverridecount0\\ls2}');
    expect(after).not.toContain('\\ls2');
    expect(after).toContain(
      '{\\*\\listoverridetable{\\listoverride\\listid1\\listoverridecount0\\ls1}}',
    );
    expect(after).toContain('{\\listname ;}\\listid1}');
  });

  it('keep the bytes of the ones they had, where an edit adds one (md)', async () => {
    const text = `${LIST}\\ls1\\ilvl0 ${BYTES}one\\\n${PLAIN}after`;
    const another: Change = {
      json: (read) => read,
      md: (md) => md.replace('after\n', 'after\n\n* new\n'),
    };
    const { before, after } = await imported(text, 'md', another, bulletInBytes);
    const [had] = listTable(before).split('\\listid1}');
    expect(had).toContain("{\\leveltext\\leveltemplateid1\\'01\\'95;}");
    const listThree = String.raw`{\list\listtemplateid3\listhybrid{\listlevel\levelnfc23\levelnfcn23\leveljc0\leveljcn0\levelfollow0\levelstartat1\levelspace360\levelindent0{\*\levelmarker \{disc\}}{\leveltext\leveltemplateid201\'01\uc0${'\\u8226'} ;}{\levelnumbers;}\fi-360\li720\lin720 }{\listname ;}\listid3}`;
    expect(listTable(after)).toBe(`${listTable(before)}${listThree}`);
  });
});

describe('a paragraph added after one in another style', () => {
  it.each(FORMS)('takes the look of plain text, not of that style (%s)', async (form) => {
    const heading = HEADING.replace('Isolation', '\\b Isolation\\b0 ');
    const text = `${heading}${PLAIN}plain\\\n${LIST}\\ls1\\ilvl0 ${BYTES}one\\\n${PLAIN}after`;
    const inserted: Change = {
      json: ([first, ...rest]) => [first!, { text: [{ text: 'new words' }] }, ...rest],
      md: (markdown) => markdown.replace(/^.*Isolation.*$/m, '$&\n\nnew words'),
    };
    const { before, after } = await imported(text, form, inserted);
    // The text right above a list has no space, so the new words hold the space that parts the two.
    const spaced = PLAIN.replace('\\pardirnatural', '\\sa240\\pardirnatural');
    expect(after).toBe(before.replace(`${PLAIN}plain`, `${spaced}new words\\\n${PLAIN}plain`));
  });
});

describe('an edited run', () => {
  it.each(FORMS)('keeps a spacing of nothing it was read with (%s)', async (form) => {
    const text = `\\expnd0\\expndtw0\\kerning0\none\\\n${PLAIN}after`;
    const more: Change = {
      json: (read) =>
        read.map((paragraph) =>
          paragraph.text[0]?.text === 'one' ? { text: [{ text: 'one more' }] } : paragraph,
        ),
      md: (markdown) => markdown.replace('one\n', 'one more\n'),
    };
    const { before, after } = await imported(text, form, more);
    expect(after).toBe(before.replace('\\kerning0\none\\', '\\kerning0\none more\\'));
  });
});

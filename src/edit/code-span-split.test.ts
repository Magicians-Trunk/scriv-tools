import path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles } from '../../test/fixture.ts';
import { compileModel } from '../compile/compile.ts';
import { addMissingStyles } from '../compile/format-manage.ts';
import { readDocumentText } from '../document/document.ts';
import { styleRoles } from '../markdown/style-mapping.ts';
import { readModel } from '../project/model.ts';
import { openInMemory } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import type { MarkupNode } from '../rtf/markup.ts';
import type { CharacterFormat } from '../rtf/rich-text.ts';
import { readParagraphs } from './edit-pieces.ts';
import { applyEdits, readForEditing } from './editable.ts';
import { paragraphEdits } from './paragraph-edits.ts';
import type { WrittenParagraph } from './paragraph-edits.ts';
import { readTextAsync } from '../project/files.ts';
import type { Project } from '../project/project.ts';

/** A project whose item A is made, then changed, by the edits that give it these paragraphs. */
async function editing(paragraphs: WrittenParagraph[]) {
  const { dir, files } = fixtureFiles({ items: [{ id: 'A', title: 'A', text: 'x' }] });
  const project = await openInMemory(dir, files);
  const roles = styleRoles(project);
  addMissingStyles(project, [roles.code, roles.codeSpan], roles);
  const edit = async (after: WrittenParagraph[]) => {
    const { documents } = await readForEditing(project);
    const read = readParagraphs(project, await documents.promises.text('A'));
    const edits = paragraphEdits('A', read, after);
    await saveProject(project, { documents: await applyEdits(project, documents.promises, edits) });
  };
  await edit(paragraphs);
  return { project, edit };
}

/** Each character style item A's RTF opens: the text written in it, and how each part looks. */
async function spansOf({ dir, files }: Project) {
  const rtf = await readTextAsync(files.promises, path.join(dir, 'Files/Data/A/content.rtf'));
  const spans: { text: string; looks: CharacterFormat[] }[] = [];
  let open: (typeof spans)[number] | undefined;
  const walk = (nodes: MarkupNode[]) => {
    for (const node of nodes) {
      if (node.kind === 'style' && node.scope === 'character') {
        open = node.closing ? undefined : { text: '', looks: [] };
        if (open) {
          spans.push(open);
        }
      } else if (node.kind === 'text' && open) {
        open.text += node.text;
        open.looks.push(node.format);
      } else if ('content' in node) {
        walk(node.content);
      }
    }
  };
  for (const { content } of readDocumentText(rtf).paragraphs) {
    walk(content);
  }
  return spans;
}

const LATER = 'kettle.lid-opened';

describe('an edit that adds a code span before another', () => {
  const before: WrittenParagraph[] = [
    {
      text: [
        { text: 'warms the cups in ' },
        { text: 'north-shelf', style: 'Code Span' },
        { text: ' and on each painted TABLE every 40 minutes.  It hums ' },
        { text: LATER, style: 'Code Span' },
        { text: ' when one cools.' },
      ],
    },
  ];
  const after = structuredClone(before);
  after[0]!.text.splice(
    2,
    1,
    { text: ' and the tea spoons on each painted TABLE.  On ' },
    { text: 'north-shelf', style: 'Code Span' },
    { text: ", a SAUCER's rim comes from the clay its potter bakes.  It hums " },
  );

  it('writes the new code span whole, in one look, and leaves the later one as it was', async () => {
    const { project, edit } = await editing(before);
    const later = (await spansOf(project)).at(-1);
    await edit(after);
    const spans = await spansOf(project);
    expect(spans.map(({ text }) => text)).toEqual(['north-shelf', 'north-shelf', LATER]);
    expect(new Set(spans[1]!.looks.map((look) => JSON.stringify(look))).size).toBe(1);
    expect(spans.at(-1)).toEqual(later);
    const compiled = await compileModel(
      await readModel(await openInMemory(project.dir, project.files)),
      {
        onLeftAsWritten: () => {},
      },
    );
    expect(compiled).toContain(
      "TABLE.  On `north-shelf`, a SAUCER's rim comes from the clay its potter bakes.  " +
        `It hums \`${LATER}\` when one cools.`,
    );
  });
});

describe('an edit that changes the words before a code span, beside one whose span goes', () => {
  const before: WrittenParagraph[] = [
    {
      text: [
        { text: 'Label - tie every parcel to a ' },
        { text: 'ribbon', style: 'Code Span' },
        { text: ' of its own, holding its name on the shelf.' },
      ],
    },
    {
      text: [
        { text: 'Paper wrap - fold each corner in the brown sheet, using the ' },
        { text: 'ribbon', style: 'Code Span' },
        { text: ' knot and the stamp.' },
      ],
    },
  ];
  const after: WrittenParagraph[] = [
    {
      text: [
        {
          text: "Name label - tie every parcel to a string of its own holding its name on the shelf.  Any colour works; this parcel's is OliveGreen.",
        },
      ],
    },
    {
      text: [
        { text: 'Paper wrap - fold each corner in the brown sheet, with that string as its ' },
        { text: 'ribbon', style: 'Code Span' },
        { text: ' and then the stamp.  The clerk reads whichever string the knot holds.' },
      ],
    },
  ];

  it('keeps the code span left whole, in one look', async () => {
    const { project, edit } = await editing(before);
    await edit(after);
    const spans = await spansOf(project);
    expect(spans.map(({ text }) => text)).toEqual(['ribbon']);
    expect(new Set(spans[0]!.looks.map((look) => JSON.stringify(look))).size).toBe(1);
    const compiled = await compileModel(
      await readModel(await openInMemory(project.dir, project.files)),
      {
        onLeftAsWritten: () => {},
      },
    );
    expect(compiled).toContain('with that string as its `ribbon` and then the stamp.');
  });
});

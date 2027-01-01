/** Projects with comments whose words move, for the tests of where each comment goes. */
import { pickedFixes } from '../src/compile/fix-picks.ts';
import type { CompileXml } from '../src/compile/compile-xml.ts';
import { commentText } from '../src/document/document.ts';
import { markupText } from '../src/rtf/markup.ts';
import { textLinks } from '../src/rtf/text-links.ts';
import { applyUncompile } from '../src/uncompile/apply-uncompile.ts';
import { readUncompile } from '../src/uncompile/read-uncompile.ts';
import { uncompileChanges } from '../src/uncompile/uncompile-changes.ts';
import type { ItemSpec } from './binder-items.ts';
import type { inMemory } from './project-in-memory.ts';

/** A project in memory. */
export type Made = Awaited<ReturnType<typeof inMemory>>;

/** The Trash folder, which a project needs before an item can go there. */
export const TRASH: ItemSpec = { id: 'TRASH', title: 'Trash', type: 'TrashFolder' };

/** Compile settings that keep comments. */
export const kept = (settings: CompileXml) =>
  void (settings.projectSettings.options.removeComments = false);

/** Each comment of the Draft folder's items, by the item's title, with the words that link to it. */
export async function remarksOf(made: Made) {
  const { project, documents } = await made.model();
  const remarks: Record<string, string[]> = {};
  for (const { id, title } of project.binder[0]!.children) {
    const document = await documents.promises.text(id);
    const links = document.paragraphs.flatMap(({ content }) =>
      textLinks(content).map(({ link: to, start, end }) => ({
        id: to.kind === 'comment' ? to.id : undefined,
        words: markupText(content).slice(start, end),
      })),
    );
    remarks[title!] = document.comments.map(
      (each) => `${links.find((one) => one.id === each.id)?.words}: ${commentText(each)}`,
    );
  }
  return remarks;
}

/** Uncompiles, with the picked fixes, and saves. */
export async function taken(made: Made, ...fixes: string[]) {
  const read = await readUncompile(made.given);
  const found = await uncompileChanges(read, pickedFixes(new Set(fixes)));
  const applied = await applyUncompile(read, found);
  return { ...found, applied };
}

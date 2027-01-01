/** What an uncompile says of the lines that a person or an editor wrapped, and no tool of the compile. */
import type { NewFile } from '../compile/change-set.ts';
import { plainFile } from '../compile/plain-file.ts';
import { linesWrapped, wrapWords } from '../markdown/taken-wraps.ts';
import type { UncompileRead } from './read-uncompile.ts';
import { unlessToolFails } from './setting-choices.ts';

/** What the tools after Write make of some files, by their paths, or none where a tool fails. */
const byTools = (read: UncompileRead, files: ReadonlyMap<string, string>) =>
  unlessToolFails(read, async () => {
    const { given, models } = read;
    const order = given.order.again?.(models.asked) ?? given.order;
    const committed = await (order.committed ?? order.ordered)(models.lastRead, models.options);
    const written = [...files].map(([file, text]) => ({ file, text }));
    return (await order.whole!(committed, written))!.texts;
  });

/**
 * What to say of each file whose wrapped lines join, in the order of the compile, then the new files.
 * Where tools run after Write, a line that they wrap in the same text is not one of them.
 */
export async function wrappedLines(
  read: UncompileRead,
  newFiles: readonly NewFile[],
): Promise<string[]> {
  const { input, wraps, models } = read;
  const movedTo = new Map(input.moved.map(({ from, to }) => [from, to]));
  const named = [
    ...[...models.texts.keys()].map((was) => ({ was, file: movedTo.get(was) ?? was })),
    ...newFiles.map(({ file }) => ({ was: file, file })),
  ];
  const files = new Map<string, string>();
  const joined = new Set<string>();
  for (const { was, file } of named) {
    const text = await wraps.read(file);
    if (text !== undefined) {
      const { lines, text: without } = wraps.own(file, text);
      files.set(was, without);
      if (lines.length > 0) {
        joined.add(file);
      }
    }
  }
  const made = joined.size === 0 || models.whole === undefined ? files : await byTools(read, files);
  const found: string[] = [];
  for (const { was, file } of named.filter((each) => joined.has(each.file))) {
    const compiled = made?.get(was);
    const text = (await wraps.read(file))!;
    // With no answer of the tools, nothing shows who wrapped a line.
    if (compiled !== undefined && plainFile(compiled) !== plainFile(text)) {
      const lines = linesWrapped(wraps.own(file, text), wraps.own(file, compiled));
      found.push(...wrapWords(lines).map((each) => `${file}: ${each}`));
    }
  }
  return found;
}

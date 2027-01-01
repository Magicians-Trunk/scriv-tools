/** The layout that a design adds to a format. */
import type { LayoutDesign } from './format-design.ts';
import { separatorsOf } from './format-edit-separators.ts';
import { newLayoutFormatting } from './new-layout-formatting.ts';
import type { SectionLayoutModel } from './scrformat-layouts.ts';

/** The layout that a new one copies: the format's own, past each copy that the design makes too. */
function copiedLayout(
  held: readonly SectionLayoutModel[],
  layouts: readonly LayoutDesign[],
  { copyOf }: LayoutDesign,
): SectionLayoutModel | undefined {
  let id = copyOf;
  const passed = new Set<string>();
  while (id !== undefined && !passed.has(id)) {
    passed.add(id);
    const own = held.find((layout) => layout.id === id);
    if (own) {
      return own;
    }
    id = layouts.find((layout) => layout.id === id)?.copyOf;
  }
  return undefined;
}

/** A design's new layout, before the design sets it: a clone of the one that it copies, or a blank one. */
export function madeLayout(
  held: readonly SectionLayoutModel[],
  layouts: readonly LayoutDesign[],
  design: LayoutDesign,
): SectionLayoutModel {
  const copied = copiedLayout(held, layouts, design);
  if (copied) {
    return { ...structuredClone(copied), id: design.id };
  }
  // A new layout holds its separators, and ignores blank lines in a style, as each of Scrivener's
  // own does.
  return {
    name: design.name,
    id: design.id,
    include: {},
    formatting: newLayoutFormatting(),
    separators: separatorsOf(design),
    blankLineSeparator: { skipStyles: true, text: '' },
  };
}

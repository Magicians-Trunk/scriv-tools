/** The lines of a document's text that end the fence of the style that they are in. */
import { fenceEnd } from '../compile/code-fences.ts';
import type { FenceEnd, IncludedFences } from '../compile/code-fences.ts';
import { markupText } from '../rtf/markup.ts';
import type { DocumentText } from './document.ts';
import type { Line } from './document-text.ts';

/** The lines of a document that end the fence of their style early. */
export const fenceEndsIn = (
  lines: readonly Line[],
  document: DocumentText,
  included: IncludedFences,
): FenceEnd[] =>
  lines.flatMap(({ style, source }): FenceEnd[] => {
    if (style === undefined || source === undefined) {
      return [];
    }
    const fence = included.styles.get(style);
    if (fence === undefined) {
      return [];
    }
    const inner = fenceEnd(markupText(document.paragraphs[source]!.content), fence);
    return inner === undefined ? [] : [{ line: source + 1, inner, style }];
  });

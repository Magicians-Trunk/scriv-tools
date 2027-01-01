/**
 * Placeholders at Markdown's edge. Scrivener reads `<$n>` in a paragraph's words as a placeholder
 * the compile fills in, and `\<$n>`, one backslash before it, as words the compile prints without
 * the backslash. Markdown would read that backslash as its own escape and drop it, so here a
 * backslash before a placeholder's start is the text's own, read and written as it stands.
 */
import type { Parents, Text } from 'mdast';
import type { CompileContext, Extension, Token } from 'mdast-util-from-markdown';
import type { Info, State } from 'mdast-util-to-markdown';
import { startsPlaceholder } from '../compile/placeholder-syntax.ts';

const SLASH = '\\';

/**
 * Reads Markdown: an escaped `<` that starts a placeholder keeps its backslash, so `\<$n>` is
 * those characters, as Scrivener holds them.
 */
export function keptPlaceholderSlashes(markdown: string): Extension {
  let escape: Token;
  return {
    enter: {
      characterEscape(this: CompileContext, token: Token) {
        escape = token;
        this.config.enter.data!.call(this, token);
      },
    },
    exit: {
      characterEscapeValue(this: CompileContext, token: Token) {
        const kept = startsPlaceholder(markdown.slice(token.start.offset));
        this.config.exit.data!.call(this, kept ? escape : token);
      },
    },
  };
}

/** Where the text's own backslashes before a placeholder's start are. */
function slashesBeforePlaceholders(value: string): number[] {
  const at: number[] = [];
  for (let index = 0; index < value.length; index += 1) {
    if (value[index] === SLASH && startsPlaceholder(value.slice(index + 1))) {
      at.push(index);
    }
  }
  return at;
}

/**
 * Writes Markdown: text as Markdown writes it, but for a backslash before a placeholder's start,
 * which it writes as it stands, as the read keeps it.
 */
export function placeholderSafeText(
  node: Text,
  parent: Parents | undefined,
  state: State,
  info: Info,
): string {
  const siblings = parent!.children;
  const index = state.indexStack.at(-1)!;
  const slashes = slashesBeforePlaceholders(node.value);
  const parts = [-1, ...slashes].map((start, at) =>
    node.value.slice(start + 1, slashes[at] ?? node.value.length),
  );
  const last = parts.length - 1;
  return parts
    .map((part, at) =>
      state.safe(part, {
        ...info,
        before: at === 0 ? info.before : SLASH,
        after: at === last ? info.after : SLASH,
        ...(at === 0 ? { beforeNode: siblings[index - 1] } : {}),
        ...(at === last ? { afterNode: siblings[index + 1] } : {}),
      }),
    )
    .join(SLASH);
}

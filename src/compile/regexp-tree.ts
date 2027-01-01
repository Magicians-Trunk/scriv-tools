/** A JavaScript regular expression with the flag `v`, read into a tree of what can take a match time. */

/** A character, a set, an assertion or a reference to a group, which matches in one step. */
interface Atom {
  kind: 'atom';
  source: string;
  /** Whether it matches a place of the text and no character. */
  isAssertion: boolean;
  /** The number of the group whose text it matches again, for a reference. */
  refersTo?: number;
}

/** A part of a regular expression. */
export type RegExpNode =
  | Atom
  | { kind: 'group'; number: number; body: RegExpNode }
  | { kind: 'sequence'; parts: RegExpNode[] }
  | { kind: 'choice'; options: RegExpNode[] }
  | { kind: 'repeat'; body: RegExpNode; min: number; max: number; isLazy: boolean }
  | { kind: 'atomic'; body: RegExpNode }
  | { kind: 'look'; body: RegExpNode; isBehind: boolean; isNegative: boolean };

/** One token: an escape with its braces or digits, or a character. */
const TOKEN = /\\(?:[pPu]\{[^}]*\}|u[\dA-Fa-f]{4}|x[\dA-Fa-f]{2}|c[A-Za-z]|[1-9]\d*|[^])|[^]/uy;

/** The start of a group: a look, a group with no number, a named one, or a numbered one. */
const GROUP = /\((?:\?(?:(?<look><?[=!])|(?<bare>:)|<[^>]*>))?/uy;

/** What repeats the part before it. */
const REPEAT = /(?:(?<sign>[*+?])|\{(?<min>\d+)(?<comma>,(?<max>\d*))?\})(?<lazy>\?)?/uy;

/** A reference to a group, by its number. */
const REFERENCE = /^\\(?<to>[1-9]\d*)$/;

/** What matches a place of the text and no character. */
const ASSERTIONS: ReadonlySet<string> = new Set(['^', '$', '\\b', '\\B']);

/** The counts of the signs that repeat a part. */
const SIGNS: Readonly<Record<string, [min: number, max: number]>> = {
  '*': [0, Infinity],
  '+': [1, Infinity],
  '?': [0, 1],
};

/**
 * Whether the parts of a group are how the reader of ICU's patterns writes an atomic group,
 * `(?:(?=(X))\N)`, since JavaScript has none.
 */
function atomicBody(parts: readonly RegExpNode[]): RegExpNode | undefined {
  const [look, reference] = parts;
  return parts.length === 2 &&
    look?.kind === 'look' &&
    !look.isBehind &&
    !look.isNegative &&
    look.body.kind === 'group' &&
    reference?.kind === 'atom' &&
    reference.refersTo === look.body.number
    ? look.body
    : undefined;
}

/** A sequence of parts, or its one part. */
const sequenceOf = (parts: RegExpNode[]): RegExpNode =>
  parts.length === 1 ? parts[0]! : { kind: 'sequence', parts };

class TreeReader {
  private at = 0;
  /** How many numbered groups the reader is past the start of. */
  private groups = 0;

  private readonly source: string;

  constructor(source: string) {
    this.source = source;
  }

  /** Reads what the pattern has here, and goes past it. */
  private take(pattern: RegExp): RegExpExecArray | null {
    pattern.lastIndex = this.at;
    const found = pattern.exec(this.source);
    this.at = found ? pattern.lastIndex : this.at;
    return found;
  }

  /** Reads the choices up to the `)` that ends their group, or up to the end. */
  choices(): RegExpNode {
    const options: RegExpNode[] = [];
    do {
      options.push(this.sequence());
    } while (this.take(/\|/y));
    return options.length === 1 ? options[0]! : { kind: 'choice', options };
  }

  private sequence(): RegExpNode {
    const parts: RegExpNode[] = [];
    while (this.at < this.source.length && !'|)'.includes(this.source[this.at]!)) {
      parts.push(this.repeated(this.part()));
    }
    const body = atomicBody(parts);
    return body ? { kind: 'atomic', body } : sequenceOf(parts);
  }

  private repeated(body: RegExpNode): RegExpNode {
    const { sign, min, comma, max, lazy } = this.take(REPEAT)?.groups ?? {};
    if (sign === undefined && min === undefined) {
      return body;
    }
    const last = comma === undefined ? Number(min) : Number(max || Infinity);
    const [least, most] = sign === undefined ? [Number(min), last] : SIGNS[sign]!;
    return { kind: 'repeat', body, min: least, max: most, isLazy: lazy !== undefined };
  }

  private part(): RegExpNode {
    const group = this.take(GROUP);
    if (group) {
      const { look, bare } = group.groups!;
      const number = look === undefined && bare === undefined ? (this.groups += 1) : undefined;
      const body = this.choices();
      // The `)` that ends the group.
      this.at += 1;
      if (number !== undefined) {
        return { kind: 'group', number, body };
      }
      return look === undefined
        ? body
        : {
            kind: 'look',
            body,
            isBehind: look.startsWith('<'),
            isNegative: look.endsWith('!'),
          };
    }
    const start = this.at;
    this.takeCharacters();
    const source = this.source.slice(start, this.at);
    const to = REFERENCE.exec(source)?.groups!.to;
    return {
      kind: 'atom',
      source,
      isAssertion: ASSERTIONS.has(source),
      ...(to === undefined ? {} : { refersTo: Number(to) }),
    };
  }

  /** Goes past a character, an escape or a set, whose sets can hold others. */
  private takeCharacters(): void {
    let open = 0;
    do {
      const [token] = this.take(TOKEN)!;
      if (token === '[') {
        open += 1;
      } else if (token === ']') {
        open -= 1;
      }
    } while (open > 0);
  }
}

/** Reads the source of a regular expression, which JavaScript has taken already. */
export const regExpTree = (source: string): RegExpNode => new TreeReader(source).choices();

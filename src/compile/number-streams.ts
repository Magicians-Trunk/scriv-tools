/** The auto-numbering of a compile: its streams, the numbers of their keywords, and references to them. */
import { hasNumberWords, IN_WORDS, wordedNumber } from '../document/number-words.ts';
import { formatNumber } from '../document/numbering.ts';
import type { CompileInput } from '../project/model.ts';
import { unsupported } from './placeholder-value.ts';
import type { Value } from './placeholder-value.ts';
import type { CompileContext } from './compile-context.ts';
import type { LeftOut } from './left-out.ts';
import { spelled } from './placeholder-names.ts';

/** The placeholders of auto-numbering, by the form of their numbers. */
export const NUMBER_TYPES = new Set(['n', 'r', 'R', 'l', 'L', 'w', 'W', 't']);

/** What a reference to a stream writes before the first number of the stream. */
const BEFORE_ITS_STREAM = '?';

/** The numbers of a compile, which count on from one section to the next. */
export class NumberStreams {
  private readonly counters = new Map<string, number>();
  /** As `Found` has them, so far. */
  readonly keyed = new Map<string, number>();
  /** As `Found` has them, so far. */
  readonly streams = new Map<string, ReadonlyMap<string, number>>();
  private restartNext = false;
  private asked = false;
  private readonly input: Pick<CompileInput, 'language'>;
  private readonly compile: CompileContext | undefined;

  constructor(input: Pick<CompileInput, 'language'>, compile?: CompileContext) {
    this.input = input;
    this.compile = compile;
  }

  /** Whether a reference asked for a number that comes later in the compile. */
  get asksForFound(): boolean {
    return this.asked;
  }

  /** Starts the number that comes right after from 1. */
  restart(): void {
    this.restartNext = true;
  }

  /** Lets each stream go on, once text comes between a restart and the next number. */
  keepOn(): void {
    this.restartNext = false;
  }

  /** Keeps the numbers that a document ends with, the first time that its text ends. */
  endDocument(item: string): void {
    if (!this.streams.has(item)) {
      this.streams.set(item, new Map(this.counters));
    }
  }

  /**
   * Restarts a counter by its name: a plain one, or each named stream of the name. The hierarchical
   * numbers restart where they are made, before any text is evaluated.
   */
  reset(name: string): void {
    const plain = spelled(name);
    for (const stream of this.counters.keys()) {
      if (stream === plain || stream.endsWith(`:${name}`)) {
        this.counters.delete(stream);
      }
    }
  }

  /**
   * A reference to a number: the current one of a stream, the one that a keyword has, or the one that
   * a stream has at the end of the linked document. The last two can come later in the compile.
   */
  async reference(type: string, argument: string, linked: string | undefined): Promise<Value> {
    const [name = '', key] = argument.split(':');
    const stream = `${type}:${name}`;
    const written = `<$${type}#${argument}>`;
    if (key === undefined && linked === undefined) {
      const current = this.counters.get(stream);
      return current === undefined ? BEFORE_ITS_STREAM : await this.written(type, current);
    }
    const found = this.compile?.found;
    const number =
      key === undefined
        ? found?.streams.get(linked!)?.get(stream)
        : (this.keyed.get(`${stream}:${key}`) ?? found?.keyed.get(`${stream}:${key}`));
    if (number !== undefined) {
      return await this.written(type, number);
    }
    if (this.compile && !found) {
      this.asked = true;
      return '';
    }
    return key === undefined
      ? unsupported(
          `${written}, linked to a document that the stream has no number in`,
          `Put <$${stream}> in the linked document, or in one before it`,
          'placeholders-numbers/linked-number',
        )
      : unsupported(
          `${written}, whose keyword has no number`,
          `Put <$${stream}:${key}>, which gives the keyword its number, in the text`,
          'placeholders-numbers/number-reference',
        );
  }

  /**
   * The next number of an auto-numbering stream, or the one that its keyword has. `leftOut` takes what
   * the compile does not write as Scrivener does.
   */
  async next(
    type: string,
    separator: string | undefined,
    argument: string,
    leftOut: LeftOut,
  ): Promise<Value> {
    const [streamName = '', key] = argument.split(':');
    if (IN_WORDS.has(type) && !(await hasNumberWords(this.input.language))) {
      leftOut.add('placeholders-project/number-words-language');
    }
    const stream = type === 'sn' ? 'sn' : separator ? `${type}:${streamName}` : type;
    if (key !== undefined) {
      const keyName = `${stream}:${key}`;
      const known = this.keyed.get(keyName);
      if (known !== undefined) {
        return await this.written(type, known);
      }
      const next = this.increment(stream);
      this.keyed.set(keyName, next);
      return await this.written(type, next);
    }
    if (type === 'n' && !separator) {
      this.counters.delete('sn');
    }
    return await this.written(type, this.increment(stream));
  }

  /** A number in the form of its type, in the language of the compile where that is in words. */
  private async written(type: string, value: number): Promise<string> {
    return IN_WORDS.has(type)
      ? await wordedNumber(type, value, this.input.language)
      : formatNumber(type, value);
  }

  private increment(stream: string): number {
    const next = this.restartNext ? 1 : (this.counters.get(stream) ?? 0) + 1;
    this.restartNext = false;
    this.counters.set(stream, next);
    return next;
  }
}

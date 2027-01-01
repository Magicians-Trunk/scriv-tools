import { parsePlaceholders, placeholderText } from './placeholder-syntax.ts';
import type { FoundPlaceholder } from './placeholder-syntax.ts';
import type { Edit } from '../rtf/bound-edits.ts';
import type { IncludedText } from '../rtf/bound-marks.ts';
import { BoundText } from '../rtf/bound-text.ts';
import type { BinderItem } from '../binder/binder-item.ts';
import type { CompileInput } from '../project/model.ts';
import { dateLanguage } from './date-language.ts';
import { countPlaceholder, NO_COUNTS, roundedCount } from './counts.ts';
import type { CountPlaceholder } from './counts.ts';
import { leftAsWrittenSetting } from './documented-placeholders.ts';
import type { LeftOut } from './left-out.ts';
import { includeAt } from './included-texts.ts';
import { linkedItem } from './lost-links.ts';
import { IMAGE, imageFileAt, imageName, imagePlaceholder } from './placeholder-images.ts';
import type { MissingImage } from '../document/compiled-images.ts';
import { stopOn, unsupported } from './placeholder-value.ts';
import type { Value } from './placeholder-value.ts';
import { inCase } from './section-layout.ts';
import { compileValue, projectValue } from './project-placeholders.ts';
import type { ValueContext } from './project-placeholders.ts';
import {
  itemValue,
  LINK_ID,
  notImplemented,
  tellShared,
  WHOLE_COMPILE,
} from './item-placeholders.ts';
import { cased, RESET_PREFIX, spelled } from './placeholder-names.ts';
import { hyphenedNames, OTHER_NAMES, WRITES_NOTHING } from './page-placeholders.ts';
import { hasOwnLine } from './table-of-contents.ts';
import type { Pass } from './item-placeholders.ts';
import { NUMBER_TYPES, NumberStreams } from './number-streams.ts';
import type { CompileContext, ProjectNames } from './compile-context.ts';

/** The item's title, which layout text evaluates before the replacements, as its text does. */
const TITLE = 'title';

/** The table of contents, which the compile writes in its place once every heading is final. */
const CONTENTS = 'toc';

/** A document's text, or a file's. */
const INCLUDE = 'include';

/**
 * The placeholders Scrivener reads apart from the others: the link-target number, an included
 * document and the number that restarts on each page. A compile keeps the backslash before an escaped one, as Scrivener's
 * does, and leaves it out before the rest.
 */
export const KEEP_ESCAPE: ReadonlySet<string> = new Set([LINK_ID, INCLUDE, 'np']);

/** The placeholders that bring in what another item or file holds, whatever their own capitals. */
const BRINGS_IN = new Set([IMAGE, INCLUDE]);

/**
 * Text that the last pass evaluated, and each `<$…>` it leaves as written, as Scrivener does. One
 * that names an image which is not there is in `missingImages` instead.
 */
export interface Evaluated {
  text: BoundText;
  leftAsWritten: string[];
  /** Each image that an `<$img:…>` names and the compile did not find. */
  missingImages: MissingImage[];
}

/**
 * Evaluates placeholders across one compile. Auto-numbering counts on from one section to the
 * next, so one instance serves the whole compile. Each call must end before the next starts.
 */
export class Placeholders {
  /** The auto-numbering of the compile. */
  readonly numbers: NumberStreams;
  private missingImages: MissingImage[] = [];
  private asked = false;
  /** The value last found, before the case that the layout gives it. None for no value. */
  private uncased: string | undefined;
  /** Whether the placeholder last read stays as written, so that it is text as the text around it is. */
  private isLeft = false;
  readonly input: CompileInput;
  /** Takes each setting that the text in hand asks for and the compile goes on without. */
  private leftOut: LeftOut;
  private readonly names: ProjectNames;
  private readonly compile: CompileContext | undefined;

  /** Without a compile context, placeholders that need the whole compile stop. */
  constructor(input: CompileInput, names: ProjectNames, compile?: CompileContext) {
    this.input = input;
    this.leftOut = input.leftOut;
    this.names = names;
    this.compile = compile;
    this.numbers = new NumberStreams(input, compile);
  }

  /** Whether a count asked for the counts of the compile, so far unknown. */
  get asksForCounts(): boolean {
    return this.asked;
  }

  /**
   * Evaluates the placeholders that it can evaluate now, before the replacements. It leaves the
   * rest, and every escaped one, as they are for `evaluate`. Scrivener evaluates placeholders on
   * both sides of its replacements: a value takes the replacements, and so does a placeholder a
   * replacement writes.
   */
  async evaluateKnown(source: BoundText, item?: BinderItem): Promise<BoundText> {
    return source.edit(await this.edits(source, item, 'early'));
  }

  /**
   * Replaces every placeholder in `source`. One backslash before a placeholder leaves it as
   * written, without the backslash. Document variables need the item they describe. A
   * placeholder whose whole text is a document link's describes the linked item.
   */
  async evaluate(source: BoundText, item?: BinderItem): Promise<Evaluated> {
    const leftAsWritten: string[] = [];
    const edits = await this.edits(source, item, 'final', () => true, leftAsWritten);
    const text = source.edit(edits);
    // A document's text comes before its footnotes, whose numbers go on from the last document.
    if (item) {
      this.numbers.endDocument(item.id);
    }
    // An earlier pass can include a document too, so what it found stays until this one tells of it.
    const { missingImages } = this;
    this.missingImages = [];
    return { text, leftAsWritten, missingImages };
  }

  /**
   * Evaluates the placeholders from `start` on as the second pass would. It leaves escaped ones,
   * and custom fields it does not find, for that pass. Scrivener does this to a document's last
   * paragraph after each replacement that changes the document's text, so a placeholder a
   * replacement writes there takes the replacements after it.
   */
  async evaluateFrom(source: BoundText, start: number, item?: BinderItem): Promise<BoundText> {
    const chosen = (piece: FoundPlaceholder) => piece.start >= start && piece.slashes !== 1;
    return source.edit(await this.edits(source, item, 'between', chosen));
  }

  /** The edits that fill in the placeholders, one after another, since each can count on. */
  private async edits(
    bound: BoundText,
    item: BinderItem | undefined,
    pass: Pass,
    chosen: (piece: FoundPlaceholder) => boolean = () => true,
    leftAsWritten: string[] = [],
  ): Promise<Edit[]> {
    const edits: Edit[] = [];
    // Where the piece in hand starts, when it is plain text.
    let textStart = 0;
    this.leftOut = this.input.leftOut.in(item?.id);
    for (const piece of parsePlaceholders(bound.text)) {
      if (piece.kind === 'text') {
        this.numbers.keepOn();
      }
      if (piece.kind === 'text' && pass === 'final') {
        for (const { name, written, edit } of hyphenedNames(piece.text, textStart)) {
          leftAsWritten.push(written);
          this.leaveAsWritten(name);
          edits.push(...edit);
        }
      }
      if (piece.kind === 'text') {
        continue;
      }
      textStart = piece.end;
      if (!chosen(piece)) {
        continue;
      }
      // The table of contents waits for the last pass, then for every heading to be final.
      if (spelled(piece.name) === CONTENTS && piece.slashes === 0) {
        const { start, end } = piece;
        const { generate } = this.input.settings.contents;
        const isPlace = hasOwnLine(bound.text, start, end);
        if (pass === 'final' && (isPlace || !generate)) {
          edits.push({ start, end, text: '', ...(generate && { contents: true }) });
        } else if (pass === 'final') {
          leftAsWritten.push(placeholderText(piece));
        }
        continue;
      }
      this.uncased = undefined;
      this.isLeft = false;
      const value = await this.resolve(piece, bound, pass, leftAsWritten, item);
      if (value !== undefined) {
        const { text, marks } = typeof value === 'string' ? BoundText.of(value) : value;
        const { uncased = text } = this;
        const range = { start: piece.start - piece.slashes, end: piece.end };
        edits.push({
          ...range,
          text,
          uncased,
          marks,
          ...(this.isLeft ? { staysTyped: true } : {}),
        });
      }
    }
    this.numbers.keepOn();
    return edits;
  }

  /** Warns of a placeholder that the compile leaves as written, where Scrivener writes a value. */
  private leaveAsWritten(name: string): void {
    const setting = leftAsWrittenSetting(name);
    if (setting !== undefined) {
      this.leftOut.add(setting);
    }
  }

  /**
   * A placeholder's text in the compile, or nothing when it waits for the second pass. The last
   * pass adds to `leftAsWritten` each placeholder it leaves as written, or to the missing images
   * the image that one names.
   */
  private async resolve(
    piece: FoundPlaceholder,
    bound: BoundText,
    pass: Pass,
    leftAsWritten: string[],
    item?: BinderItem,
  ): Promise<string | BoundText | undefined> {
    const early = pass === 'early';
    const name = spelled(piece.name);
    // Layout and metadata text, but for its <$title>, and a placeholder a link covers only part of,
    // wait for the replacements.
    const deferred = bound.isDeferred(piece.start, piece.end) && name !== TITLE;
    const waits = deferred || bound.isPartlyBound(piece.start, piece.end);
    if (early && waits) {
      return undefined;
    }
    const written = placeholderText(piece, { slashes: false });
    if (piece.slashes === 1) {
      this.isLeft = true;
      const kept = KEEP_ESCAPE.has(name) ? placeholderText(piece) : written;
      return early ? undefined : kept;
    }
    const linked = bound.itemAt(piece.start, piece.end);
    const include = linked === undefined ? includeAt(bound, piece.start, piece.end) : undefined;
    const describes = linked ?? include?.item;
    const described =
      describes === undefined ? item : linkedItem(this.input.index, describes, written);
    const parts: (string | undefined)[] = [];
    for (const part of piece.argument) {
      const value =
        part.kind === 'text'
          ? part.text
          : await this.resolve(part, bound, pass, leftAsWritten, described);
      parts.push(value instanceof BoundText ? value.text : value);
    }
    if (parts.includes(undefined)) {
      return undefined;
    }
    const argument = parts.join('');
    this.uncased = undefined;
    this.isLeft = false;
    const refers = piece.separator === '#' && NUMBER_TYPES.has(name);
    tellShared(this.compile, name, written);
    const given = refers
      ? await this.numbers.reference(name, argument, linked)
      : name === INCLUDE
        ? undefined
        : await this.value(name, piece.separator, argument, pass, described, include);
    const value = BRINGS_IN.has(name) ? given : cased(piece.name, given);
    // A value in a title's prefix or suffix takes the case the layout gives it.
    if (typeof value === 'string') {
      const slashes = '\\'.repeat(piece.slashes);
      this.uncased = slashes + value;
      return slashes + inCase(value, bound.lettersAt(piece.start, piece.end));
    }
    if (value instanceof BoundText) {
      return value;
    }
    // What the first pass cannot evaluate, it leaves for the last.
    if (early) {
      return undefined;
    }
    if (value !== undefined) {
      throw stopOn(value);
    }
    this.isLeft = true;
    const whole = OTHER_NAMES.get(name) ?? placeholderText(piece, { argument });
    if (pass === 'final') {
      const image = name === IMAGE ? imageName(argument) : '';
      if (image === '') {
        leftAsWritten.push(whole);
        this.leaveAsWritten(name);
      } else {
        const file = imageFileAt(this.input, image);
        this.missingImages.push({
          path: image,
          ...(file === undefined ? {} : { file }),
          ...(include === undefined ? {} : { included: include.item }),
        });
      }
    }
    return whole;
  }

  private async value(
    name: string,
    separator: string | undefined,
    argument: string,
    pass: Pass,
    item?: BinderItem,
    include?: IncludedText,
  ): Promise<Value> {
    if (name === 'rst') {
      this.numbers.restart();
      return '';
    }
    if (WRITES_NOTHING.has(name)) {
      return '';
    }
    // Scrivener includes images after the replacements, which may change or remove the placeholder.
    if (name === IMAGE) {
      return pass === 'final' ? await imagePlaceholder(this.input, argument, item) : undefined;
    }
    if (name.startsWith(RESET_PREFIX)) {
      this.numbers.reset(name.slice(RESET_PREFIX.length));
      return '';
    }
    if (NUMBER_TYPES.has(name) || name === 'sn') {
      return await this.numbers.next(name, separator, argument, this.leftOut);
    }
    const ofProject = await projectValue(name, this.names, this.context());
    if (ofProject !== undefined) {
      return ofProject;
    }
    const count = countPlaceholder(name);
    if (count) {
      return this.count(name, count);
    }
    const today = compileValue(name, argument, this.context());
    if (today !== undefined) {
      return today;
    }
    if (item) {
      return await itemValue(this.input, this.compile, name, argument, pass, item, include);
    }
    return notImplemented(name);
  }

  /** What the values of the project and of the compile read. */
  private context(): ValueContext {
    return { input: this.input, compile: this.compile };
  }

  /**
   * A count of the words or characters. An evaluation that does not know it yet leaves the placeholder
   * as written, since Scrivener 3.5.2 counts it so. The next one writes the count. A format with no
   * Statistics settings counts nothing, as Scrivener 3.5.2 compiled the outstanding sample.
   */
  private count(name: string, count: CountPlaceholder): Value {
    const language = dateLanguage(this.input);
    if (!this.input.format.statistics) {
      return roundedCount(NO_COUNTS, count, language);
    }
    if (!this.compile) {
      return unsupported(`<$${name}> outside a whole compile`, WHOLE_COMPILE);
    }
    const counts = this.compile.counts ?? this.compile.found?.counts;
    if (counts === undefined) {
      this.asked = true;
      return `<$${name}>`;
    }
    if (this.compile.found?.counts?.settled[count.counts] === false) {
      this.leftOut.add('placeholders-project/count-unsettled', `the placeholder <$${name}>`);
    }
    return roundedCount(counts, count, language);
  }
}

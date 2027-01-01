/**
 * The settings and placeholders that a compile goes on without, as it meets them, and the one warning
 * that it gives for each. The register says what the compile does in the place of each one.
 */
import type { PartLeftOut } from './format-left-out.ts';
import { listed } from './listed.ts';
import { leftOutState, settingOf } from './register/register.ts';
import type { LeftOutId } from './register/left-out-id.ts';
import type { StyledLook } from '../markdown/look-styles.ts';
import type { CompileWarning } from './compile-contents.ts';

/** One place where a compile left a setting out. */
interface LeftOutPlace {
  /** The binder ID of the item that it is in, if any. */
  item: string | undefined;
  /** What holds it besides an item, such as `the style "Code"`. */
  holder: string | undefined;
  /** The included document that holds it, by binder ID, whose title the warning gives as the holder. */
  include?: string;
}

/** What an include names: a document of the project by its binder ID, or a file as written. */
export type IncludeSource =
  | {
      /** The binder ID of the document. */
      item: string;
    }
  | {
      /** The path of the file, as the placeholder has it. */
      file: string;
    };

/** A setting that the compile left out. */
interface LeftOutSetting {
  /** Each place, by its item and holder. */
  places: Map<string, LeftOutPlace>;
}

/** Which text of an item a document is. */
export interface LookedDocument {
  /** The document's binder ID, where another document includes it. */
  included: string | undefined;
  /** The field that it is, where it is not an item's text. */
  field: 'notes' | undefined;
}

/** A look of a document's text that the compile leaves out, as it writes no marks for it. */
export interface UnwrittenLook {
  /** The look that the compile writes no marks for. */
  look: StyledLook;
  /** The binder ID of the document that holds the text. */
  document: string;
  /** The field of the document that holds the text, where it is not the document's text. */
  field: 'notes' | undefined;
  /** The style that some of the text can take for the look, if it can take one. */
  style?: string;
  /** Whether some of the text could take a style that stands for bold with italics. */
  isOfBoth: boolean;
}

/** Text in a look, in an item that compiles, which can include the document that holds the text. */
interface LookPlace extends UnwrittenLook {
  item: string;
}

/** A look that the compile leaves out of a document, and whether its text can take the look's style. */
export type LostLook = Pick<UnwrittenLook, 'look' | 'style' | 'isOfBoth'>;

/** Finds the looks that the compile leaves out of a document. */
type LooksOf = () => LookPlace[];

/** One look of one document, from each place that the compile left it out. */
function joinedLook(places: readonly LookPlace[]): UnwrittenLook {
  const { look, document, field } = places[0]!;
  const style = places.find((place) => place.style !== undefined)?.style;
  const isOfBoth = places.some((place) => place.isOfBoth);
  return { look, document, field, ...(style === undefined ? {} : { style }), isOfBoth };
}

/** What one compile left out, which each part of it adds to. */
interface HeldLeftOut {
  /** Each setting, with its places. */
  found: Map<LeftOutId, LeftOutSetting>;
  /** What finds the looks of each document. */
  looks: LooksOf[];
  /** The items whose lines of hyphens make a heading. */
  hyphens: Set<string>;
}

/** Text struck through, where the compile converts rich text. */
const STRUCK = 'text-to-markdown/strikethrough' satisfies LeftOutId;

/** How many holders or items a warning names, before it counts the rest. */
const NAMED = 3;

/** An include, by the title or the path that it names, as a warning gives it. */
const includeOf = (name: string): string => `the include of "${name}"`;

/** The settings that one compile left out, each with the places where the compile met it. */
export class LeftOut {
  /** What it holds, which each one made by `in` shares. */
  private found = new Map<LeftOutId, LeftOutSetting>();
  /** What finds the looks of text that the compile leaves out, which each one made by `in` shares. */
  private looks: LooksOf[] = [];
  /** The items whose lines of hyphens make a heading, which each one made by `in` shares. */
  private hyphens = new Set<string>();
  /** The binder ID of the item that it adds each setting to. */
  private item: string | undefined;
  /** What holds each setting that it adds with no holder of its own. */
  private holder: string | undefined;

  /** One that holds these settings and looks, and adds each one to `item`. */
  private static of({ found, looks, hyphens }: HeldLeftOut, item: string | undefined): LeftOut {
    const made = new LeftOut();
    made.found = found;
    made.looks = looks;
    made.hyphens = hyphens;
    made.item = item;
    return made;
  }

  /**
   * The same settings, where each one added is in an item.
   *
   * @param item - The item's binder ID, or nothing for no item.
   */
  in(item: string | undefined): LeftOut {
    return LeftOut.of(this.held(), item);
  }

  /**
   * The same settings, where each one added is in a part of the format, and in no item.
   *
   * @param holder - The part, such as `the prefix of the section layout "Text"`.
   */
  within(holder: string): LeftOut {
    const made = LeftOut.of(this.held(), undefined);
    made.holder = holder;
    return made;
  }

  /** A copy, whose changes leave this one as it is. */
  copy(): LeftOut {
    const copied = [...this.found].map(([id, { places }]): [LeftOutId, LeftOutSetting] => [
      id,
      { places: new Map(places) },
    ]);
    return LeftOut.of(
      { found: new Map(copied), looks: [...this.looks], hyphens: new Set(this.hyphens) },
      this.item,
    );
  }

  /**
   * Adds a setting that the compile goes on without.
   *
   * @param setting - The setting.
   * @param holder - What holds it besides the item, such as `the style "Code"`.
   */
  add(setting: LeftOutId, holder = this.holder): void {
    this.put(setting, { item: this.item, holder });
  }

  /**
   * Adds a setting that the compile goes on without in what an include brings in.
   *
   * @param setting - The setting.
   * @param source - What the include names.
   */
  addInclude(setting: LeftOutId, source: IncludeSource): void {
    if ('file' in source) {
      this.add(setting, includeOf(source.file));
      return;
    }
    this.put(setting, { item: this.item, holder: undefined, include: source.item });
  }

  /**
   * Adds the looks of the item's text, or of a document that it includes, that the compile leaves out.
   * Only text in an item has looks to add. Only a warning needs them, and the search for them reads
   * the text as Markdown, so it runs once a compile asks for its warnings. An uncompile compiles the
   * project again for each change, and asks for none.
   *
   * @param lost - Finds the looks.
   * @param place - The included document, or the field, that holds the text.
   */
  addLooks(lost: () => LostLook[], { included, field }: LookedDocument): void {
    const item = this.item!;
    this.looks.push(() =>
      lost().map((look) => ({ ...look, document: included ?? item, field, item })),
    );
  }

  /** Adds the item, where a line of hyphens makes a heading of the text above it. */
  addHyphenHeading(): void {
    this.hyphens.add(this.item!);
  }

  /** The items in the output with such a line, given those outside the compile group. */
  hyphenHeadings(outside: ReadonlySet<string>): string[] {
    return [...this.hyphens].filter((item) => !outside.has(item));
  }

  /**
   * Each look that the compile left out of each document, once.
   *
   * @param outside - The items outside the compile group, which the output does not hold.
   */
  unwrittenLooks(outside: ReadonlySet<string>): UnwrittenLook[] {
    const kept = this.looks.flatMap((find) => find()).filter(({ item }) => !outside.has(item));
    const byLook = Map.groupBy(kept, ({ document, field = '', look }) =>
      [document, field, look].join('\u0000'),
    );
    return [...byLook.values()].map(joinedLook);
  }

  /** What it holds, for one made from it. */
  private held(): HeldLeftOut {
    return { found: this.found, looks: this.looks, hyphens: this.hyphens };
  }

  /** Keeps a place of a setting, once. */
  private put(setting: LeftOutId, place: LeftOutPlace): void {
    const { item = '', holder = '', include = '' } = place;
    const held = this.found.get(setting) ?? { places: new Map() };
    held.places.set([item, holder, include].join('\u0000'), place);
    this.found.set(setting, held);
  }

  /**
   * Adds what a part of the format sets that the compile goes on without.
   *
   * @param parts - What the part sets.
   * @param holder - The part, such as `the style "Code"`.
   * @param converting - Whether the compile converts rich text to MultiMarkdown.
   */
  addParts(parts: readonly PartLeftOut[], holder: string, converting: boolean): void {
    for (const { setting, converting: only, part } of parts) {
      if (converting || !only) {
        this.add(setting, part === undefined ? holder : `${part} of ${holder}`);
      }
    }
  }

  /** The places of each setting. Struck text has a group for each item, whose look it is. */
  private groups(outside: ReadonlySet<string>): [LeftOutId, LeftOutPlace[]][] {
    return [...this.found].flatMap(([id, { places }]) => {
      const kept = [...places.values()].filter(({ item }) => !(item && outside.has(item)));
      const groups = Map.groupBy(kept, ({ item }) => (id === STRUCK ? item : undefined));
      return [...groups.values()].map((group): [LeftOutId, LeftOutPlace[]] => [id, group]);
    });
  }

  /**
   * One warning for each setting, in the order that the compile met them, and for struck text, one
   * for each item.
   *
   * @param outside - The items outside the compile group, whose settings the output does not need.
   * @param titleOf - The title of an item, as a warning names it.
   * @returns The warnings.
   * @throws Error When the read of a document for its title fails, which names its file.
   */
  async warnings(
    outside: ReadonlySet<string>,
    titleOf: (item: string) => Promise<string>,
  ): Promise<CompileWarning[]> {
    const warnings: CompileWarning[] = [];
    for (const [id, kept] of this.groups(outside)) {
      const items = [...new Set(kept.flatMap(({ item }) => item ?? []))];
      const holders = new Set<string>();
      for (const { holder, include } of kept) {
        const named = include === undefined ? holder : includeOf(await titleOf(include));
        if (named !== undefined) {
          holders.add(named);
        }
      }
      const titles: string[] = [];
      for (const item of items.slice(0, NAMED)) {
        titles.push(`"${await titleOf(item)}"`);
      }
      const { name, pane } = settingOf(id);
      const { leaves } = leftOutState(id);
      const where = [listed([...holders], NAMED), listed(titles, NAMED, items.length)].filter(
        Boolean,
      );
      const found = where.length > 0 ? ` It is in ${where.join(', in ')}.` : '';
      warnings.push({
        message: `“${name}” (${pane}): ${leaves}${found}`,
        ...(items[0] === undefined ? {} : { item: items[0] }),
        setting: { id, name, pane },
      });
    }
    return warnings;
  }
}

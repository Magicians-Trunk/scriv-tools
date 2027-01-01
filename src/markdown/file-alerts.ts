/**
 * The alerts of files that come in with no classification, and the pieces of their lists that a project
 * can't hold, which come in the same way. The Markdown of an alert does not say how
 * a project holds it, since a compile format can have a style that writes its first line, such as
 * Note. So the compile format is read for an alert alone, as a classification reads it for each block.
 */
import type { FormatRequest } from '../compile/format-request.ts';
import type { FoundFormat } from '../compile/compile-format.ts';
import { readModel } from '../project/model.ts';
import type { ScrivenerModel } from '../project/model.ts';
import type { BlockPlace } from '../compile/compiled-changes.ts';
import type { RootContent } from 'mdast';
import type { ClassifiedConstruct, ConstructStyle } from './classify-constructs.ts';
import type { Project } from '../project/project.ts';
import { blocksByNode } from './classified-blocks.ts';
import { classifyFile, folderReading } from './classify-folder.ts';
import type { FolderReading } from './classify-folder.ts';
import { fileTree } from './file-tree.ts';
import { frontMatter } from './front-matter.ts';
import { isPlaced } from './placed-blocks.ts';
import { notesIn } from './notes-in.ts';
import { isLongQuote } from './markdown-tree.ts';
import type { TextBlock } from './markdown-tree.ts';
import { heldPlace, startsInside } from './split-lists.ts';
import { isAlert } from './meaning-kept.ts';
import { rawLinesIn } from './raw-lines.ts';
import { rawWith } from './raw-with.ts';
import {
  formatForRawStyle,
  needsRawStyle,
  rawStyleFor,
  TWO_LINES,
  withRawStyle,
} from './raw-style.ts';
import type { AddedRawStyle } from './raw-style.ts';
import type { StyleRoles } from './style-mapping.ts';
import { spanOf } from './typed-places.ts';

/** The alerts of one file. */
export interface FileAlerts {
  /** The blocks of each alert, and of each block that is raw with one, by where it starts in the file. */
  blocks: ReadonlyMap<number, TextBlock[]>;
  /** Why an alert, or another block of its file, can't come in. */
  problems: string[];
}

/** A raw markup style that an alert needs, and the format that it goes in. */
interface NeededStyle {
  added: AddedRawStyle;
  format: FoundFormat;
}

/** What the constructs of a file's alerts are read from. */
interface AlertPlaces {
  nodes: readonly RootContent[];
  /** Where the Markdown of the nodes starts in the file. */
  from: number;
  /** The constructs of the whole file, by its classification. */
  constructs: readonly ClassifiedConstruct[];
  /** The format's raw markup style, where it holds lines side by side. */
  rawStyle: string | undefined;
}

/**
 * Whether a block comes in by the compile format: an alert, or a piece of a list that a project can't
 * hold and that is raw markup then, as a quote of more than one paragraph in an item is.
 */
const isByFormat = (node: RootContent, body: string): boolean =>
  isAlert(node, body) ||
  (heldPlace(node) !== undefined && (isLongQuote(node) || startsInside(node)));

/** Where a node stands in the file. */
const placeIn = (node: RootContent, from: number): BlockPlace => ({
  start: from + spanOf(node).start,
  end: from + spanOf(node).end,
});

/**
 * The constructs of some alerts, and of the blocks that come in as raw markup with them, by the block.
 * The compile writes no quote mark on an empty line inside a style, so an alert with such a line is
 * raw markup, as it stands.
 */
function alertConstructs(
  alerts: readonly RootContent[],
  { nodes, from, constructs, rawStyle }: AlertPlaces,
): Map<RootContent, ClassifiedConstruct[]> {
  const style: ConstructStyle = { by: 'raw', ...(rawStyle && { style: rawStyle }) };
  const asRaw = (node: RootContent) => [{ kind: node.type, place: placeIn(node, from), style }];
  const own = new Map(
    alerts.map((node): [RootContent, ClassifiedConstruct[]] => {
      const { start, end } = placeIn(node, from);
      const held = constructs.filter(({ place }) => start <= place.start && place.end <= end);
      return [node, isLongQuote(node) || startsInside(node) ? asRaw(node) : held];
    }),
  );
  const notes = notesIn([...nodes]);
  const raw = alerts.filter(
    (node) => own.get(node)![0]!.style.by === 'raw' || !isPlaced(node, notes),
  );
  const isRaw = rawWith(nodes, raw);
  return new Map(
    nodes.flatMap((node): [RootContent, ClassifiedConstruct[]][] => {
      if (isRaw.has(node) && !raw.some((each) => each === node)) {
        return [[node, asRaw(node)]];
      }
      const held = own.get(node);
      return held === undefined ? [] : [[node, held]];
    }),
  );
}

/** Reads the alerts of the files of one intake, by the compile format of the project. */
export class AlertReader {
  readonly #project: Project;
  readonly #roles: StyleRoles;
  readonly #asked: FormatRequest | undefined;
  #reading: Promise<{ model: ScrivenerModel; reading: FolderReading }> | undefined;
  #needed: NeededStyle | undefined;
  #rawStyle: string | undefined;

  /**
   * @param project - The project that the files come in to.
   * @param roles - The style that each kind of Markdown means in the project.
   * @param asked - The compile format that writes the files. By default, the one last used.
   */
  constructor(project: Project, roles: StyleRoles, asked: FormatRequest | undefined) {
    this.#project = project;
    this.#roles = roles;
    this.#asked = asked;
  }

  /** The style that the alerts with no style of their own come in, where a file has such an alert. */
  get rawStyle(): string | undefined {
    return this.#rawStyle;
  }

  /** The raw markup style to add to the compile format, where an alert needs one that it lacks. */
  get needed(): NeededStyle | undefined {
    return this.#needed;
  }

  /** The alerts of a file, by its path from the folder and its text. */
  async alertsOf(file: string, text: string): Promise<FileAlerts> {
    const from = frontMatter(text).end;
    const body = text.slice(from);
    const { children } = fileTree(file, body);
    const alerts = children.filter((node) => isByFormat(node, body));
    if (alerts.length === 0) {
      return { blocks: new Map(), problems: [] };
    }
    this.#reading ??= this.#read();
    const { model, reading } = await this.#reading;
    const { rawStyle, writing } = reading;
    const whole = classifyFile(reading, file, text, { notesAnywhere: true, asOneItem: true });
    // A style with space around its paragraphs holds no lines side by side.
    const holding =
      rawStyle !== undefined && rawLinesIn(TWO_LINES, rawStyle, writing) ? rawStyle : undefined;
    const held = alertConstructs(alerts, {
      nodes: children,
      from,
      constructs: whole.constructs,
      rawStyle: holding,
    });
    const constructs = [...held.values()].flat();
    const isLacking = needsRawStyle(
      { ...whole, frontMatter: undefined, constructs },
      rawStyle,
      writing,
    );
    if (isLacking && this.#needed === undefined) {
      const format = await formatForRawStyle(model, rawStyle);
      if (typeof format === 'string') {
        return { blocks: new Map(), problems: [`${file}: ${format}`] };
      }
      this.#needed = { added: rawStyleFor(model), format };
    }
    const added = isLacking ? this.#needed?.added.style : undefined;
    const alone = { ...whole, constructs };
    const [read] = added === undefined ? [alone] : withRawStyle({ files: [alone] }, added).files;
    const { nodes, blocks, raw, problems } = blocksByNode(
      text,
      read!,
      { start: from, end: text.length },
      writing,
    );
    const starts = new Set([...held.keys()].map((node) => placeIn(node, from).start));
    const found = nodes.flatMap((node, at) => {
      const start = from + spanOf(node).start;
      return starts.has(start) ? [{ start, blocks: blocks[at]!, isRaw: raw[at]! }] : [];
    });
    if (found.some(({ isRaw }) => isRaw)) {
      this.#rawStyle = added ?? rawStyle;
    }
    return {
      blocks: new Map(found.map((each) => [each.start, each.blocks])),
      problems: problems.map((problem) => `${file}: ${problem}`),
    };
  }

  /** The compile format of the project, and what a classification reads of it. */
  async #read() {
    const model = await readModel(this.#project, this.#asked);
    const { reading } = await folderReading(model, this.#roles);
    return { model, reading };
  }
}

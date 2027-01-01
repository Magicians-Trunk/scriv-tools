/** The looks of a paragraph's output, whose marks go around the whole of their text with the code in it. */
import type { OutputNode } from '../compile/output.ts';
import { looksOfStyle } from '../markdown/look-styles.ts';
import { isDrawn } from '../rtf/rich-text.ts';
import { lookMarker } from './direct-look.ts';
import type { RunNode } from './paragraph-frames.ts';
import { CONVERTED } from './paragraph-shapers.ts';
import { openedRun } from './paragraph-styles.ts';
import type { NamedStyle, OpenStyles, StyleEnvironment } from './paragraph-styles.ts';
import type { ResolvedNode } from './resolve-markup.ts';
import { addStruck } from './typed-output.ts';
import { wholeLooks } from './whole-looks.ts';
import type { Looks } from './whole-looks.ts';

/** The looks of one paragraph, noted as its build goes. Nothing where the marks close before code. */
export class ParagraphLooks {
  private readonly environment: StyleEnvironment;
  /** The looks of the runs that write marks, and of the text with looks of its own. */
  private readonly looks = new Map<OutputNode, Looks>();

  constructor(environment: StyleEnvironment) {
    this.environment = environment;
  }

  /** Notes the looks that the style of a run writes the marks of. */
  noteRun(run: RunNode, style: string): void {
    const looks = looksOfStyle(style, this.environment.aroundCode?.styles ?? {});
    if (looks) {
      this.looks.set(run, new Set(looks));
    }
  }

  /** Adds a node by `add`, between the ends of struck-through text where it is struck through. */
  visit(node: ResolvedNode, children: OutputNode[], open: OpenStyles, add: () => void): void {
    const before = children.length;
    addStruck(children, node, add);
    this.note(node, children.slice(before), open);
  }

  /** Notes the looks of a text's own formatting, which no open style gives it, and of the marks around it. */
  private note(node: ResolvedNode, added: readonly OutputNode[], open: OpenStyles): void {
    const { aroundCode } = this.environment;
    if (!aroundCode || node.kind !== 'text' || !node.own) {
      return;
    }
    const given = [open.paragraph, open.character].map((each) => aroundCode.lookOf(each?.name));
    const { bold, italic, strike } = node.own;
    const own: Looks = new Set([
      ...(bold && !given.some((look) => look.bold) ? (['bold'] as const) : []),
      ...(italic && !given.some((look) => look.italic) ? (['italic'] as const) : []),
      ...(isDrawn(strike) && !given.some((look) => isDrawn(look.strike))
        ? (['strike'] as const)
        : []),
    ]);
    for (const output of added) {
      this.looks.set(output, own);
    }
  }

  /** Puts the marks of each look around the whole of its text, in output of a paragraph in a style. */
  join(nodes: OutputNode[], lineStyle: NamedStyle | undefined): void {
    if (this.environment.aroundCode) {
      const runOf = (looks: Looks) => this.markedRun(looks, lineStyle);
      nodes.splice(0, nodes.length, ...wholeLooks(nodes, { looks: this.looks, runOf }));
    }
  }

  /** An empty run that writes the marks of some looks, or none where nothing writes them. */
  private markedRun(looks: Looks, lineStyle: NamedStyle | undefined): RunNode | undefined {
    const [bold, italic] = [looks.has('bold'), looks.has('italic')];
    const { richText, aroundCode, styleOf, keepsShapers } = this.environment;
    if (richText) {
      const marker = lookMarker({ bold, italic });
      return {
        kind: 'run',
        open: marker,
        close: marker,
        children: [],
        ...(keepsShapers ? { shapers: CONVERTED } : {}),
      };
    }
    const { styles } = aroundCode!;
    const name = bold && italic ? styles.boldItalic : styles[[...looks][0]!];
    return name === undefined
      ? undefined
      : openedRun(styleOf(name, 'character'), lineStyle, this.environment);
  }
}

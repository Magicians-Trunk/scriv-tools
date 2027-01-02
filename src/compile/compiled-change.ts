/** What a change to a compiled file is: where it stands, and the part of the project that it belongs to. */
import type { BlockPart } from './compiled-parts.ts';
import type { ChangeStands } from './list-stands.ts';

/** Where a block is in a text, by character offset. */
export interface BlockPlace {
  /** Where it starts. */
  start: number;
  /** Just past where it ends. */
  end: number;
}

/** The part of the project that a change to the compiled text belongs to. */
export type CompiledPart =
  | {
      /** An item's title, which its layout wrote in its heading. */
      kind: 'title';
      /** The item's binder ID. */
      item: string;
      /**
       * Whether the title comes back as it is. A layout that writes the title in capitals, or in
       * small letters, keeps none of its own letters' case, so the title comes back only in part.
       */
      exact: boolean;
    }
  | {
      /** An item's own text, or its synopsis or notes, which its layout wrote. */
      kind: 'text' | 'synopsis' | 'notes';
      /** The item's binder ID. */
      item: string;
    }
  | {
      /** A footnote of an item's text, whose definition the compile writes after everything else. */
      kind: 'footnote';
      /** The binder ID of the item whose text holds the footnote. */
      item: string;
      /** The footnote's marker in the compiled text, such as `[^cf1]`. */
      marker: string;
    }
  | {
      /** A row of the project's metadata, on the Metadata tab of the compile panel. */
      kind: 'metadata';
      /** The row's place in the metadata, from 0. A line that came goes beside it. */
      row: number;
      /** The key that the line starts with, as the file holds it, or as the compile wrote it. */
      key: string;
    }
  | {
      /**
       * Text that no item's title, text, footnotes, synopsis or notes gives, and no row of the
       * project's metadata: the layout's own text before and after the title and the section, the
       * heading's hashes, the subtitles, and the text that the format writes.
       */
      kind: 'layout';
      /** The binder ID of the item whose section holds the text, when one does. */
      item?: string;
      /** The text is a subtitle that the format writes above a part of the section. */
      subtitle?: true;
      /**
       * What gives the text, where no layout does: a separator, the Document suffix, or the
       * format's part of the metadata block. `footnote`: a footnote of text that is no item's own,
       * such as another document's that the item includes. `after-footnotes`: text that came after
       * a footnote's definition, where the compile writes none. `before-sections`: text that came
       * above the first section. `metadata-lost`: the metadata block, which the file no longer
       * holds in a form that can be told. `metadata-moved`: the metadata block, which the file holds
       * below its sections. `metadata-gap`: the empty line below the metadata block.
       */
      from?:
        | 'separator'
        | 'document-suffix'
        | 'metadata'
        | 'metadata-lost'
        | 'metadata-moved'
        | 'metadata-gap'
        | 'footnote'
        | 'after-footnotes'
        | 'before-sections';
    };

/** A block of the compiled text that changed, went or came, and what it belongs to. */
export interface CompiledChange {
  /** What the change belongs to. */
  part: CompiledPart;
  /** Where the block was in the compiled text. None for a block that came. */
  was?: BlockPlace;
  /** Where the block is in the changed Markdown. None for a block that went. */
  now?: BlockPlace;
  /**
   * Where a block that came goes in the compiled text: just past the block before it, else where
   * the block after it starts, else at the end. None for a block that was there.
   */
  at?: number;
  /**
   * Set on the changes of the headings whose pairing can't be told, as more than one pairing
   * compiles to the same text: a heading whose title more than one heading that came holds, as its
   * title reads at their places; a heading that came that holds the titles of more than one; a
   * heading that went that more than one heading that came could be, renamed; and a heading that
   * stays where a heading with its title went beside it. It is set too on the changes after each
   * of those headings, up to the next heading or the end of the text of the item it is in, since
   * which item that text is can't be told either.
   */
  unsure?: true;
  /** How the block stands in a list, where a list holds it. */
  stands?: ChangeStands;
  /**
   * The text of the block now, for a list and what one holds, with the marks and the columns that the
   * compile writes. None where the file has the same.
   */
  own?: string;
}

/** A change to a block after the metadata block. */
export type BlockChange = CompiledChange & { part: BlockPart };

/** The item whose title, text, footnote, synopsis or notes a part is, if it is an item's. */
export const ownerOf = (part: CompiledPart): string | undefined =>
  part.kind === 'layout' || part.kind === 'metadata' ? undefined : part.item;

/** Whether a change belongs to an item's title, text, footnotes, synopsis or notes. */
export const ofItem = ({ part }: CompiledChange, id: string) => ownerOf(part) === id;

/** The reasons why a change to a compiled file cannot map back to the project, each with what it names. */
import type { BlockPlace } from './compiled-changes.ts';
import type { NoWayBack, ReplacementList } from '../steps/runs-back.ts';
import type { DocumentPlace } from './new-documents.ts';
import type { LayoutLoss } from './lossy-layout.ts';
import type { SectionFix, TakenBy } from './section-fixes.ts';
import type { OpenText } from '../markdown/style-fits.ts';
import type { UnsureLink } from './page-links.ts';

/** Why a change to a compiled file cannot map back to the project. */
export type NoMapBack =
  | NoWayBack
  | LayoutLoss
  | {
      /**
       * `title-gone`: the heading that held an item's title went. `not-in-project`: the project no
       * longer holds the item. `compiles-otherwise`: the item, with the change brought back,
       * compiles to other text than the file holds, so a step does not run back on it. The steps
       * that cannot run back follow this reason, when there are any.
       */
      reason: 'title-gone' | 'not-in-project' | 'compiles-otherwise';
    }
  | {
      /**
       * The change changes the words of a table cell of more than one paragraph. The compile
       * writes a cell's paragraphs on one line, joined by spaces, so where each starts can't be
       * told.
       */
      reason: 'joined-cell';
    }
  | {
      /**
       * The change touches the words that a placeholder prints, so the placeholder can't stay, and
       * its words would take its place.
       */
      reason: 'placeholder-words';
    }
  | {
      /**
       * A paragraph moved between two items, or into a new document, and the change at its other
       * place can't map back. On its own, this one would lose the paragraph, or hold it twice.
       */
      reason: 'paragraph-half';
    }
  | {
      /**
       * Words of the change may have moved to or from another place, whose change can't map back.
       * On its own, this one would lose the words, or hold them twice.
       */
      reason: 'words-half';
    }
  | {
      /**
       * With the change, the item would hold words that the file has in another item's lines, or would
       * not hold all of the words that the file has in its own.
       */
      reason: 'words-astray';
      /** Those words. */
      words: string[];
    }
  | {
      /**
       * A paragraph that went from one place and one that came at another share most of their
       * words, or a word that stands nowhere else. So they may be one that moved, and the change at
       * the other place can't map back.
       */
      reason: 'maybe-moved';
      /** The words of the paragraph that went. */
      was: string;
      /** The words of the paragraph that came. */
      now: string;
    }
  | {
      /**
       * The words of a comment are not where they were, and no place is sure to be theirs. The compile
       * writes no trace of the comment, so the files do not show where it goes.
       */
      reason: 'comment-places';
      /** The whole text of the comment. */
      comment: string;
      /** The words that it is on. */
      words: string;
      /** Whether it is a linked footnote. */
      isFootnote: boolean;
    }
  | {
      /**
       * The change changes words that a tool wrote after Write, so the file does not show which
       * words are the tool's.
       */
      reason: 'tool-words';
      /** The words as the tool wrote them. */
      tool: string;
      /** The words as the file has them now. */
      now: string;
      /** The full path of the script in Write's place, which may be the tool, if there is one. */
      script?: string;
    }
  | {
      /**
       * The change may be the other half of a move whose first half changes words that a tool wrote,
       * or it is in one block with such words.
       */
      reason: 'tool-words-half';
    }
  | {
      /** The item's text cannot take the change, as `item import` cannot. */
      reason: 'refused';
      /** Why, in words. */
      why: string;
    }
  | {
      /**
       * A new heading compiles as a new document only with these items moved in the binder, to be
       * the new document's subdocuments. The move is the fix to offer.
       */
      reason: 'binder-move';
      /** The binder IDs of the items to move, in their order. */
      items: string[];
    }
  | {
      /**
       * A new heading compiles the same as a new document at each of these places: a layout with a
       * fixed Number of hashes writes one depth at every level, and a compile of a collection takes
       * its items at one level. One place is the fix to choose, or a Number of hashes that follows
       * the level.
       */
      reason: 'several-places';
      /** The places where a new document compiles the same as the heading, each one a fix. */
      places: DocumentPlace[];
      /** The names of the layouts that write the heading at the places, each once. */
      layouts: string[];
    }
  | ({
      /**
       * Several styles fit the text, and compile it alike, with no paragraph in one of them that
       * the text edits or replaces. No style wins. One style is the fix to choose.
       */
      reason: 'several-styles';
    } & OpenText)
  | {
      /** A link of a new file has a title, which no link of a project holds. */
      reason: 'link-title';
      /** The words of the link. */
      text: string;
      /** The title. */
      title: string;
    }
  | ({
      /**
       * The item of a link can't be told, for its `cause`. One item is the fix to choose, or the
       * link as written.
       */
      reason: 'unsure-link';
    } & UnsureLink)
  | {
      /**
       * A replacement row finds words of the change, and writes others in their place, so no text
       * of the project compiles to them.
       */
      reason: 'row-finds';
      /** The list that the row is in. */
      list: ReplacementList;
      /** The row's place in the list, from 0. */
      row: number;
    }
  | {
      /**
       * `separator`: the text goes between two sections, from the format's Separators pane or the
       * layout's own separators. `document-suffix`: it ends the file, from the format's Document
       * suffix.
       */
      reason: 'separator' | 'document-suffix';
    }
  | {
      /**
       * `footnote-gone`: the definition of a footnote went, and its marker stays in the text.
       * `footnote-elsewhere`: the footnote is in no one paragraph of an item's own text. It has more
       * than one paragraph, or it is in another document that the item includes, in the item's
       * notes, or in another footnote.
       * `after-footnotes`: the text came after the footnotes, which the compile writes last.
       * `footnote-in-words`: the footnote came in a title or a synopsis, which hold words alone.
       * `footnote-in-front`: the change adds a footnote's marker to front matter, which holds none.
       * `footnote-half`: the footnote moved between two items, and the change to the other one
       * can't map back. On its own, this one would lose the footnote, or hold it twice.
       */
      reason:
        | 'footnote-gone'
        | 'footnote-elsewhere'
        | 'after-footnotes'
        | 'footnote-in-words'
        | 'footnote-in-front'
        | 'footnote-half';
    }
  | {
      /**
       * `metadata-line`: a line of the metadata block has no key, such as `Title:`, so it makes no
       * row. `metadata-lines`: a value has more lines than one, such as a list, which no row holds.
       * `metadata-otherwise`: the compile writes the block another way with the change in its rows.
       * `metadata-lost`: the file holds no metadata block that can be told, so what became of its
       * rows can't be told. `metadata-moved`: the block stands below sections, where the compile
       * writes none. `metadata-gap`: the empty line below the block went. `before-sections`: the text
       * stands above the first section, so it is no item's.
       */
      reason:
        | 'metadata-line'
        | 'metadata-lines'
        | 'metadata-otherwise'
        | 'metadata-lost'
        | 'metadata-moved'
        | 'metadata-gap'
        | 'before-sections';
    }
  | {
      /**
       * A placeholder in the row's value wrote the text. A change of the value and a change of
       * what the placeholder reads, such as the project's title, both compile to the file.
       */
      reason: 'metadata-placeholder';
      /** The row's key. */
      key: string;
      /** The row's value, with its placeholders. */
      value: string;
    }
  | {
      /** The compile's contents filter leaves out a new document for this heading. */
      reason: 'filtered-out';
    }
  | {
      /**
       * More than one heading that came holds an item's title between its layout's prefix and
       * suffix, and each pairing of the item's heading with one of them compiles to the same text,
       * so which one the item's heading became can't be told.
       */
      reason: 'several-headings';
    }
  | {
      /**
       * The whole compiled text of this item, title and text, went from the file, or the change
       * is one the compile writes without it, such as a later section's number. Each fix that
       * compiles to the file is offered, and which one the change is can't be told, so the person
       * picks one. With no fix, neither compiles to the file.
       */
      reason: 'section-gone';
      /** The binder ID of the item. */
      item: string;
      /** The fixes that compile to the file. */
      fixes: SectionFix[];
      /**
       * The places that took text of the items, and go into the project. Until the person picks a
       * fix, the project holds that text twice. None where no place did.
       */
      takenBy?: TakenBy[];
    }
  | {
      /**
       * An item's heading changed in place and its text changed too, so the change renames the
       * item or replaces it, and which can't be told. The fixes are the change set's tie at `tie`:
       * the item renamed with the new text, or the item moved to the Trash and a new document in
       * its place. None where the text cannot map back, so that neither fix can be offered.
       */
      reason: 'renamed-or-new';
      /** The place of the fixes in the change set's `ties`. */
      tie?: number;
    }
  | {
      /**
       * The new documents compile as the file holds them, but they write a block of the file, such
       * as a table of contents, that a group of new documents that can't map back writes too. The
       * block takes them both, so neither maps back.
       */
      reason: 'shared-block';
      /** Where the block is in the compile at the last commit, where it was there. */
      was?: BlockPlace;
      /** Where the block goes in the compile at the last commit, where it was not there. */
      at?: number;
      /** The binder ID of the item that the refused group's new documents follow. */
      refused: string;
    }
  | {
      /**
       * More than one new document writes the change, such as a table of contents or a later
       * section's number, and no one of them alone does, so which one makes it can't be told.
       */
      reason: 'several-documents';
    }
  | {
      /**
       * The words that went stand side by side in more than one item, or words came right below one
       * item where another went, so which item the change is of can't be told.
       */
      reason: 'several-items';
      /** The binder IDs of the items. */
      items: string[];
    }
  | {
      /**
       * A line that the format writes around an item went, and the words stand in its place. So they can be
       * that line with other words, or text of the item. Or the words repeat such a line, so they can be a
       * new section.
       */
      reason: 'maybe-layout';
      /** The lines that the format writes. */
      was: string[];
      /** The lines that the file has in their place. */
      now: string[];
      /** The text of the items beside it that went from there, and that the project keeps. */
      kept: string[];
      /** Whether the file has a line of the format at another place. */
      isMoved: boolean;
      /** Whether the file has a line of the format once more than the format writes it. */
      isMore: boolean;
    }
  | {
      /**
       * `output-moved`: the one file of a compile to one file moved, which is a change to the
       * compile's output path. `output-gone`: that file went. `file-gone`: a file of a compile to
       * many files went where a new file in the output folder may be it, and the two did not pair.
       */
      reason: 'output-moved' | 'output-gone' | 'file-gone';
    }
  | {
      /**
       * An item's TargetFile names a folder, whose file takes the item's title, so a moved file
       * whose new name the title does not give cannot be its TargetFile.
       */
      reason: 'folder-target';
      /** The item's TargetFile, the folder. */
      value: string;
    }
  | {
      /**
       * The format writes the text, a subtitle above a part of a section, such as `**Synopsis**`,
       * with its setting Insert subtitles between text elements on. It is the same for every item.
       */
      reason: 'subtitles';
    };

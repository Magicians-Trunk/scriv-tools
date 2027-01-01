/** The edits that turn one version of a project into another, as data. */
import type { BinderItem } from '../binder/binder-item.ts';
import type { PROJECT_SETTINGS } from '../compare/project-compare.ts';
import type { FoundFormat } from '../compile/compile-format.ts';
import type { CompileXml } from '../compile/compile-xml.ts';
import type { DocumentPart } from '../document/document.ts';
import type { ProjectStyle } from '../project/project-styles.ts';
import type { Scrivx } from '../project/scrivx.ts';
import type { DocumentEdit } from './editable.ts';

/** The settings of the `.scrivx` file that are not its binder. */
export type ProjectSettings = Pick<Scrivx, (typeof PROJECT_SETTINGS)[number]>;

/** A change to a project. */
export type ProjectEdit =
  /** Adds an item to the binder. */
  | {
      /** Always `add-item`. */
      kind: 'add-item';
      /** The new item. */
      item: BinderItem;
      /** The binder ID of the item it goes under. None for the top of the binder. */
      parent: string | undefined;
      /** Its place among the items there, from 0. */
      index: number;
    }
  /** Moves an item, and what is under it, to another place in the binder. */
  | {
      /** Always `move-item`. */
      kind: 'move-item';
      /** The binder ID of the item. */
      item: string;
      /** The binder ID of the item it goes under. None for the top of the binder. */
      parent: string | undefined;
      /** Its place among the items there, from 0. */
      index: number;
    }
  /** Takes an item, and what is under it, out of the binder. */
  | {
      /** Always `remove-item`. */
      kind: 'remove-item';
      /** The binder ID of the item. */
      item: string;
    }
  /** An item's own fields that changed. What is under it stays, and so does every other field. */
  | {
      /** Always `set-item`. */
      kind: 'set-item';
      /** The item with its fields as they are to be. Its ID says which item it is. */
      item: BinderItem;
      /** The item as it was before the change, which says which of its fields it changes. */
      was: BinderItem;
    }
  /** Edits to one of an item's documents. */
  | {
      /** Always `document`. */
      kind: 'document';
      /** The binder ID of the item. */
      item: string;
      /** Which of its documents: its text, or its notes. */
      part: DocumentPart;
      /** The edits, which all name the document as it was. */
      edits: DocumentEdit[];
    }
  /** Sets an item's synopsis. */
  | {
      /** Always `synopsis`. */
      kind: 'synopsis';
      /** The binder ID of the item. */
      item: string;
      /** The synopsis. */
      text: string;
    }
  /**
   * Sets those of the `.scrivx` file's settings that are not its binder and changed. A collection
   * changes on its own, and the others stay.
   */
  | {
      /** Always `settings`. */
      kind: 'settings';
      /** The settings that changed, as they are to be. One gone is there as `undefined`. */
      settings: Partial<ProjectSettings>;
      /** Those settings as they were before the change. */
      was: Partial<ProjectSettings>;
    }
  /** Sets the project's styles. */
  | {
      /** Always `styles`. */
      kind: 'styles';
      /** All of the project's styles, as they are to be. */
      styles: ProjectStyle[];
    }
  /** Sets the project's compile settings. */
  | {
      /** Always `compile`. */
      kind: 'compile';
      /** The compile settings as they are to be. */
      settings: CompileXml;
    }
  /** Adds a compile format, or changes the one with its name. */
  | {
      /** Always `format`. */
      kind: 'format';
      /** The format as it is to be. */
      format: FoundFormat;
    }
  /** Removes a compile format. */
  | {
      /** Always `remove-format`. */
      kind: 'remove-format';
      /** The format to remove. */
      format: FoundFormat;
    };

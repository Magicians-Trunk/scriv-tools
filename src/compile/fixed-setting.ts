/** What a fix of one setting changes, by the kind of setting. */
import type { ReplacementList } from '../steps/runs-back.ts';
import type { CompileChoicesChange } from './compile-choices.ts';
import type { FormatDesign, LayoutDesign } from './format-design.ts';
import type { Replacement } from './replacements.ts';
import type { HeldTextPlace } from './setting-texts.ts';

/** A change of one setting to one known value. */
export type FixedSetting =
  | {
      /** Compile choices of the project, such as an option of the Options tab. */
      of: 'choices';
      /** The choices that change, with their new values. */
      change: CompileChoicesChange;
    }
  | {
      /** Settings of the compile format as a whole. */
      of: 'format';
      /** The settings that change, with their new values. */
      change: Partial<FormatDesign>;
    }
  | {
      /** Settings of one section layout of the format. */
      of: 'layout';
      /** The name of the layout. */
      name: string;
      /** The settings that change, with their new values. */
      change: Partial<LayoutDesign>;
    }
  | {
      /** Delete text of this style, which turns off for one style of the format. */
      of: 'style';
      /** The name of the style. */
      name: string;
    }
  | {
      /** One row of a list of replacements. */
      of: 'row';
      /** Which list holds the row. */
      list: ReplacementList;
      /** The row as it is before the change, which finds it in the list. */
      row: Replacement;
      /** The settings of the row that change, with their new values. */
      change: Partial<Replacement>;
    }
  | {
      /** A text that the format or the project's metadata holds, and the compile writes. */
      of: 'text';
      /** Which setting holds the text. */
      at: HeldTextPlace;
      /** The text that the setting holds before the change. */
      was: string;
      /** The text that it takes, as the compiled file has it. */
      now: string;
    }
  | {
      /** The TargetFile of a file's items, which says where they compile to. */
      of: 'target-file';
      /** The binder IDs of the items. */
      items: string[];
      /** The path that the TargetFile takes. */
      value: string;
    };

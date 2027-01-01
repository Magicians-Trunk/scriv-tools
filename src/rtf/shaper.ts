/** What shaped a part of the compiled text: its settings, and what holds them. */
import type { SettingId } from '../compile/register/setting-id.ts';
import type { Range } from './bound-marks.ts';

/** Settings that shaped a part of the compiled text, and what holds them. */
export interface Shaper {
  /** The settings, by their IDs in the register. None for a style that writes nothing of its own. */
  settings: readonly SettingId[];
  /** The style of the format that holds them, by its name. */
  style?: string;
  /** The section layout that holds them, by its ID. */
  layout?: string;
  /** The section type that holds them, by its ID. */
  sectionType?: string;
  /** The row of the project's or the format's replacements that holds them, from 0. */
  row?: number;
}

/** A range that settings shaped, which only a compile with `keepsShapers` marks. */
export interface Shaped extends Range {
  /** Always `shaped`. */
  kind: 'shaped';
  /** The settings that shaped it. */
  by: Shaper;
  /** The settings hold the whole range together, and wrote none of the empty lines in it. */
  isAround?: true;
}

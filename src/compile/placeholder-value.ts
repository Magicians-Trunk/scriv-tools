import { UnsupportedError } from '../project/unsupported.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import type { SettingId } from './register/setting-id.ts';
import { settingStop } from './register/setting-stop.ts';

/** A placeholder the compile cannot evaluate: the first pass leaves it, and the last stops on it. */
export interface Unsupported {
  unsupported: string;
  /** The change that gets past the stop, or `NO_WAY_PAST`. */
  correction: string;
  /** The setting of the register that the compile stops on, when it is one. */
  setting?: SettingId;
}

/**
 * A placeholder's value, with the marks of an image or of the text that it brings in. Nothing when it
 * has none, and it stays as written or waits.
 */
export type Value = string | BoundText | undefined | Unsupported;

/**
 * The value of a placeholder that the compile stops on.
 *
 * @param feature - What the stop names.
 * @param correction - The change that gets past the stop, or `NO_WAY_PAST`.
 * @param setting - The setting of the register that the compile stops on, when it is one.
 * @returns The value.
 */
export const unsupported = (
  feature: string,
  correction: string,
  setting?: SettingId,
): Unsupported => ({ unsupported: feature, correction, ...(setting ? { setting } : {}) });

/**
 * The stop on a placeholder that the compile does not fill, which names its setting where it has
 * one.
 *
 * @param value - The placeholder's value.
 * @returns The stop, to throw.
 */
export const stopOn = ({
  unsupported: feature,
  correction,
  setting,
}: Unsupported): UnsupportedError =>
  setting ? settingStop(setting, feature, correction) : new UnsupportedError(feature, correction);

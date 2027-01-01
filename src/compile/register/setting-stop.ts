/** A stop on a setting of the register, which names the setting and its pane before what it stops on. */
import { UnsupportedError } from '../../project/unsupported.ts';
import { settingOf } from './register.ts';
import type { SettingId } from './setting-id.ts';

/**
 * The name and pane of a setting, as a stop or a warning gives them, such as `“Use small caps”
 * (Section Layouts)`.
 *
 * @param id - The setting.
 * @returns Its name in quotation marks, then its pane in brackets.
 */
export function settingLabel(id: SettingId): string {
  const { name, pane } = settingOf(id);
  return `“${name}” (${pane})`;
}

/**
 * A stop on a setting of the register.
 *
 * @param id - The setting that the compile stops on.
 * @param feature - What it stops on, where the setting is.
 * @param correction - The change that gets past the stop, or `NO_WAY_PAST`.
 * @returns The stop, to throw.
 */
export const settingStop = (id: SettingId, feature: string, correction: string): UnsupportedError =>
  new UnsupportedError(`${settingLabel(id)}: ${feature}`, correction);

/**
 * A stop that a part of the compile threw, which knows no setting, as a stop on a setting of the
 * register. Any other error stays as it is.
 *
 * @param id - The setting that the compile stops on.
 * @param error - What the part threw.
 * @returns What to throw in its place.
 */
export const stopOnSetting = (id: SettingId, error: unknown): unknown =>
  error instanceof UnsupportedError ? settingStop(id, error.feature, error.correction) : error;

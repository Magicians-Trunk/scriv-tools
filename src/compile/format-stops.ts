/**
 * A format's settings that the library does not do. Two stop the compile at once: Convert to plain
 * text set to anything but Paragraph spacing, and Add indent per outline level. The compile skips the
 * third, post-processing, and warns that it does. A person can turn each one
 * off, and it keeps its value, as Scrivener keeps a setting's values while its box is unticked.
 */
import { settingLabel } from './register/setting-stop.ts';
import { leftOutState, settingOf } from './register/register.ts';
import type { LeftOutId } from './register/left-out-id.ts';
import type { SettingId } from './register/setting-id.ts';
import type { CompileWarning } from './compile-contents.ts';
import { PARAGRAPH_SPACING } from './scrformat-parts.ts';
import type { Scrformat } from './scrformat.ts';

/** A setting of a format that stops the compile. */
export type CompileStop = 'plainTextConversion' | 'outlineIndent';

/** A setting of a format that the library does not do, which a person can turn off. */
export type SettingToTurnOff = CompileStop | 'postProcessing';

/**
 * The settings of a format that stop the compile, in the order the compile meets them.
 *
 * @param model - The format, as its file reads.
 * @returns Each setting that is on, and stops the compile.
 */
export function compileStops(model: Scrformat): CompileStop[] {
  const { transformations } = model;
  const conversion = transformations?.plainTextConversion;
  const stops: CompileStop[] = [];
  if (conversion?.state === 'On' && conversion.conversion !== PARAGRAPH_SPACING) {
    stops.push('plainTextConversion');
  }
  if (transformations?.outlineIndent?.state === 'On') {
    stops.push('outlineIndent');
  }
  return stops;
}

/**
 * Whether the format runs a script or a tool after the compile, which the compile skips.
 *
 * @param model - The format, as its file reads.
 * @returns Whether its Post-process on command-line is on.
 */
export const skipsPostProcessing = (model: Scrformat): boolean =>
  model.postProcessing?.enabled === true;

/**
 * The warning that the compile goes on without a setting of a format, in the words of the setting's
 * register entry.
 *
 * @param id - The setting.
 * @param format - The format's name.
 * @returns The warning, with its setting.
 */
export function settingSkipped(id: LeftOutId, format: string): CompileWarning {
  const { name, pane } = settingOf(id);
  return {
    message: `“${name}” (${pane}): ${leftOutState(id).leaves} It is in the compile format "${format}".`,
    setting: { id, name, pane },
  };
}

/**
 * The register's entry of each kind of Convert to plain text that stops the compile. Scrivener's
 * Plain Screenplay format holds `Script+Margin`, and Scrivener's program names `Script` beside it.
 */
const CONVERSIONS: Readonly<Partial<Record<string, SettingId>>> = {
  'Spacing+Indents': 'transformations/spacing-and-indents',
  All: 'transformations/all-whitespace',
  Script: 'transformations/all-whitespace',
  'All+Margin': 'transformations/all-whitespace-margin',
  'Script+Margin': 'transformations/all-whitespace-margin',
};

/**
 * What the compile says it cannot do, for a setting that stops it: the setting's name and pane, then
 * the setting as the file holds it. A conversion that no entry of the register names has no name.
 */
export function compileStopFeature(model: Scrformat, stop: CompileStop): string {
  if (stop === 'outlineIndent') {
    return `${settingLabel('transformations/outline-indent')}: transformation OutlineIndent`;
  }
  const { conversion } = model.transformations!.plainTextConversion!;
  const setting = CONVERSIONS[conversion];
  const feature = `transformation PlainTextConversion ${conversion}`;
  return setting === undefined ? feature : `${settingLabel(setting)}: ${feature}`;
}

/** The change that gets past a setting that stops the compile, in Scrivener's format designer. */
export function compileStopCorrection(stop: CompileStop): string {
  if (stop === 'outlineIndent') {
    return "Turn off Add indent per outline level in the format's Transformations pane";
  }
  return 'Set Convert to plain text to paragraph spacing with `scriv-tools format set --paragraph-spacing yes`';
}

/**
 * Whether a setting that the library does not do is on in a format.
 *
 * @param model - The format, as its file reads.
 * @param setting - The setting.
 */
export const isOn = (model: Scrformat, setting: SettingToTurnOff): boolean =>
  setting === 'postProcessing' ? skipsPostProcessing(model) : compileStops(model).includes(setting);

/**
 * Turns off a setting that the library does not do, and keeps its value.
 *
 * @param model - The format, as its file reads, changed in place.
 * @param setting - The setting to turn off, which is on.
 */
export function turnOff(model: Scrformat, setting: SettingToTurnOff): void {
  if (setting === 'postProcessing') {
    model.postProcessing!.enabled = false;
  } else {
    model.transformations![setting]!.state = 'Off';
  }
}

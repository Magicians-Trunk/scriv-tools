/** The settings that shape the parts of a section's title line. */
import type { CompileFormat } from './compile-format.ts';
import { PART_STYLE_SETTINGS } from './layout-styles.ts';
import type { SectionLayout } from './section-layout.ts';
import type { SettingId } from './register/setting-id.ts';
import { styleNamed } from './style-named.ts';
import { characterShapers } from '../document/paragraph-styles.ts';
import type { HeadingPart } from '../rtf/bound-marks.ts';
import type { Shaper } from '../rtf/shaper.ts';

/** The part of a layout that each part of a title line is. */
const LAYOUT_PARTS = { prefix: 'titlePrefix', title: 'title', suffix: 'titleSuffix' } as const;

/** The settings of a layout that a part of its title line comes from, but for its styles. */
function partSettings({ titles }: SectionLayout, part: HeadingPart['part']): SettingId[] {
  if (part === 'title') {
    return [
      'section-layouts/title',
      ...(titles.titleCase === 'Normal' ? [] : ['section-layouts/title-case' as const]),
      ...(titles.runIn ? ['section-layouts/run-in-head' as const] : []),
    ];
  }
  if (part === 'prefix') {
    return [
      'section-layouts/title-prefix',
      ...(titles.prefixCase === 'Normal' ? [] : ['section-layouts/title-prefix-case' as const]),
      ...(titles.prefixInsideHashes ? ['section-layouts/prefix-inside-hashes' as const] : []),
    ];
  }
  return [
    'section-layouts/title-suffix',
    ...(titles.suffixCase === 'Normal' ? [] : ['section-layouts/title-suffix-case' as const]),
    ...(titles.suffixInsideHashes ? ['section-layouts/suffix-inside-hashes' as const] : []),
  ];
}

/** The settings of a paragraph style that a title line takes: what it writes at the line's ends. */
function lineStyleShaper(name: string, { styles }: CompileFormat): Shaper {
  const { prefix = '', suffix = '' } = styles.get(name) ?? {};
  return {
    style: name,
    settings: [
      ...(prefix === '' ? [] : ['styles/paragraph-style-prefix' as const]),
      ...(suffix === '' ? [] : ['styles/paragraph-style-suffix' as const]),
    ],
  };
}

/**
 * The settings that shape a part of a section's title line: those of the layout, and those of the
 * styles that the layout puts the part in.
 *
 * @param layout - The section's layout.
 * @param part - The part of the title line.
 * @param format - The format, which holds the styles.
 */
export function titleShapers(
  layout: SectionLayout,
  part: HeadingPart['part'],
  format: CompileFormat,
): Shaper[] {
  const { id } = layout;
  const held = LAYOUT_PARTS[part];
  const settings = partSettings(layout, part);
  const { paragraph, character } = layout.styles[held] ?? {};
  if (paragraph === undefined && character === undefined) {
    return [{ layout: id, settings }];
  }
  const style = styleNamed(format, character, 'character');
  return [
    { layout: id, settings: [...settings, PART_STYLE_SETTINGS[held]] },
    ...(paragraph === undefined ? [] : [lineStyleShaper(paragraph, format)]),
    ...(character === undefined || !style
      ? []
      : characterShapers({ name: character, style }, format)),
  ];
}

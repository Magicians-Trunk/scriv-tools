/** The code spans that a compile writes as text with its backticks, and not by the style for code. */
import type { AsTyped } from '../markdown/typed-text.ts';
import type { ScrivenerModel } from '../project/model.ts';
import type { StylesBack } from './styles-back.ts';

/** Which code spans a compile writes as text with its backticks, if any. */
export function codeAsTextOf(
  model: ScrivenerModel,
  asTyped: AsTyped,
): Pick<StylesBack, 'codeAsText'> {
  if (hasParagraphCode(model)) {
    return { codeAsText: 'all' };
  }
  return asTyped === false ? {} : { codeAsText: 'unwritten' };
}

/** Whether the style for code spans is one that only paragraphs take, in the format or the project. */
function hasParagraphCode({ format, project }: ScrivenerModel): boolean {
  const { codeSpanStyle: name = '', styles } = format;
  const held = project.styles.find((style) => style.name === name);
  return styles.get(name)?.paragraphOnly === true || held?.type === 'Para';
}

/** Superscript and subscript: what makes text one, and a format with it changed. */
import type { CharacterFormat } from './rich-text.ts';

/** Text above the line, or below it. */
export type RaisedText = 'super' | 'sub';

/** Whether text is raised or lowered: a superscript or subscript, or a baseline of its own. */
export function raisedOf({ script, baseline = 0 }: CharacterFormat): RaisedText | undefined {
  if (script === 'super' || baseline > 0) {
    return 'super';
  }
  return script === 'sub' || baseline < 0 ? 'sub' : undefined;
}

/** A format with its text raised, lowered or neither. */
export function withScript(
  { script: _script, baseline: _baseline, ...rest }: CharacterFormat,
  script: RaisedText | 'none',
): CharacterFormat {
  return script === 'none' ? rest : { ...rest, script };
}

/** A compile to many files with each placeholder as the project has it, and not its value. */
import { preparedOf } from './compile-evaluate.ts';
import { filesCompile } from './compile-files.ts';
import { runSteps } from './compile-steps.ts';
import type { RepeatedCompile } from './compile-context.ts';
import type { PreparedCompile } from './compile.ts';
import type { ScrivenerModel } from '../project/model.ts';

/** A compile evaluated with no placeholder filled in: the text steps that fill them in do not run. */
async function preparedAsWritten(
  model: ScrivenerModel,
  options?: RepeatedCompile,
): Promise<PreparedCompile> {
  const { state } = (await runSteps(model, options)).at(-1)!;
  const textSteps = state.textSteps.filter(
    (step) => step !== 'placeholders' && step !== 'late-placeholders',
  );
  return await preparedOf({ ...state, textSteps });
}

/**
 * The text of each file of a compile to many files, by its path, with each placeholder as the
 * project has it, and not its value.
 */
export async function filesAsWritten(
  model: ScrivenerModel,
  field: string,
): Promise<Map<string, string>> {
  const { named, write } = await filesCompile(model, field, {}, preparedAsWritten);
  return new Map(named.map(([name, sections]) => [name, write(name, sections).text]));
}

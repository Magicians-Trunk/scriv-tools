import { describe, expect, it } from 'vite-plus/test';
import { ITEMS } from '../../test/compile-project.ts';
import { fixtureProject } from '../../test/fixture.ts';
import { STEP_TYPES } from '../steps/step-types.ts';
import { STEP_OUTPUT_VERSION, stepOutput, stepOutputJsonSchema } from '../steps/step-output.ts';
import { readModel } from '../project/model.ts';
import { runSteps } from './compile-steps.ts';
import {
  readScriptOutput,
  STEP_STATE_VERSION,
  stateDocument,
  stateOf,
  stepJsonSchemas,
  StepScriptOutputError,
} from './step-state.ts';
import type { CompileStateDocument } from './step-state.ts';

/** A state with every value set, as a script could print it. */
const STATE: CompileStateDocument = {
  read: true,
  contents: true,
  sectionTypes: true,
  branchedLayouts: ['Heading'],
  givenLayouts: ['Heading'],
  styles: true,
  textOptions: false,
  textSteps: ['placeholders', 'punctuation'],
  metadata: false,
  footnotes: true,
  options: {
    author: 'Ada',
    forename: 'Ada',
    surname: 'Byron',
    language: 'fr-FR',
    now: '1970-01-01T00:00:00.000Z',
    group: { kind: 'selection', ids: ['A', 'B'] },
    selection: ['A'],
    contents: { list: 'Pages', nesting: { by: 'Binder', depth: 2 } },
  },
};

/** Hears the compile's warnings, and keeps none. */
const onWarning = () => undefined;

/** A step that a script stands in for. */
const PUNCTUATION = { id: 'punctuation', type: 'punctuation' } as const;

/** The error that reading this output for the punctuation step stops with. */
function faultOf(text: string): StepScriptOutputError {
  try {
    readScriptOutput(PUNCTUATION, text);
  } catch (error) {
    if (error instanceof StepScriptOutputError) {
      return error;
    }
    throw error;
  }
  throw new Error('The output was read.');
}

describe('the state after a step, as JSON', () => {
  it('gives the same state back, with the options of the compile that carries on', async () => {
    const model = await readModel(await fixtureProject({ items: ITEMS }));
    const state = stateOf(STATE, model, { author: 'Grace', onWarning });
    expect(stateDocument(state)).toEqual(STATE);
    expect(state.options.onWarning).toBe(onWarning);
    expect(state.plan.options).toBe(state.options);
    expect(state.plan.model).toBe(model);
  });

  it('holds what each step of a compile has done', async () => {
    const model = await readModel(await fixtureProject({ items: ITEMS }));
    const runs = await runSteps(model, { now: new Date(0) });
    const last = stateDocument(runs.at(-1)!.state);
    expect(last).toMatchObject({ read: true, metadata: true, footnotes: true });
    expect(last.textSteps).toEqual([
      'placeholders',
      'project-replacements',
      'format-replacements',
      'late-placeholders',
      'punctuation',
    ]);
    expect(last.options).toEqual({ language: 'en-US', now: '1970-01-01T00:00:00.000Z' });
  });
});

describe('readScriptOutput', () => {
  it("reads the state after a step, and Write's output artifact", () => {
    const output = { version: STEP_STATE_VERSION, state: STATE };
    expect(readScriptOutput(PUNCTUATION, JSON.stringify(output))).toEqual(output);
    const artifact = stepOutput({ written: ['/out/Notes.md'] });
    const write = { id: 'write', type: 'write' } as const;
    expect(readScriptOutput(write, JSON.stringify(artifact))).toEqual(artifact);
  });

  it('stops on no output, or output that is not JSON', () => {
    const missing = faultOf(' \n');
    expect(missing).toBeInstanceOf(StepScriptOutputError);
    expect(missing.step).toBe('punctuation');
    expect(missing.message).toBe(
      'The script in place of the step "punctuation" printed no output. A script prints the step\'s output as JSON on stdout.',
    );
    expect(faultOf('done').message).toBe(
      'The script in place of the step "punctuation" printed output that is not JSON. A script prints the step\'s output as JSON on stdout.',
    );
  });

  it('stops on output of another version', () => {
    expect(faultOf(JSON.stringify({ version: 2, state: STATE })).message).toBe(
      `The script in place of the step "punctuation" printed output of version 2. This scriv-tools reads version ${STEP_STATE_VERSION} only.`,
    );
    const write = { id: 'write', type: 'write' } as const;
    expect(() => readScriptOutput(write, JSON.stringify({ version: 9 }))).toThrow(
      `This scriv-tools reads version ${STEP_OUTPUT_VERSION} only.`,
    );
  });

  it('stops on output that does not match the schema, with each place', () => {
    const broken = faultOf(JSON.stringify({ version: STEP_STATE_VERSION, state: { read: 'yes' } }));
    expect(broken.message).toContain(
      `The output of the script in place of the step "punctuation" does not match its schema, version ${STEP_STATE_VERSION}. Correct each place below:\n`,
    );
    expect(broken.message).toContain('state.read');
    expect(faultOf('{"version": "1"}').message).toContain('does not match its schema');
  });
});

describe('stepJsonSchemas', () => {
  it("gives each step's input and output, with Write's output artifact for Write", () => {
    const schemas = stepJsonSchemas();
    expect(Object.keys(schemas)).toEqual([...STEP_TYPES]);
    expect(schemas.write!.output).toEqual(stepOutputJsonSchema());
    expect(schemas.source!.input).toBe(schemas.write!.input);
    expect(schemas.source!.input.required).toEqual(['version', 'project', 'step', 'state']);
    expect(schemas.punctuation!.output.required).toEqual(['version', 'state']);
  });
});

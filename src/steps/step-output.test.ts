import { describe, expect, it } from 'vite-plus/test';
import {
  readStepOutput,
  STEP_OUTPUT_VERSION,
  stepOutput,
  stepOutputJsonSchema,
} from './step-output.ts';

describe("a step's output artifact", () => {
  it('holds the files the step made and removed, and its warnings, at this version', () => {
    expect(stepOutput({ written: ['/out/a.md'] })).toEqual({
      version: STEP_OUTPUT_VERSION,
      dryRun: false,
      written: ['/out/a.md'],
      removed: [],
      warnings: [],
    });
    const done = {
      written: [],
      removed: ['/out/b.md'],
      warnings: [{ message: 'Look.' }],
      dryRun: true,
    };
    expect(stepOutput(done)).toEqual({ version: STEP_OUTPUT_VERSION, ...done });
  });

  it('reads back from its JSON text', () => {
    const setting = { id: 'styles/look', name: 'Bold and italic of a style', pane: 'Styles' };
    const artifact = stepOutput({
      written: ['/out/a.md'],
      warnings: [{ message: 'Look.', setting }],
    });
    expect(readStepOutput(JSON.stringify(artifact))).toEqual(artifact);
  });

  it('stops on another version, or a path that is not full, with what to correct', () => {
    const artifact = stepOutput({ written: ['out/a.md'] });
    expect(() => readStepOutput(JSON.stringify(artifact))).toThrow(
      /version 2\. Correct each place below:\n[^]*Give the full path of each file\.[^]*written/,
    );
    expect(() => readStepOutput(JSON.stringify({ ...artifact, version: 2 }))).toThrow(/version/);
    expect(() => readStepOutput('{')).toThrow(SyntaxError);
  });

  it('gives its schema as JSON Schema, for a tool in another language', () => {
    const schema = stepOutputJsonSchema();
    expect(schema.required).toEqual(['version', 'dryRun', 'written', 'removed', 'warnings']);
    expect(schema.properties?.version).toMatchObject({ const: STEP_OUTPUT_VERSION });
  });
});

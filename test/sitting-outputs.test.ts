import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { SETTINGS } from '../src/compile/register/register.ts';
import { NEEDS_SAMPLE } from '../src/compile/register/setting-entry.ts';
import type { SettingEntry } from '../src/compile/register/setting-entry.ts';
import { NOT_IN_SITTING, SECOND_SITTING, SITTING_PARTS } from './sitting-outputs.ts';
import { SITTING_PROJECTS } from './sitting-projects.ts';

const PARTS = [...SITTING_PARTS, ...SECOND_SITTING];

const outputs = PARTS.flatMap((part) => part.outputs);

/** Whether an option waits for a sample of its saved form, which only a saved file shows. */
const lacksForm = ({ noField }: SettingEntry) => noField === NEEDS_SAMPLE;

/**
 * Whether an option waits for a sample of what the compile writes with it. One that the compile only
 * warns of waits too, unless its warning names a sample that proves what the compile writes.
 */
const waits = ({ state }: SettingEntry) =>
  'sample' in state && state.sample !== undefined
    ? state.sample === 'not proven'
    : state.is === 'stops' || state.is === 'warns';

describe('the outputs of the sitting', () => {
  it('settle each option that waits for a sample, or say why the sitting leaves it out', () => {
    const settled = new Set<string>([
      ...outputs.flatMap(({ settles }) => settles ?? []),
      ...Object.keys(NOT_IN_SITTING),
    ]);
    const missing = [...SETTINGS].filter(([id, entry]) => waits(entry) && !settled.has(id));
    expect(missing.map(([id]) => id)).toEqual([]);
  });

  it('leave out no option that has stopped waiting for a sample', () => {
    const entries = new Map<string, SettingEntry>(SETTINGS);
    const stale = Object.keys(NOT_IN_SITTING).filter((id) => {
      const entry = entries.get(id)!;
      return !waits(entry) && !lacksForm(entry);
    });
    expect(stale).toEqual([]);
  });

  it('keep a file of Scrivener’s for each option whose saved form no file shows', () => {
    const saved = outputs.filter(({ file }) => file.endsWith('.scriv'));
    const shown = new Set<string>([
      ...saved.flatMap(({ shows }) => shows ?? []),
      ...Object.keys(NOT_IN_SITTING),
    ]);
    const missing = [...SETTINGS].filter(([id, entry]) => lacksForm(entry) && !shown.has(id));
    expect(missing.map(([id]) => id)).toEqual([]);
    const others = outputs.filter(
      (output) => output.shows !== undefined && !saved.includes(output),
    );
    expect(others).toEqual([]);
  });

  it('each have a place of their own, and settle no option twice', () => {
    const files = outputs.map(({ file }) => file);
    expect(new Set(files).size).toBe(files.length);
    const settled = [
      ...outputs.flatMap(({ settles }) => settles ?? []),
      ...Object.keys(NOT_IN_SITTING),
    ];
    const shown = outputs.flatMap(({ shows }) => shows ?? []);
    for (const ids of [settled, shown]) {
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it('settle no option where Scrivener makes no file', () => {
    const refused = outputs.filter(({ nothingToCompile }) => nothingToCompile);
    expect(refused.map(({ file }) => path.basename(file))).toEqual([
      '05-empty-group',
      '12d-binder-only',
      '12g-line',
      '12e-dot',
      '13f-search-excluded',
      '11-label-gone',
      '11c-status-gone',
    ]);
    expect(refused.flatMap(({ settles }) => settles ?? [])).toEqual([]);
  });

  it('are in parts with a letter each, in order', () => {
    expect(PARTS.map(({ part }) => part).join('')).toBe('ABCDEFGHIJKLM');
  });

  it('come from the projects of the sitting, and from two that it makes', () => {
    const opened = new Set(PARTS.map(({ project }) => project));
    expect([...opened].toSorted()).toEqual(
      ['imported-items', 'own-blank', ...SITTING_PROJECTS.map(({ name }) => name)].toSorted(),
    );
  });
});

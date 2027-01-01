import { afterAll, beforeAll, describe, expect, expectTypeOf, it, vi } from 'vite-plus/test';
import { compileOff, compileOn, isInProject, oddYesOrNo } from '../../../test/setting-trial.ts';
import { RICH } from '../../../test/setting-trials/rich-project.ts';
import { trialOf, WRITTEN_TRIALS } from '../../../test/setting-trials/all.ts';
import { expectedOutcome, outcome } from '../../../test/setting-outcome.ts';
import { UNPROVEN_TEXTS } from '../../../test/setting-trials/unproven-texts.ts';
import { UNTESTED } from '../../../test/setting-trials/untested.ts';
import { missingSettings, schemaPaths, strayPaths } from '../../../test/schema-paths.ts';
import { shapeOf } from '../../xml/xml-shape.ts';
import type { ElementShape } from '../../xml/xml-shape.ts';
import { compileXml } from '../compile-xml.ts';
import { scrformat } from '../scrformat.ts';
import { noFieldReason, SETTINGS } from './register.ts';
import { IN_THE_TEXT, NOT_PROVEN } from './setting-entry.ts';
import { ALL_INSIDE } from './unread-settings.ts';
import { WINDOW_TEXT } from './window-text.ts';
import type { LeftOutId } from './left-out-id.ts';
import type { RegisteredId, WarnedId } from './register.ts';
import type { SettingId } from './setting-id.ts';
import type { SettingEntry } from './setting-entry.ts';

// The texts of the trials have the time and the name of New York's time zone.
beforeAll(() => {
  vi.stubEnv('TZ', 'America/New_York');
});
afterAll(() => {
  vi.unstubAllEnvs();
});

/** Why an editor needs no field for a setting, by its ID. */
const reason = (id: string) => noFieldReason(SETTINGS.get(id)!);

/** Whether no compile of Scrivener's shows what the compile writes for a setting. */
const isNotProven = ({ state }: SettingEntry) =>
  state.is === 'written' && state.sample === NOT_PROVEN;

/** Each setting with a trial. */
const TRIED = [...SETTINGS].flatMap(([id, entry]) => {
  const trial = trialOf(id, entry);
  return trial ? [{ id, entry, trial }] : [];
});

describe('each setting of the register', () => {
  it.each(TRIED)('$id does what its state says: $entry.state.is', async ({ entry, trial }) => {
    expect(await outcome(entry, trial)).toMatchObject(expectedOutcome(entry, trial));
  });

  it.each(TRIED)('$id is in the project of its trial', async ({ trial }) => {
    expect(await isInProject(trial)).toBe(true);
  });

  it.each(UNPROVEN_TEXTS)('$id writes the text of $proof', async ({ id, text }) => {
    expect((await compileOn(trialOf(id, SETTINGS.get(id)!)!)).text).toBe(text);
  });

  it('has a text and its proof for each written setting that no sample shows, and no other', () => {
    const notProven = [...SETTINGS].filter(([, entry]) => isNotProven(entry)).map(([id]) => id);
    expect(UNPROVEN_TEXTS.map(({ id }) => id).toSorted()).toEqual(notProven.toSorted());
  });
});

/** Whether the read names a Yes or No setting that holds 7. */
const holdsSeven = (said: string[]) =>
  said.some((one) => one.startsWith('the Yes or No value "7" of '));

/** The places of a value inside each setting that has no effect, but the section layouts. */
function noEffectPlaces(schemas: readonly ElementShape[]): string[] {
  const inside = [...SETTINGS.values()]
    .filter(({ state }) => state.is === 'no effect')
    .flatMap(({ at = [] }) => at)
    .filter((path) => path.endsWith(ALL_INSIDE) && !path.includes('SectionLayouts/'))
    .map((path) => path.slice(0, -ALL_INSIDE.length));
  return schemas
    .flatMap((shape) => [...schemaPaths(shape)])
    .filter(({ at, holdsValue }) => holdsValue && inside.some((path) => at.startsWith(path)))
    .map(({ at }) => at);
}

describe('the register', () => {
  const schemas = [shapeOf(scrformat), shapeOf(compileXml)];

  it('has an entry for each setting that the schemas of the two files read', () => {
    expect(schemas.flatMap(missingSettings)).toEqual([]);
  });

  it('finds a new setting of a schema that has no entry', () => {
    const [format] = schemas;
    const Novel = { name: 'Novel', attributes: ['On'], children: [] };
    const grown = {
      ...format!,
      attributes: [...format!.attributes, 'New'],
      children: [
        ...format!.children,
        { ...Novel, attributes: [] },
        { ...Novel, name: 'Other' },
        { ...Novel, name: 'Worded', text: true as const },
      ],
    };
    expect(missingSettings(grown)).toEqual([
      'CompileFormat@New',
      'CompileFormat/Novel',
      'CompileFormat/Other@On',
      'CompileFormat/Worded',
      'CompileFormat/Worded@On',
    ]);
  });

  it('names no path that the schemas do not read', () => {
    expect(strayPaths(schemas)).toEqual([]);
  });

  it('keeps apart what the schemas read and what they only keep', () => {
    const read = new Set(schemas.flatMap((shape) => [...schemaPaths(shape)].map(({ at }) => at)));
    const entries = [...SETTINGS.values()];
    const unread = entries.flatMap((entry) => entry.unread ?? []);
    expect(unread.filter((at) => read.has(at))).toEqual([]);
    const acting = entries.filter((entry) => entry.unread && entry.state.is !== 'no effect');
    expect(acting.map(({ name }) => name)).toEqual([]);
    expect(unread.filter((at, index) => unread.indexOf(at) !== index)).toEqual([]);
  });

  it('has a trial for each setting that a file or a text can hold, and no other', () => {
    const untried = [...SETTINGS].filter(([id, entry]) => !trialOf(id, entry));
    const held = untried.filter(
      ([, { at = [], unread, placeholders, state }]) =>
        state.is !== 'no effect' ||
        unread !== undefined ||
        placeholders !== undefined ||
        at.some((path) => !path.endsWith(ALL_INSIDE)),
    );
    expect(held.map(([id]) => id)).toEqual([]);
    const nowhere = untried.filter(([, { at }]) => at === undefined).map(([id]) => id);
    expect(nowhere.toSorted()).toEqual([...UNTESTED.keys()].toSorted());
    expect([...WRITTEN_TRIALS.keys()].filter((id) => !SETTINGS.has(id))).toEqual([]);
  });

  it.each(['Yes', 'No', '7'])(
    'compiles to the same text with %s in all that has no effect and takes it',
    async (value) => {
      const held = noEffectPlaces(schemas);
      const odd = await Promise.all(held.map((at) => oddYesOrNo(at, value)));
      expect(held.length).toBeGreaterThan(100);
      // A Yes or No setting holds only Yes or No, so another value stops the compile.
      const places = held.filter((_, index) => odd[index]!.length === 0);
      const trial = { base: RICH, set: Object.fromEntries(places.map((at) => [at, value])) };
      expect(await compileOn(trial)).toEqual(await compileOff(trial));
    },
  );

  it('stops the compile on a Yes or No setting with no effect that holds another value', async () => {
    const held = noEffectPlaces(schemas);
    const odd = await Promise.all(held.map((at) => oddYesOrNo(at, '7')));
    const at = held.find((_, index) => holdsSeven(odd[index]!))!;
    expect(odd.filter((said) => said.length > 0).length).toBeGreaterThan(10);
    await expect(compileOn({ set: { [at]: '7' } })).rejects.toThrow('the Yes or No value "7"');
  });

  it('says which settings an editor has a field for, and why not for each other one', () => {
    expect(reason('section-layouts/title')).toBeUndefined();
    expect(reason('section-layouts/fonts')).toBe('Markdown has no fonts.');
    expect(reason('placeholders-items/title')).toBe(IN_THE_TEXT);
    expect(reason('placeholders-items/custom-checkbox')).toBe(IN_THE_TEXT);
    expect(reason('placeholders-project/dates-language')).toBeUndefined();
    expect(reason('replacements/two-lists')).toBe(
      'The order of the two lists is a rule of the compile.',
    );
  });

  it('names, as the setting that a warning or stop is a part of, an entry that warns or stops too', () => {
    const parts = [...SETTINGS.values()].flatMap(({ state }) =>
      (state.is === 'warns' || state.is === 'stops') && state.partOf !== undefined
        ? [{ is: state.is, partOf: SETTINGS.get(state.partOf)?.state.is }]
        : [],
    );
    expect(parts.length).toBeGreaterThan(0);
    for (const { is, partOf } of parts) {
      expect(partOf).toBe(is);
    }
  });

  it('writes each reason as a sentence', () => {
    const sentences = [...SETTINGS.values()].flatMap(({ noField, noLabel, state }) => [
      noField,
      noLabel,
      state.is === 'written' ? state.limit : state.is === 'warns' ? state.leaves : state.reason,
    ]);
    const held = sentences.filter((sentence) => sentence !== undefined);
    expect(held.filter((sentence) => !/^[A-Z"$<].*\.$/s.test(sentence))).toEqual([]);
  });

  it('gives each setting the labels of the window, or why it has none', () => {
    const unlabelled = [...SETTINGS].filter(
      ([, entry]) => (entry.labels?.length ?? 0) === 0 && entry.noLabel === undefined,
    );
    expect(unlabelled.map(([id]) => id)).toEqual([]);
  });

  it('keeps apart the labels of settings and the text of the window', () => {
    const given = [...SETTINGS.values()].flatMap(({ labels = [] }) => labels);
    expect(given.filter((label) => WINDOW_TEXT.has(label))).toEqual([]);
    expect([...WINDOW_TEXT.values()].filter((what) => !/^[A-Z].*\.$/.test(what))).toEqual([]);
  });

  it('names in LeftOutId each setting that the compile goes on without, and no other', () => {
    expectTypeOf<LeftOutId>().toEqualTypeOf<WarnedId>();
  });

  it('names in SettingId each setting and placeholder of the panes, and no other', () => {
    expectTypeOf<SettingId>().toEqualTypeOf<RegisteredId>();
  });
});

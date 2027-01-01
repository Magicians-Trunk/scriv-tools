import { describe, expect, expectTypeOf, it } from 'vite-plus/test';
import { z } from 'zod';
import { itemIngestArgs } from '../../cli/item-ingest-args.ts';
import { sourceSettings } from '../../steps/source-settings.ts';
import { classifyRuleSchema } from '../classify-rules.ts';
import { movedFilesSettings } from '../../git/moved-files-settings.ts';
import type { MovedFilesSettings } from '../../git/moved-files-settings.ts';
import { INGEST_SETTINGS } from '../ingest-settings.ts';
import { INGEST_OPTIONS } from './ingest-options.ts';
import type { ingestOwn } from './ingest-own.ts';
import type { scrivenerImport } from './scrivener-import.ts';
import type { scrivenerSync } from './scrivener-sync.ts';
import type { IngestCodeKey, IngestOption } from './ingest-option.ts';
import type { IngestOptionId } from './ingest-option-id.ts';
import type { SourceSettings } from '../../steps/source-settings.ts';
import type { ClassifyRule } from '../classify-rules.ts';
import type { IngestSettings } from '../ingest-settings.ts';

/** Each field of each kind of classify rule, but its `match`, as the types of the code give them. */
type RuleKey = {
  [
    Match in ClassifyRule['match']
  ]: `rule/${Match}/${Exclude<keyof Extract<ClassifyRule, { match: Match }>, 'match'> & string}`;
}[ClassifyRule['match']];

/** Each key of the ingest's code that holds an option, as the types of the code give them. */
type CodeKey =
  | `command/${keyof typeof itemIngestArgs}`
  | `source/${Exclude<keyof SourceSettings, 'rules' | 'movedFiles'>}`
  | `source/movedFiles/${keyof MovedFilesSettings}`
  | RuleKey
  | `settings/${keyof IngestSettings}`;

/** Each option of the three files of the list, by its file and its name in the file. */
type ListedId =
  | `scrivener/${keyof typeof scrivenerImport}`
  | `scrivener-sync/${keyof typeof scrivenerSync}`
  | `ingest/${keyof typeof ingestOwn}`;

/**
 * The settings of the Source step that hold no one option: the rules and the pairing of moved files,
 * which the list counts by their parts.
 */
const BY_PARTS = new Set(['rules', 'movedFiles']);

/** The schemas of the kinds of classify rule. */
type RuleSchemas = readonly (typeof classifyRuleSchema.options)[number][];

/** The keys of the classify rules: one for each field of each kind, but its `match`. */
const ruleKeys = (rules: RuleSchemas) =>
  rules.flatMap(({ shape }) =>
    Object.keys(shape)
      .filter((field) => field !== 'match')
      .map((field) => `rule/${shape.match.value}/${field}`),
  );

/** Each key of the ingest's code that holds an option, as `IngestCodeKey` names them. */
const CODE_KEYS = [
  ...Object.keys(itemIngestArgs).map((key) => `command/${key}`),
  ...Object.keys(sourceSettings.shape)
    .filter((key) => !BY_PARTS.has(key))
    .map((key) => `source/${key}`),
  ...Object.keys(movedFilesSettings.shape).map((key) => `source/movedFiles/${key}`),
  ...ruleKeys(classifyRuleSchema.options),
  ...Object.keys(INGEST_SETTINGS).map((key) => `settings/${key}`),
];

/** The keys of the code that the options of the list name as taken. */
const takenKeys = (options: Iterable<IngestOption>) =>
  [...options].flatMap(({ state }) => (state.is === 'taken' ? state.at : []));

/** The keys of the code that no option of the list takes. */
function missingKeys(code: readonly string[], options: Iterable<IngestOption>): string[] {
  const listed = new Set<string>(takenKeys(options));
  return code.filter((key) => !listed.has(key));
}

/** The options of the list that come from Scrivener's import and its sync with a folder. */
const scrivenerOptions = () =>
  [...INGEST_OPTIONS].filter(([id]) => id.startsWith('scrivener')).map(([, option]) => option);

describe('the list of ingest options', () => {
  it('takes each key of the ingest code that holds an option', () => {
    expect(missingKeys(CODE_KEYS, INGEST_OPTIONS.values())).toEqual([]);
  });

  it('finds a new field of a classify rule that no option takes', () => {
    const [prefix, ...others] = classifyRuleSchema.options;
    const grown = [prefix.extend({ flags: z.string() }), ...others];
    expect(missingKeys(ruleKeys(grown), INGEST_OPTIONS.values())).toEqual(['rule/prefix/flags']);
  });

  it('finds a key of the code that no option takes', () => {
    expect(missingKeys([...CODE_KEYS, 'source/newSetting'], INGEST_OPTIONS.values())).toEqual([
      'source/newSetting',
    ]);
  });

  it('names no key that the code lacks, and each key once', () => {
    const named = takenKeys(INGEST_OPTIONS.values());
    expect(named.filter((key) => !CODE_KEYS.includes(key))).toEqual([]);
    expect(named.filter((key, index) => named.indexOf(key) !== index)).toEqual([]);
  });

  it('takes each setting of the pairing of moved files', () => {
    const moved = [
      'ingest/moved-compare-with',
      'ingest/moved-likeness',
      'ingest/moved-limit',
    ] as const;
    expect(moved.map((id) => INGEST_OPTIONS.get(id)?.state)).toEqual([
      { is: 'taken', at: ['source/movedFiles/compareWith'] },
      { is: 'taken', at: ['source/movedFiles/likeness'] },
      { is: 'taken', at: ['source/movedFiles/limit'] },
    ]);
  });

  it('holds both lists, Scrivener first', () => {
    const ids = [...INGEST_OPTIONS.keys()];
    expect(ids[0]).toBe('scrivener/comments-inline');
    expect(ids).toContain('ingest/rule-front-matter');
  });

  it('gives each option of Scrivener the labels of its window, but where the binder sets it', () => {
    const unlabelled = scrivenerOptions().filter(
      ({ place, labels = [] }) => place !== 'binder' && labels.length === 0,
    );
    expect(unlabelled).toEqual([]);
  });

  it('cites the manual for each option of Scrivener', () => {
    const uncited = scrivenerOptions().filter(
      ({ sources }) => !sources.some((source) => source.startsWith('L&L manual ')),
    );
    expect(uncited).toEqual([]);
  });

  it('gives no reason for no field to an option that the ingest does not take', () => {
    const odd = [...INGEST_OPTIONS.values()].filter(
      ({ state, noField }) => state.is !== 'taken' && noField !== undefined,
    );
    expect(odd).toEqual([]);
  });

  it('writes each reason and change as a sentence', () => {
    const sentences = [...INGEST_OPTIONS.values()].flatMap(({ changes, noField, state }) => [
      changes,
      noField,
      state.is === 'taken' ? undefined : state.reason,
    ]);
    const held = sentences.filter((sentence) => sentence !== undefined);
    expect(held.filter((sentence) => !/^[A-Z0-9].*\.$/s.test(sentence))).toEqual([]);
  });

  it('names in IngestOptionId each option of the list, and no other', () => {
    expectTypeOf<IngestOptionId>().toEqualTypeOf<ListedId>();
  });

  it('names in IngestCodeKey each key of the ingest code that holds an option, and no other', () => {
    expectTypeOf<IngestCodeKey>().toEqualTypeOf<CodeKey>();
  });

  it('keys the list by IngestOptionId', () => {
    expectTypeOf(INGEST_OPTIONS).toEqualTypeOf<ReadonlyMap<IngestOptionId, IngestOption>>();
  });
});

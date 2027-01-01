/** The tests of each setting of the register for some of the file types that a compile writes. */
import { describe, expect, it } from 'vite-plus/test';
import { MULTIMARKDOWN } from '../src/compile/file-type.ts';
import type { FileType } from '../src/compile/file-type.ts';
import { SETTINGS } from '../src/compile/register/register.ts';
import type { SettingEntry } from '../src/compile/register/setting-entry.ts';
import { expectedOutcome, outcome } from './setting-outcome.ts';
import type { Outcome } from './setting-outcome.ts';
import { compileOn } from './setting-trial.ts';
import type { Trial } from './setting-trial.ts';
import { trialOf } from './setting-trials/all.ts';
import { forFileType, LEFT_TO_THE_TOOL, TYPES_OF } from './setting-trials/file-type-rules.ts';

/** The entry of a setting whose other entry says what it writes for the rest of the types. */
const HTML_ELSEWHERE = 'footnotes-comments/html-annotations-elsewhere';

/** What a setting shows for a file type that its entry does not speak of. */
const elsewhere = (id: string): Partial<Outcome> => ({
  on: 'compiles',
  warnsOn: false,
  changesText: id === HTML_ELSEWHERE,
});

/** The settings that are a file type themselves: a trial for one type cannot turn them on. */
const isFileType = (id: string) =>
  id.startsWith('file-types/') || id === 'separators/page-break-elsewhere';

/** A setting and its trial. */
interface Tried {
  id: string;
  entry: SettingEntry;
  trial: Trial;
}

/** Each setting with a trial, but for those that are a file type. */
const TRIED = [...SETTINGS]
  .filter(([id]) => !isFileType(id))
  .map(([id, entry]) => ({ id, entry, trial: trialOf(id, entry) }))
  .filter((tried): tried is Tried => tried.trial !== undefined);

/** The text of each setting's trial for MultiMarkdown, by the setting's ID. */
const texts = new Map<string, Promise<string>>();

/** The text of a setting's trial for MultiMarkdown, compiled once for all the types. */
function multiMarkdownText(id: string, trial: Trial): Promise<string> {
  const text = texts.get(id) ?? compileOn(trial, MULTIMARKDOWN).then((result) => result.text);
  texts.set(id, text);
  return text;
}

/** What a setting's trial must show for one file type. */
async function expectedFor({ id, entry, trial }: Tried, type: FileType) {
  const expected = expectedOutcome(entry, trial);
  const types = TYPES_OF.get(id);
  if (types && !types.includes(type)) {
    return { ...expected, ...elsewhere(id) };
  }
  if (types && !types.includes(MULTIMARKDOWN)) {
    return { ...expected, changesText: false };
  }
  if (entry.state.is === 'stops') {
    return expected;
  }
  return {
    ...expected,
    ...(LEFT_TO_THE_TOOL.get(id)?.includes(type) ? { changesWarnings: true } : {}),
    text: forFileType(await multiMarkdownText(id, trial), type),
  };
}

/**
 * Tests each setting of the register, off and on, for each of the file types: it does what its state
 * says, and its text is the one for MultiMarkdown in the form that the type takes.
 */
export function testFileTypes(types: readonly FileType[]): void {
  describe.each(types)('each setting of the register, for %s', (type) => {
    it.each(TRIED)('$id does what its state says: $entry.state.is', async (tried) => {
      const expected = await expectedFor(tried, type);
      expect(await outcome(tried.entry, tried.trial, type)).toMatchObject(expected);
    });
  });
}

import { describe, expect, it } from 'vite-plus/test';
import { SETTINGS } from './register.ts';
import { PLACEHOLDER_GROUPS } from './setting-entry.ts';
import type { SettingEntry } from './setting-entry.ts';

/** Whether an entry is a placeholder, or a rule of how the compile reads one. */
const isPlaceholder = ({ pane, placeholders }: SettingEntry) =>
  pane === 'Placeholders' || placeholders !== undefined;

const entries = [...SETTINGS].map(([id, entry]) => ({ id, entry }));
const placeholders = entries.filter(({ entry }) => isPlaceholder(entry));

describe('each placeholder of the register', () => {
  it.each(placeholders)('$id has its group and what it writes, as a sentence', ({ entry }) => {
    expect(PLACEHOLDER_GROUPS).toContain(entry.group);
    expect(entry.writes).toMatch(/^[A-Z][^\n]*\.$/u);
  });

  it('is in a group that holds one at least, and no other entry has a group', () => {
    const held = new Set(entries.flatMap(({ entry }) => entry.group ?? []));
    expect([...held].toSorted()).toEqual([...PLACEHOLDER_GROUPS].toSorted());
    const others = entries.filter(({ entry }) => !isPlaceholder(entry));
    expect(others.filter(({ entry }) => entry.group ?? entry.writes)).toEqual([]);
  });

  it('says what it writes in words that no other placeholder has', () => {
    const texts = placeholders.map(({ entry }) => entry.writes);
    const twice = texts.filter((text, at) => texts.indexOf(text) !== at);
    expect(twice).toEqual([]);
  });
});

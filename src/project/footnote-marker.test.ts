import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles } from '../../test/fixture.ts';
import { readFootnoteMarker } from './footnote-marker.ts';

/** A project whose preferences hold `held`, or that has none. */
async function markerOf(held?: string) {
  const { dir, files } = fixtureFiles({ items: [] });
  if (held !== undefined) {
    const file = path.join(dir, 'Settings', 'projectpreferences.xml');
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<ProjectPreferences Version="1.0">${held}</ProjectPreferences>`;
    await files.writeAll([[file, new TextEncoder().encode(xml)]]);
  }
  return await readFootnoteMarker({ dir, files });
}

describe('the mark of the linked footnotes', () => {
  it('is the mark that the preferences give, while Use footnote marker is on', async () => {
    expect(await markerOf('<FootnoteMarker UseMarker="Yes">†</FootnoteMarker>')).toBe('†');
  });

  it('is none with the setting off, with no mark, or with no preferences', async () => {
    expect(await markerOf('<FootnoteMarker UseMarker="No">†</FootnoteMarker>')).toBeUndefined();
    expect(await markerOf('<FootnoteMarker UseMarker="Yes"></FootnoteMarker>')).toBeUndefined();
    expect(await markerOf('')).toBeUndefined();
    expect(await markerOf()).toBeUndefined();
  });
});

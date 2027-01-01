import { describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { LIKENESS, RENAME_LIMIT } from '../git/moved-files-settings.ts';
import { STEP_CATALOG } from './step-catalog.ts';

describe('the step catalog', () => {
  it("holds the settings of Source's pairing of moved files, and says their defaults in the JSON Schema", () => {
    const { settings } = STEP_CATALOG.source;
    const movedFiles = { compareWith: 'working-tree', likeness: 60, limit: 0 };
    expect(settings.parse({ rules: {}, movedFiles })).toEqual({ rules: {}, movedFiles });
    const wrong = [
      { compareWith: 'disk' },
      { likeness: 0 },
      { likeness: 101 },
      { likeness: 50.5 },
      { limit: -1 },
    ];
    for (const each of wrong) {
      expect(settings.safeParse({ rules: {}, movedFiles: each }).success).toBe(false);
    }
    expect(z.toJSONSchema(settings).properties).toMatchObject({
      movedFiles: {
        properties: {
          compareWith: {
            enum: ['index', 'working-tree'],
            description: expect.stringContaining('The default is index.'),
          },
          likeness: { description: expect.stringContaining(`git's own, ${LIKENESS}.`) },
          limit: { description: expect.stringContaining(`git's own, ${RENAME_LIMIT}.`) },
        },
      },
    });
  });

  it("reads a metadata value's placeholders, with placeholders inside their arguments", () => {
    const value = [
      { kind: 'text', text: 'By ' },
      {
        kind: 'placeholder',
        name: 'n',
        separator: ':',
        argument: [{ kind: 'placeholder', name: 'title', argument: [], slashes: 0 }],
        slashes: 0,
      },
    ];
    const settings = {
      projectTitle: '',
      abbreviatedTitle: '',
      author: '',
      forename: '',
      surname: '',
    };
    const metadata = { ...settings, metadata: [{ key: 'Author', value }], usePandocSyntax: false };
    expect(STEP_CATALOG.metadata.settings.parse(metadata).metadata[0]!.value).toEqual(value);
  });
});

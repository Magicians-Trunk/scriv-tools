import { describe, expect, it } from 'vite-plus/test';
import {
  compileChoicesSchema,
  compileFilterSchema,
  compileGroupSchema,
  compileOptionsSchema,
  contentsChoicesSchema,
  customFieldChangeSchema,
  entryChangeSchema,
  formatDesignChangeSchema,
  formatDesignSchema,
  formatStyleChangeSchema,
  fromTemplateOptionsSchema,
  importOptionsSchema,
  itemDetailsSchema,
  itemsExportSchema,
  layoutChangeSchema,
  layoutDesignSchema,
  mergeOptionsSchema,
  newItemSchema,
  pagesNestingSchema,
  projectMetadataChangeSchema,
  scrubOptionsSchema,
  separatorsDesignSchema,
  styleDesignSchema,
  stylesheetChangeSchema,
  templateAuthorSchema,
  templateChangeSchema,
} from './index.ts';

/** A format's default separators, as a design gives them. */
const SEPARATORS = {
  before: 'Single',
  beforeText: '',
  between: 'Custom',
  betweenText: '* * *',
  after: 'None',
  afterText: '',
};

describe('the schemas of the library options', () => {
  it('take each option as the library takes it', () => {
    expect(newItemSchema.safeParse({ type: 'Folder', title: 'Part', index: 0 }).success).toBe(true);
    expect(
      itemDetailsSchema.safeParse({ label: 'Done', custom: { Due: '' }, field: { id: 'Due' } })
        .success,
    ).toBe(true);
    expect(templateChangeSchema.safeParse({ defaultTemplate: null }).success).toBe(true);
    expect(compileGroupSchema.safeParse({ kind: 'selection', ids: ['1', '2'] }).success).toBe(true);
    expect(
      compileOptionsSchema.safeParse({
        author: 'Ada',
        now: new Date(0),
        contents: { list: 'Pages', nesting: { by: 'Binder', depth: 2 } },
      }).success,
    ).toBe(true);
    expect(
      compileFilterSchema.safeParse({ keep: true, field: 'custom', fieldId: 'f', value: 'v' })
        .success,
    ).toBe(true);
    expect(customFieldChangeSchema.safeParse({ type: 'Date', color: 'none' }).success).toBe(true);
    expect(stylesheetChangeSchema.safeParse({ box: [1, 0, 0] }).success).toBe(true);
    expect(entryChangeSchema.safeParse({ name: 'Draft', at: 1 }).success).toBe(true);
    expect(importOptionsSchema.safeParse({ force: true }).success).toBe(true);
    expect(scrubOptionsSchema.safeParse({ words: { secret: 'public' } }).success).toBe(true);
    expect(mergeOptionsSchema.safeParse({ now: new Date(0) }).success).toBe(true);
    expect(
      fromTemplateOptionsSchema.safeParse({ device: 'Mac', author: { firstName: 'Ada' } }).success,
    ).toBe(true);
    expect(formatDesignChangeSchema.safeParse({ metadataKey: { key: 'Title' } }).success).toBe(
      true,
    );
    expect(projectMetadataChangeSchema.safeParse({ clear: true }).success).toBe(true);
    expect(
      layoutChangeSchema.safeParse({
        copy: 'Part',
        titles: false,
        hashCount: null,
        textSpaceAfter: 0,
      }).success,
    ).toBe(true);
    expect(formatStyleChangeSchema.safeParse({ add: 'Para+Char', spaceBefore: 240 }).success).toBe(
      true,
    );
    expect(
      formatDesignChangeSchema.safeParse({
        design: {
          folderSeparators: separatorsDesignSchema.parse(SEPARATORS),
          replacements: [{ replace: 'a', with: 'b' }],
          projectMetadataAt: 0,
        },
      }).success,
    ).toBe(true);
    expect(itemsExportSchema.safeParse({ roles: {}, format: 'Default' }).success).toBe(true);
  });

  it('refuse a value that the library does not take', () => {
    expect(newItemSchema.safeParse({ type: 'Image' }).success).toBe(false);
    expect(compileGroupSchema.safeParse({ kind: 'container' }).success).toBe(false);
    expect(pagesNestingSchema.safeParse({ by: 'Binder', depth: 0 }).success).toBe(false);
    expect(contentsChoicesSchema.safeParse({ list: 'Pages', links: true }).success).toBe(false);
    expect(compileFilterSchema.safeParse({ field: 'custom', value: 'v' }).success).toBe(false);
    expect(customFieldChangeSchema.safeParse({ type: 'Number' }).success).toBe(false);
    expect(templateAuthorSchema.safeParse({ firstName: 1 }).success).toBe(false);
    expect(fromTemplateOptionsSchema.safeParse({}).success).toBe(false);
    expect(compileChoicesSchema.safeParse({ scope: 'All' }).success).toBe(false);
    expect(layoutChangeSchema.safeParse({ hashCount: -1 }).success).toBe(false);
    expect(layoutChangeSchema.safeParse({ uppercasedWords: 1.5 }).success).toBe(false);
    expect(layoutChangeSchema.safeParse({ titles: 'yes' }).success).toBe(false);
    expect(formatStyleChangeSchema.safeParse({ add: 'Para Char' }).success).toBe(false);
    expect(formatStyleChangeSchema.safeParse({ deleteText: 1 }).success).toBe(false);
    expect(formatDesignChangeSchema.safeParse({ design: { outlineIndent: 'yes' } }).success).toBe(
      false,
    );
    expect(layoutDesignSchema.safeParse({ id: '1', name: 'Text' }).success).toBe(false);
    expect(styleDesignSchema.safeParse({ id: '1', name: 'Aside', type: 'Para' }).success).toBe(
      false,
    );
    expect(formatDesignSchema.safeParse({ name: 'Default' }).success).toBe(false);
  });
});

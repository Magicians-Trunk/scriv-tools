import { describe, expect, it } from 'vite-plus/test';
import { again, changeText, itemsOf, placeholdersOf, taken } from '../../test/ingest-again.ts';
import { compiled, titledTexts } from '../../test/ingested-folder.ts';

describe('ingestByRules again: placeholders', () => {
  const was = '# A\n\nPage <$n> of it.\n';
  it.each([
    ['after it', 'Page <$n> of it now.'],
    ['before it', 'On page <$n> of it.'],
    ['on both sides of it', 'Leaf <$n> in it.'],
    ['beside the value that a compile wrote', 'Page 1 of it now.'],
  ])('keeps a placeholder where words change %s', async (_, words) => {
    const project = await taken({ 'a.md': was });
    const result = await again(project, { 'a.md': `# A\n\n${words}\n` });
    expect(result).toMatchObject({ leftOut: [], changedItems: 1 });
    const value = words.replace('<$n>', '1');
    expect(result.files).toEqual({ 'a.md': `# A\n\n${value}\n` });
    expect(await placeholdersOf(project)).toEqual(['<$n>']);
    expect(await again(project)).toMatchObject({ leftOut: [], changedItems: 0 });
  });

  it.each([
    ['a paragraph', '# A\n\nHello world.\n', '# A\n\n<$title>\n'],
    ['the words that a value has', '# A\n\nPage 1 of it.\n', was],
    ['a placeholder that is another', was, '# A\n\nPage <$wc> of it.\n'],
  ])('names a change that puts a placeholder in the place of %s', async (_, text, now) => {
    const project = await taken({ 'a.md': text });
    const files = await compiled(project);
    const result = await again(project, { 'a.md': now });
    expect(result).toMatchObject({ newItems: 0, changedItems: 0, files });
    expect(result.leftOut).toHaveLength(1);
  });

  it('brings words of a person back to those of the file beside a placeholder', async () => {
    const project = await taken({ 'a.md': 'Say <$n>\n' });
    await changeText(project, 'Say more <$n>');
    const result = await again(project);
    expect(result).toMatchObject({ leftOut: [], changedItems: 1, files: { 'a.md': 'Say 1' } });
  });

  it('changes nothing again with placeholders in front matter, a heading and a footnote', async () => {
    const text =
      '---\ntitle: <$n>\n---\n\n# A <$n>\n\nWords[^a] and \\<$n>.\n\n<$n>\n\n<$n> <$n>\n\n[^a]: See <$n>.\n';
    const project = await taken({ 'a.md': text }, titledTexts);
    const files = await compiled(project);
    const result = await again(project);
    expect(result).toMatchObject({ leftOut: [], newItems: 0, changedItems: 0, files });
  });

  it('changes a word beside a placeholder in a title that the layout writes, and keeps the placeholder', async () => {
    const project = await taken({ 'a.md': '# Part <$n> one\n\nx y.\n' }, titledTexts);
    const result = await again(project, { 'a.md': '# Part <$n> two\n\nx y.\n' });
    expect(result).toMatchObject({ leftOut: [], changedItems: 1 });
    expect(result.titles).toMatchObject([{ was: 'Part <$n> one', now: 'Part <$n> two' }]);
    expect(await again(project)).toMatchObject({ leftOut: [], changedItems: 0 });
  });

  it('changes a word glued to a placeholder on its own, and keeps the placeholder', async () => {
    const project = await taken({ 'a.md': '# A\n\nThe <$n>th page.\n' });
    const before = await compiled(project);
    const result = await again(project, { 'a.md': '# A\n\nThe <$n>st page.\n' });
    expect(result).toMatchObject({ leftOut: [], changedItems: 1 });
    expect(result.files['a.md']).toBe(before['a.md']!.replace('th page', 'st page'));
    expect(await placeholdersOf(project)).toEqual(['<$n>']);
  });

  it('names a placeholder whole, where a change would take it out of an item', async () => {
    const project = await taken({ 'a.md': '# A\n\nThe <$n>th page.\n' });
    const before = await compiled(project);
    const { id } = (await itemsOf(project, 'a.md'))[0]!;
    const result = await again(project, { 'a.md': '# A\n\nThe 2th page.\n' });
    expect(result).toMatchObject({ changedItems: 0, files: before });
    expect(result.leftOut).toEqual([
      `a.md: a change to the text of "a" [${id}]. It cannot map back: A placeholder writes these words, and the change touches them, so the placeholder would become plain text. To keep the placeholder, leave its words as the compile wrote them (L&L manual 10.1.4, Combining Links with Placeholders). To change them, change what the placeholder reads, such as the item's title or the project's metadata.`,
    ]);
  });

  it('changes nothing again where an untitled item takes the first of several raw lines as its title', async () => {
    const text = '> a\n| b | c |\n|---|:-:|\n| d |  |\n\n<$title> g';
    const project = await taken({ 'a.md': text }, titledTexts);
    const files = await compiled(project);
    expect(files['a.md']).toBe('> a\n| b | c |\n|---|:-:|\n| d |  |\n\n> a g');
    expect(await again(project)).toMatchObject({
      leftOut: [],
      newItems: 0,
      changedItems: 0,
      files,
    });
  });

  it('changes nothing again with a placeholder that compiles to several blocks', async () => {
    const project = await taken({ 'a.md': '# A\n\nOne.\n\n<$toc>\n\nPage <$n>.\n\n# B\n\nTwo.\n' });
    expect(await again(project)).toMatchObject({ leftOut: [], newItems: 0, changedItems: 0 });
  });
});

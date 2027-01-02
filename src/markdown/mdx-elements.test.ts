import { describe, expect, it } from 'vite-plus/test';
import { fileTree } from './file-tree.ts';

/** Each top-level block that a file of the name reads as: its kind, with its text where it is code. */
const blocksIn = (text: string, file = 'a.mdx') =>
  fileTree(file, text).children.map((node) => (node.type === 'html' ? node.value : node.type));

describe('an element of an MDX file', () => {
  const NESTED: [name: string, block: string][] = [
    ['an element in one of its name', '<pre>\n<pre>\na\n</pre>\n\n# b\n\n</pre>'],
    ['three on two lines', '<pre><pre a="/>"><pre>\n</pre></pre>\n\n# b\n\n</pre>'],
    ['one that closes itself', '<script>\n<script src="a" />\n\n# b\n</script>'],
    ['one over two lines', '<pre>\n<pre\n  a="</pre>"\n>\n</pre>\n\n# b\n</pre>'],
    ['one in a fence', '<pre>\n```\n<pre>\n```\n\n# b\n</pre>'],
    ['one of a longer name', '<pre>\n<pre-view>\n\n# b\n</pre>'],
    ['a start that is no tag', '<pre>\n<pre <b>\n\n# b\n</pre>'],
  ];

  it.each(NESTED)('goes up to its own end tag: %s', (_, text) => {
    expect(blocksIn(`${text}\n\n# T\n`)).toEqual([text, 'heading']);
  });

  it('ends at the first end tag, where an element of its name in it never ends', () => {
    const text = '<script>\nconst a = "<script>";\n\n# b\n</script>';
    expect(blocksIn(`${text}\n\n# T\n`)).toEqual([text, 'heading']);
  });

  it.each([
    ['beside its tag', '<Foo id="a">{`\n  a = 1;\n\n  # b\n`}</Foo>'],
    ['on lines of their own', '<Foo>\n{`\n\n# b\n`}\n</Foo>'],
    ['in its tag', '<Foo\n  a={`\n\n# b\n`}\n/>'],
    ['in its tag, on the first line', '<Foo a={() => `\n\n# b\n`}>\n</Foo>'],
    ['after other tags and braces', '<Foo> <b /> {a}{`\n\n# b\n`}</Foo>'],
    ['after a fence', '<Foo>\n```\n{\n\n```\n{`\n\n# b\n`}\n</Foo>'],
    ['after braces in code', '<Foo>\nUse `{` or \\{ here.\n{`\n\n# b\n`}\n</Foo>'],
    ['in an element', '<div>{`\n\n# b\n`}</div>'],
    ['after words between two tags', '<div>a</div> b <br />\n{`\n\n# b\n`}'],
  ])('is an element with an empty line in braces %s', (_, text) => {
    expect(blocksIn(`${text}\n\n# T\n`)).toEqual([text, 'heading']);
    expect(blocksIn(text)).toEqual([text]);
  });

  it.each([
    ['in code', '<Foo>\n`{`\n\n# b\n\n`}`\n</Foo>', ['<Foo>\n`{`', 'heading', 'paragraph']],
    ['with a backslash', '<Foo>\n\\{\n\n# b\n\n}', ['<Foo>\n\\{', 'heading', 'paragraph']],
    ['that never close', '<Foo>\n{\n\n# b\n\n</Foo>', ['<Foo>\n{', 'heading', '</Foo>']],
    ['after words', '<Foo /> a {`\n\n# b\n`}', ['paragraph', 'heading', 'paragraph']],
  ])('ends at the first empty line, with braces %s', (_, text, blocks) => {
    expect(blocksIn(`${text}\n`)).toEqual(blocks);
  });

  it('is text in a sentence, where an empty line cuts its tag', () => {
    expect(blocksIn('See <a b="c\n\n# d" />.\n')).toEqual(['paragraph', 'heading']);
  });

  it('is a block right under text, where its tag holds an empty line', () => {
    const element = '<Foo\n  a={`\n\n# b`}\n/>';
    expect(blocksIn(`Text.\n${element}\n\n# T\n`)).toEqual(['paragraph', element, 'heading']);
  });

  it('is no address, whatever mark of a tag stands after it', () => {
    expect(blocksIn('<https://a.b>\n\nfoo > bar\n')).toEqual(['paragraph', 'paragraph']);
  });

  it('takes no later mark for the end of a tag that never ends', () => {
    expect(blocksIn('<div\n\n# b\n\na > b\n')).toEqual(['<div', 'heading', 'paragraph']);
  });

  it('ends at the first empty line, where its tag never ends', () => {
    expect(blocksIn('<div\n\n# b\n')).toEqual(['<div', 'heading']);
  });

  it.each(['Foo', 'Script', 'Style', 'Pre', 'Textarea', 'Link', 'Table'])(
    'is a paragraph, where words are on the line after a component: <%s>',
    (name) => {
      for (const text of [
        `<${name} /> and **words**`,
        `<${name} a={() => {}} /> {b} and words`,
        `<${name}\n  a="b"\n/> and words`,
        `<${name} /> {b and words`,
        `<${name}>a</${name}> and words`,
        `<${name}>a</${name}>, <${name}>b</${name}>`,
        `Words\n<${name} /> and words`,
      ]) {
        expect(blocksIn(`${text}\n\n# T\n`)).toEqual(['paragraph', 'heading']);
      }
    },
  );

  it('is HTML again in a block after a component with words', () => {
    const text = '<Script /> and words\n\n<table>\n</table>\n';
    expect(blocksIn(text)).toEqual(['paragraph', '<table>\n</table>']);
  });

  it('is HTML where only tags and braces are on the line after a component', () => {
    const text = '<Script /> {a} <b />';
    expect(blocksIn(`${text}\n\n# T\n`)).toEqual([text, 'heading']);
  });

  it('reads words after a component as HTML in a Markdown file', () => {
    expect(blocksIn('<Script /> and words', 'a.md')).toEqual(['<Script /> and words']);
  });
});

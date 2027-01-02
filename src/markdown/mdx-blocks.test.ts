import { describe, expect, it } from 'vite-plus/test';
import { fileTree, parsedFile } from './file-tree.ts';

/** Each top-level block that a file of the name reads as: its kind, with its text where it is code. */
const blocksIn = (text: string, file = 'a.mdx') =>
  fileTree(file, text).children.map((node) => (node.type === 'html' ? node.value : node.type));

/** Each block in the quote or the list item that a file starts with. */
function blocksInFirst(text: string) {
  const [first] = parsedFile('a.mdx', text).children;
  const held = first!.type === 'list' ? first.children[0]! : first!;
  return 'children' in held
    ? held.children.map((node) => (node.type === 'html' ? node.value : node.type))
    : [];
}

const IMPORTS = "import {A} from './_c/a.js'\nimport {B} from './_c/b.js'";

describe('the code of an MDX file', () => {
  it.each([
    ['imports', IMPORTS],
    ['an export of more lines', 'export const a = {\n  b: 1\n}'],
    ['an export with an empty line in its brackets', 'export const a = {\n  b: 1,\n\n  c: [2]\n}'],
    ['a comment', '{/*\n  * a\n  * b\n*/}'],
    ['a comment with an empty line', '{/*\n  # a\n\n  b\n*/}'],
    ['an expression', '{a.map((b) => {\n  return b\n})}'],
  ])('is one block with its lines as they are: %s', (_, code) => {
    expect(blocksIn(`${code}\n\n# T\n\nText.\n`)).toEqual([code, 'heading', 'paragraph']);
    expect(blocksIn(code)).toEqual([code]);
  });

  it.each([
    ['a string', "export const s = ':('"],
    ['a string in double quotes', 'export const s = "a \\" {"'],
    ['a regular expression', 'export const s = /[/(]\\(/g'],
    ['a line comment', 'export const s = 1 // {'],
    ['a comment', 'export const s = 1 /* { */'],
    ['a template string', 'export const s = `(${a ? `[${b}` : "{"} {`'],
  ])('counts no bracket in %s', (_, code) => {
    expect(blocksIn(`${code}\n\n# T\n\nText ${')]}'.repeat(3)}\n`)).toEqual([
      code,
      'heading',
      'paragraph',
    ]);
  });

  it.each([
    ['a comment', '{/* a } b\n  * c\n*/}'],
    ['a string', "{f('}', {\n  a: 1\n})}"],
    ['the text of an element', '{<a href="https://a.b">http://a.b</a>}'],
    ['the end of an element', '{a ? <b /> : <i>/</i>}'],
  ])('ends braces past %s', (_, code) => {
    expect(blocksIn(`${code}\n\nText.\n`)).toEqual([code, 'paragraph']);
  });

  it('ends braces past the start of a comment that never closes', () => {
    expect(blocksIn('{a /* b}\n\nText.\n')).toEqual(['{a /* b}', 'paragraph']);
  });

  it('ends braces where a comment in them has a mark right after it', () => {
    expect(blocksIn('{2 /* a */* b}\n\nText. */\n')).toEqual(['{2 /* a */* b}', 'paragraph']);
  });

  it.each([
    ['a comment', 'export const a = 1 /*\n\n# b\n\n*/'],
    ['a template string', 'export const a = `\n\n# b\n\n`'],
  ])('holds an empty line in %s', (_, code) => {
    expect(blocksIn(`${code}\n\n# T\n`)).toEqual([code, 'heading']);
  });

  it('ends at the first empty line where its brackets never close', () => {
    expect(blocksIn('export const a = {\n\n# T\n\nText.\n')).toEqual([
      'export const a = {',
      'heading',
      'paragraph',
    ]);
  });

  it('is read in braces right under text, and in no import there', () => {
    expect(blocksIn('Text.\n{/*\n  * a\n*/}\n')).toEqual(['paragraph', '{/*\n  * a\n*/}']);
    expect(blocksIn(`Text.\n${IMPORTS}\n`)).toEqual(['paragraph']);
  });

  it.each([
    ['words after the braces', '{a} and more'],
    ['braces that never close', '{a and more'],
    ['a word that starts as an import does', 'important words'],
    ['an import after spaces', "  import a from 'a'"],
  ])('leaves text as text: %s', (_, text) => {
    expect(blocksIn(`${text}\n`)).toEqual(['paragraph']);
  });

  it('is not read in a fence', () => {
    expect(blocksIn(`\`\`\`js\n${IMPORTS}\n\`\`\`\n`)).toEqual(['code']);
  });

  it('ends where the quote around it does', () => {
    const [quote, text] = fileTree('a.mdx', '> {/*\n> a\n\nb */}\n').children;
    expect(quote).toMatchObject({ type: 'blockquote', children: [{ type: 'html' }] });
    expect(text).toMatchObject({ type: 'paragraph' });
  });

  it('goes over an empty line of a quote', () => {
    const [quote] = fileTree('a.mdx', '> {/*\n>\n> a */}\n').children;
    expect(quote).toMatchObject({ children: [{ type: 'html', value: '{/*\n\na */}' }] });
  });

  it('has four spaces before it, and so has an element, with no code by its indent', () => {
    const text = '<table>\n\n    <tbody>\n    </tbody>\n\n    {/* a */}\n\n</table>\n';
    expect(blocksIn(text)).toEqual([
      '<table>',
      '    <tbody>\n    </tbody>',
      '{/* a */}',
      '</table>',
    ]);
    expect(blocksIn(text, 'a.md')).toEqual(['<table>', 'code', '</table>']);
  });

  it.each([
    ['goes on after its fence', '<div>\n    ```js\n    a\n\n    b\n    ```\n</div>', []],
    ['ends the file', '<div>\n```js\na\n\nb\n```', []],
    ['has text after it', '<div>\n~~~\na ```\n\n~~~\n</div>\n\nText.', ['paragraph']],
  ])('is an element with an empty line in its fence, which %s', (_, text, after) => {
    const [element = ''] = text.split('\n\nText');
    expect(blocksIn(`${text}\n`)).toEqual([element, ...after]);
  });

  it('is an element with an empty line in its fence at the end of a file with no line end', () => {
    const text = '<div>\n```js\na\n\nb\n```';
    expect(blocksIn(text)).toEqual([text]);
  });

  it.each([
    ['a fence that never closes', '<div>\n```js\na\n\nb', ['<div>\n```js\na', 'paragraph']],
    ['no empty line in a fence', '<div>\n```\na\n```\n\nb', ['<div>\n```\na\n```', 'paragraph']],
    ['text beside the tag', '<b>x</b> y\n```\na\n\nb\n```', ['paragraph', 'code']],
  ])('is an element up to its first empty line, with %s', (_, text, blocks) => {
    expect(blocksIn(`${text}\n`)).toEqual(blocks);
  });

  const INSIDE = `\n\`\`\`js\na\n\nb\n\`\`\`\n\n## Old\n\n`;

  it.each([
    ['a comment', `<!--${INSIDE}-->`],
    ['a comment with a tag in it', `<!-- <b> c${INSIDE}-->`],
    ['a <pre>', `<pre>${INSIDE}</pre>`],
    ['a <script>', `<script type="module">${INSIDE}</script>`],
    ['a <style>', `<style>${INSIDE}</style>`],
    ['a <textarea>', `<textarea>${INSIDE}</textarea>`],
  ])('is %s up to its end, also over a fence with an empty line', (_, text) => {
    expect(blocksIn(`${text}\n\n# T\n`)).toEqual([text, 'heading']);
    expect(blocksIn(text)).toEqual([text]);
    expect(blocksIn(`${text}\n\n# T\n`, 'a.md')).toEqual([text, 'heading']);
  });

  it.each([
    ['a comment', '<!--', ''],
    ['a <pre>', '<pre>', ''],
    ['a <script>', '<script>', ''],
    ['a <style>', '<style>', ''],
    ['a tag that closes itself', '<script src="a.js" onLoad={() => {}} />', '<script>b</script>'],
  ])('ends at the first empty line, where there is no end: %s', (_, start, last) => {
    const rest = last === '' ? [] : [last];
    expect(blocksIn(`${start}\na\n\n# T\n\n${last}\n`)).toEqual([
      `${start}\na`,
      'heading',
      ...rest,
    ]);
    const fenced = `${start}\n\`\`\`\nb\n\nc\n\`\`\``;
    expect(blocksIn(`${fenced}\n\n# T\n`)).toEqual([fenced, 'heading']);
  });

  it.each([
    ['in a fence', '<pre>\n~~~~html\n</pre>\n~~~\n\n# b\n~~~~\n\nc\n</pre>'],
    ['of another name', '<pre>\n<style>a</style>\n\n# b\n</pre>'],
  ])('goes past an end tag %s', (_, text) => {
    expect(blocksIn(`${text}\n\n# T\n`)).toEqual([text, 'heading']);
  });

  it('is an element that closes, where a fence in it never does', () => {
    const text = '<pre>\n```\na\n\n# b\n</pre>';
    expect(blocksIn(`${text}\n\n# T\n`)).toEqual([text, 'heading']);
  });

  it('is a comment whose first dashes end it', () => {
    expect(blocksIn('<!-->\n\n# T\n\n<!-- a -->\n')).toEqual(['<!-->', 'heading', '<!-- a -->']);
  });

  it('is a component with the name of an element, as each other component', () => {
    const text = `<Pre>${INSIDE}</Pre>\n`;
    expect(blocksIn(text)).toEqual(['<Pre>\n```js\na\n\nb\n```', 'heading', '</Pre>']);
  });

  describe.each(['Script', 'Style', 'Pre', 'Textarea'])('a component named <%s>', (name) => {
    it.each([
      ['closes itself', `<${name} a="x" />`, '', []],
      ['closes itself after an arrow function', `<${name} a={() => {}} />`, '', []],
      ['has an end tag', `<${name}>`, `</${name}>\n`, [`</${name}>`]],
      ['has an end tag on its line', `<${name}>a</${name}>`, '', []],
      ['never closes', `<${name}>`, '', []],
    ])('ends at the first empty line, where it %s', (_, start, last, rest) => {
      const after = `\n\nText.\n\n# T\n\n${last}`;
      expect(blocksIn(`${start}${after}`)).toEqual([start, 'paragraph', 'heading', ...rest]);
      expect(blocksIn(`${start}\nb${after}`)).toEqual([
        `${start}\nb`,
        'paragraph',
        'heading',
        ...rest,
      ]);
    });
  });

  it('reads past an empty line in a Markdown file, where a component has the name of an element', () => {
    const text = '<Script src="x" />\n\n# T';
    expect(blocksIn(text, 'a.md')).toEqual([text]);
  });

  it('ends a comment that never closes in a quote where the quote ends', () => {
    const { children } = fileTree('a.mdx', '> <!--\n> a\n\n# T\n\n-->\n');
    expect(children.map(({ type }) => type)).toEqual(['blockquote', 'heading', 'paragraph']);
  });

  const FENCE = '```';

  const ONE_BLOCK: [name: string, block: string, after: string, rest: string[]][] = [
    [
      'a component with words beside its tag and a fence',
      `<Pre>Run this:\n${FENCE}js\na\n\nb\n${FENCE}\n</Pre>`,
      '# New\n\nText.\n',
      ['heading', 'paragraph'],
    ],
    [
      'an element with words beside its tag, a fence and no end tag',
      `<pre>Run:\n${FENCE}js\na\n\nb\n${FENCE}`,
      '# New\n\nText.\n',
      ['heading', 'paragraph'],
    ],
    [
      'an element with a tag in a string of its own tag',
      '<textarea placeholder="a <br />">\na\n\n# Old\n\n</textarea>',
      '# T\n',
      ['heading'],
    ],
    [
      'an element with a tag in the braces of its own tag',
      '<pre title={<b />}>\na\n\n# Old\n\n</pre>',
      '# T\n',
      ['heading'],
    ],
    [
      'an element that closes itself after a > in a string',
      '<script a="x > y" />',
      '# T\n\n<script>b</script>\n',
      ['heading', '<script>b</script>'],
    ],
    [
      'an element with an end tag in a fence of tildes with a backtick after them',
      '<pre>\n~~~ a`b\n</pre>\n\n# b\n~~~\n</pre>',
      '# T\n',
      ['heading'],
    ],
    [
      'an element with an end tag in a fence that other marks do not close',
      `<pre>\n${FENCE}\n</pre>\n${FENCE}~~~\n\n# b\n${FENCE}\n</pre>`,
      '# T\n',
      ['heading'],
    ],
    [
      'a component with an empty line in the braces between its tags',
      '<Script id="ga">{`\n  a = 1;\n\n  # b\n`}</Script>',
      '# T\n',
      ['heading'],
    ],
    [
      'a component with an empty line in the braces of its tag',
      '<Script\n  code={`a\n\nb`}\n/>',
      '# T\n',
      ['heading'],
    ],
    [
      'a component with two braces that hold an empty line',
      '<Style>\n{`\n\n`}\n{`\n\n`}\n</Style>',
      '# T\n',
      ['heading'],
    ],
    [
      'a component with braces that never close',
      `<Pre>\na { b\n${FENCE}\nc\n\nd\n${FENCE}`,
      '# T\n',
      ['heading'],
    ],
    ['a component with a tag whose braces never close', '<Pre a={b>\nc', '# T\n', ['heading']],
    ['a component with a tag that never ends', '<Pre a="b"\n<b>c</b>', '# T\n', ['heading']],
    [
      'a component with a tag of more than one line',
      '<Script\n  src="x"\n  a="b"\n/>',
      'Words.\n\n# T\n',
      ['paragraph', 'heading'],
    ],
    [
      'an element with a tag of more than one line',
      '<script\n  src="x"\n>\na\n\n# b\n</script>',
      '# T\n',
      ['heading'],
    ],
    [
      'an element with two fences that never close',
      `<pre>\n${FENCE}js\na\n\n${FENCE}js\n</pre>`,
      '# T\n',
      ['heading'],
    ],
  ];

  it.each(ONE_BLOCK)('is one block: %s', (_, block, after, rest) => {
    expect(blocksIn(`${block}\n\n${after}`)).toEqual([block, ...rest]);
  });

  it.each(ONE_BLOCK)('is one block in a file with returns: %s', (_, block, after, rest) => {
    const returns = `${block}\n\n${after}`.replaceAll('\n', '\r\n');
    const blocks = blocksIn(returns).map((each) => each.replaceAll('\r\n', '\n'));
    expect(blocks).toEqual([block, ...rest]);
  });

  it('is a module whose brackets hold an empty line, in a file with returns', () => {
    const code = 'export const a = {\r\n  b: 1, // }\r\n\r\n  c: 2\r\n}';
    expect(blocksIn(`${code}\r\n\r\n# T\r\n`)).toEqual([code, 'heading']);
  });

  it.each([
    [
      'a component with an end tag in a quote',
      '> <Pre>\n> a\n> </Pre>\n>\n> # b\n\n# T\n',
      ['<Pre>\na\n</Pre>', 'heading'],
    ],
    [
      'a component that closes itself in a quote',
      '> <Script src="x" />\n>\n> Words.\n>\n> ## New\n\n# T\n',
      ['<Script src="x" />', 'paragraph', 'heading'],
    ],
    [
      'a comment that never closes in a quote',
      '> <!-- a\n>\n> Words.\n\n-->\n',
      ['<!-- a', 'paragraph'],
    ],
    [
      'an element with an end tag in a fence, in a quote',
      `> <pre>\n> ${FENCE}html\n> </pre>\n>\n> # b\n> ${FENCE}\n> </pre>\n\n# T\n`,
      [`<pre>\n${FENCE}html\n</pre>\n\n# b\n${FENCE}\n</pre>`],
    ],
    [
      'a component whose braces and fence close after the quote',
      `> <Pre a={b\n> {c\n> ${FENCE}\n>\n> # b\n\n}\n${FENCE}\n}>\n`,
      [`<Pre a={b\n{c\n${FENCE}`, 'heading'],
    ],
    ['a component in a quote in a quote', '> > <Pre>\n> > a\n> >\n> > b\n', ['blockquote']],
    [
      'an element with an end tag in a list item',
      '- <pre>\n  a\n\n  # b\n  </pre>\n\n  Words.\n- two\n',
      ['<pre>\na\n\n# b\n</pre>', 'paragraph'],
    ],
    [
      'a component with an end tag in a list item',
      '- <Pre>\n  a\n  </Pre>\n\n  Words.\n- two\n',
      ['<Pre>\na\n</Pre>', 'paragraph'],
    ],
  ])('ends in its quote or list item: %s', (_, text, blocks) => {
    expect(blocksInFirst(text)).toEqual(blocks);
  });

  it('is text in a Markdown file', () => {
    expect(blocksIn(`${IMPORTS}\n`, 'a.md')).toEqual(['paragraph']);
    expect(blocksIn('{/*\n  * a\n*/}\n', 'a.md')).toEqual(['paragraph', 'list']);
  });
});

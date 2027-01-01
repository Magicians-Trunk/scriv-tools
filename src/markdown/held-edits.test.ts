/** What edits of lists that hold blocks do to a project, in each of the two styles, by each command. */
import { describe, expect, it } from 'vite-plus/test';
import { again } from '../../test/ingest-again.ts';
import { compiled, fromFolder, ingested, inOwnStyle } from '../../test/ingested-folder.ts';
import { uncompiled } from '../../test/uncompiled-again.ts';
import { markdownMeaning } from './markdown-meaning.ts';

const FILE = 'a.md';

/** A second file, whose inner item says how far in a level goes. */
const NESTED = { 'b.md': '- x\n  - y\n' };

/** A project that took a file in, in a style by its folder or in Scrivener's. */
async function taken(make: typeof fromFolder, text: string) {
  const project = await make({ [FILE]: text, ...NESTED });
  await ingested(project);
  return project;
}

const STYLES = [
  { style: "the folder's style", make: inOwnStyle },
  { style: "Scrivener's own style", make: fromFolder },
];

const COMMANDS = [
  { command: 'item ingest', run: again },
  { command: 'project uncompile', run: uncompiled },
];

const CODE = '   ```js\n   x\n   ```\n';
const OUTER_CODE = '```js\nx\n```\n';
/** Code whose fence says more than its language. */
const NAMED = '   ```js [x.js]\n   x\n   ```\n';
const TABLE = '   | x |\n   | - |\n   | y |\n';

/** Edits that both styles take in: what changes, the file, and the file after the edit. */
const EDITS: [change: string, was: string, now: string][] = [
  ['a quote that goes out of an item', '1. a\n\n   > q\n\nEnd.\n', '1. a\n\n> q\n\nEnd.\n'],
  ['a quote that goes into an item', '1. a\n\n> q\n\nEnd.\n', '1. a\n\n   > q\n\nEnd.\n'],
  [
    'a paragraph that goes out of an item',
    `1. a\n\n${CODE}\n   p\n\nEnd.\n`,
    `1. a\n\n${CODE}\np\n\nEnd.\n`,
  ],
  [
    'a paragraph that goes into an item',
    `1. a\n\n${CODE}\np\n\nEnd.\n`,
    `1. a\n\n${CODE}\n   p\n\nEnd.\n`,
  ],
  [
    'a quote that goes to the outer item',
    '- a\n  - b\n\n    > q\n\n- c\n',
    '- a\n  - b\n\n  > q\n\n- c\n',
  ],
  ['a heading that goes out of an item', '1. a\n\n   ## H\n\nEnd.\n', '1. a\n\n## H\n\nEnd.\n'],
  ['a paragraph that becomes a quote', 'x\n\np\n\nEnd.\n', 'x\n\n> p\n\nEnd.\n'],
  [
    'a new item after an empty line, where another holds code',
    `1. a\n\n${CODE}\n2. b\n`,
    `1. a\n\n${CODE}\n2. b\n\n3. c\n`,
  ],
  [
    'a new first item, where the next holds code',
    `1. a\n\n${CODE}\n2. b\n`,
    `1. z\n\n2. a\n\n${CODE}\n3. b\n`,
  ],
  ['new code under an item', '1. a\n2. b\n3. c\n', `1. a\n2. b\n\n${CODE}\n3. c\n`],
  [
    'a changed word beside a new table',
    `1. a\n\n${CODE}\n2. b\n3. c\n`,
    `1. aa\n\n${CODE}\n2. b\n\n   | x |\n   | - |\n\n3. c\n`,
  ],
  ['a new table in a list of words', '1. a\n2. b\n', `1. a\n\n${TABLE}\n2. bb\n`],
  ['a new rule in an item', '1. a\n2. b\n', '1. a\n\n   ---\n\n2. b\n'],
  ['a new heading and text in an item', '1. a\n2. b\n', '1. a\n\n   ## H\n\n   p\n\n2. b\n'],
  ['a quote that goes from between two items', '1. a\n\n   > q\n\n2. b\n', '1. a\n\n2. b\n'],
  [
    'a table that goes',
    `1. a\n\n${TABLE}\n2. b\n\n   text\n\n3. c\n`,
    '1. a\n2. b\n\n   text\n\n3. c\n',
  ],
  [
    'an inner item with code after a quote',
    '1. a\n\n   > q\n\nEnd.\n',
    '1. a\n\n   > q\n\n   - deep\n\n     ```js\n     d\n     ```\n\nEnd.\n',
  ],
  ['a new line in a quote', '- a\n\n  > one\n\n- b\n', '- a\n\n  > one\n  > two\n\n- b\n'],
  ['new words after the language of code', `1. a\n\n${CODE}\n2. b\n`, `1. a\n\n${NAMED}\n2. b\n`],
  ['words after the language that go', `1. a\n\n${NAMED}\n2. b\n`, `1. a\n\n${CODE}\n2. b\n`],
  ['new code with words after its language', '1. a\n\n2. b\n', `1. a\n\n${NAMED}\n2. b\n`],
  [
    'other words after the language, and other code',
    `1. a\n\n${NAMED}\n2. b\n`,
    '1. a\n\n   ```js [y.js]\n   x\n   z\n   ```\n\n2. b\n',
  ],
  [
    'code with words after its language that goes out of an item',
    `1. a\n\n${NAMED}\nEnd.\n`,
    '1. a\n\n```js [x.js]\nx\n```\n\nEnd.\n',
  ],
  [
    'code with words after its language that goes into an item',
    '1. a\n\n```js [x.js]\nx\n```\n\nEnd.\n',
    `1. a\n\n${NAMED}\nEnd.\n`,
  ],
  [
    'a new item after one with a tag, each with a tab before it',
    '- a\n\t- b <br>c\n\t- d\n',
    '- a\n\t- b <br>c\n\t- d\n\t- e\n',
  ],
  [
    'the last inner item before a heading that goes',
    '- a\n  1. b\n  2. c\n\n# H\n',
    '- a\n  1. b\n\n# H\n',
  ],
  ['the last item before a heading that goes', '- a\n  1. b\n- c\n\n# H\n', '- a\n  1. b\n\n# H\n'],
  ['each inner item before a heading that goes', '1. a\n   - b\n\n# H\n', '1. a\n\n# H\n'],
  ['a list after another that goes', '- a\n- b\n\n1. c\n\n# H\n', '- a\n- b\n\n# H\n'],
  ['text and a list after a list that go', '- a\n- b\n\nt\n\n1. c\n\n# H\n', '- a\n- b\n\n# H\n'],
  [
    'a word beside HTML with a space and a tab before it',
    '- a\n \t- b\n\n \t  <!-- x -->\n',
    '- a\n \t- b\n\n \t  <!-- y -->\n',
  ],
  [
    'a line of indented code beside other code',
    'x\n\n  ```js a="b"\n  a\n  ```\n\n  ```ts a="b"\n  b\n    c\n  ```\n',
    'x\n\n  ```js a="b"\n  a\n  ```\n\n  ```ts a="b"\n  d\n    c\n  ```\n',
  ],
  ['two lines of code by its indent', 'x\n\n    a\n      b\n', 'x\n\n    c\n      d\n'],
  ['text beside code with a star, twice', 'p `a, *, b` c `d, *` e\n', 'p `a, *, b` c `d, *` f\n'],
  ['code with two stars', 'p `a *b* c` d\n', 'p `e *b* c` d\n'],
  [
    'a cell under code with a star, twice',
    '| a | b |\n| --- | --- |\n| `*` | c |\n| `*` | d |\n',
    '| a | b |\n| --- | --- |\n| `*` | c |\n| `*` | e |\n',
  ],
  [
    'code in Markdown with a definition',
    '```md\nA [b] c\n\n\n# *d*\n\n[b]: https://a.b\n```\n',
    '```md\nA [b] e\n\n\n# *d*\n\n[b]: https://a.b\n```\n',
  ],
  ['new code with an indent', 'x\n', 'x\n\n  ```js\n  a\n    b\n  ```\n'],
  ['the last inner item of a file that goes', '- a\n  1. b\n  2. c\n', '- a\n  1. b\n'],
  [
    'a new item after one with a quote and a list in it',
    '- a\n\n  > q\n\n  - b\n- c\n',
    '- a\n\n  > q\n\n  - b\n- c\n- d\n',
  ],
  ['a new inner item', '- a\n  - b\n  - c\n', '- a\n  - b\n  - c\n  - d\n'],
  ['HTML that goes', '- a\n\n  <div>x</div>\n\n- b\n', '- a\n- b\n'],
  ['a rule that goes', '- a\n\n  ---\n\n- b\n', '- a\n- b\n'],
  ['an alert that goes', '- a\n\n  > [!NOTE]\n  > x\n\n- b\n', '- a\n- b\n'],
  ['bullets that become numbers', '- a\n\n  > q\n\n- b\n', '1. a\n\n   > q\n\n2. b\n'],
  ['numbers that become bullets', '1. a\n\n   > q\n\n2. b\n', '- a\n\n  > q\n\n- b\n'],
  [
    'numbers over bullets that become bullets',
    `1. a\n\n${CODE}\n2. b\n   - in\n`,
    '- a\n\n  ```js\n  x\n  ```\n\n- b\n  - in\n',
  ],
  ['numbers with inner bullets that become bullets', '1. a\n   - s\n2. b\n', '- a\n  - s\n- b\n'],
  [
    'numbers with a second paragraph that become bullets',
    '1. a\n\n   p\n\n2. b\n',
    '- a\n\n  p\n\n- b\n',
  ],
  [
    'two items that change places with their blocks',
    `1. a\n\n${CODE}\n   p\n\n2. b\n\n   > q\n\n3. c\n`,
    `1. b\n\n   > q\n\n2. a\n\n${CODE}\n   p\n\n3. c\n`,
  ],
  [
    'an item with a table that goes before another',
    `1. a\n\n${TABLE}\n2. b\n\n   text\n\n3. c\n`,
    '1. b\n\n   text\n\n2. c\n',
  ],
  [
    'a word beside italic text in an item with a picture',
    '- b *i* c ![p](q.png)\n\n- d\n',
    '- b *i* e ![p](q.png)\n\n- d\n',
  ],
  ['a new item with HTML', '- a\n- b\n', '- a\n- b\n- c <kbd>K</kbd>\n'],
];

describe.each(STYLES)('an edit of a list that holds blocks, in $style', ({ make }) => {
  describe.each(COMMANDS)('by $command', ({ run }) => {
    it.each(EDITS)('brings in %s', async (_, was, now) => {
      const { files, leftOut } = await run(await taken(make, was), { [FILE]: now });
      expect(leftOut).toEqual([]);
      expect(markdownMeaning(files[FILE]!)).toEqual(markdownMeaning(now));
    });
  });
});

/** Words that come or go at the end of a line of a list, with the next point on the line under it. */
const LINE_ENDS: [change: string, was: string, now: string][] = [
  ['a sentence after a number', '1. A b.\n2. C.\n', '1. A b. Then wait.\n2. C.\n'],
  ['a sentence after a number that goes', '1. A b. Then wait.\n2. C.\n', '1. A b.\n2. C.\n'],
  ['a word after a number', '1. a\n2. b\n3. c\n', '1. a\n2. b d\n3. c\n'],
  ['a sentence after a bullet', '- A b.\n- C.\n', '- A b. Then wait.\n- C.\n'],
  ['a sentence after code', '1. A `b`.\n2. C.\n', '1. A `b`. Then wait.\n2. C.\n'],
];

describe.each(COMMANDS)('words at the end of a point, by $command', ({ run }) => {
  it.each(LINE_ENDS)('keep %s on its line', async (_, was, now) => {
    const { files, leftOut } = await run(await taken(inOwnStyle, was), { [FILE]: now });
    expect(leftOut).toEqual([]);
    expect(files[FILE]).toBe(now);
  });
});

/** Files of which each block comes in, and which stay as they are at a second ingest. */
const FILES: [holds: string, text: string][] = [
  [
    'code in an inner item, then in its outer one',
    `- a\n  - b\n\n    \`\`\`js\n    x\n    \`\`\`\n\n  \`\`\`js\n  y\n  \`\`\`\n\n- c\n`,
  ],
  ['code in the last item, then after the list', `1. a\n\n${CODE}\n${OUTER_CODE}`],
  ['a quote in the last item, then after the list', '- a\n\n  > x\n\n> y\n'],
  ['two lists of numbers from 1 with a rule between', '1. a\n2. b\n\n---\n\n1. c\n2. d\n'],
  ['two lists of numbers from 1 with HTML between', '1. a\n2. b\n\n<br>\n\n1. c\n2. d\n'],
  [
    'two lists of numbers in an item, with text between',
    '- a\n\n  1. x\n  2. y\n\n  p\n\n  1. z\n\n- b\n',
  ],
  ['an item with HTML between two others', '- a\n- b <kbd>K</kbd>\n- c\n'],
  ['an inner item with HTML before another', '- a\n  - b <kbd>K</kbd>\n  - c\n- d\n'],
  [
    'tight items with code, text and inner tasks',
    '1. **Do**:\n   ```bash\n   i\n   ```\n   Then.\n2. **Next**\n   - [ ] t1\n     ```\n     c\n     ```\n   - [x] t2\n',
  ],
  ['a quote of three lines in an item', '- a\n\n  > one\n  > two\n  > three\n'],
  ['code with words after its language in an item', `1. a\n\n${NAMED}\n2. b\n`],
  [
    'an item with a title in its link, with a tab before it',
    '- a\n\t- [b](https://a.b "t")\n\t- d\n',
  ],
  ['a quote with an indent of its own', 'x\n\n   > q\n\ny\n'],
  [
    'code by its indent, after a list that holds text',
    '- a\n  - b\n\n  p\n\n- c\n\nText.\n\n    code\n',
  ],
];

describe.each(STYLES)('a file with blocks in lists, in $style', ({ make }) => {
  it.each(FILES)('keeps its meaning, and brings nothing in again: %s', async (_, text) => {
    const project = await taken(make, text);
    expect(markdownMeaning((await compiled(project))[FILE]!)).toEqual(markdownMeaning(text));
    const { leftOut, changedItems } = await again(project);
    expect({ leftOut, changedItems }).toEqual({ leftOut: [], changedItems: 0 });
  });
});

describe.each(STYLES)('a list of wrapped lines with code in it, in $style', ({ make }) => {
  const WRAPPED = `1. a\n   goes\n   on\n2. b\n   goes on\n3. c\n\n${CODE}\n4. d\n`;

  it('brings nothing in again', async () => {
    const { leftOut, changedItems } = await again(await taken(make, WRAPPED));
    expect({ leftOut, changedItems }).toEqual({ leftOut: [], changedItems: 0 });
  });

  it('takes a changed word in', async () => {
    const changed = { [FILE]: WRAPPED.replace('b', 'z') };
    const { files, leftOut } = await again(await taken(make, WRAPPED), changed);
    expect(leftOut).toEqual([]);
    expect(files[FILE]).toContain('z goes on');
  });
});

describe.each(STYLES)(
  'a list with bold links beside bold text with code, in $style',
  ({ make }) => {
    // The compile writes the marks around each link here, since the first line has them so.
    const LINKS =
      'Use **the `x` b** and **[a](https://a.b)** now.\n\n- a [**b**](https://a.b) c\n  - d\n- [**e**](https://a.c) f\n';

    it('takes a new inner item in between two links', async () => {
      const now = LINKS.replace('  - d\n', '  - d\n  - g\n');
      const { files, leftOut } = await again(await taken(make, LINKS), { [FILE]: now });
      expect(leftOut).toEqual([]);
      expect(markdownMeaning(files[FILE]!)).toEqual(markdownMeaning(now));
    });
  },
);

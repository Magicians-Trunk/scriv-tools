/** What to say of Markdown that has no place in a project. */

/** What to say of Markdown a project cannot hold, in the words of what it can. */
export const NO_PLACE =
  'It has no place in a project, which holds text, headings, lists, quotes and code.';

/** What to say of HTML in text, which the compile would write as words. */
export const NO_HTML =
  'HTML has no place in the text of a project. To bring the text in, take the HTML tags away.';

/** What to say of a block in a list item that no style of a project holds there. */
export const NOT_HELD =
  'A list item in a project holds words, code and quotes, so a table, a heading, a line or HTML in one has no place. To bring it in, put it before or after the list.';

/** Why a list item that starts with a block has no place: the mark of an item stands before its words. */
export const NOT_FIRST =
  'A list item in a project has its words first, and this one starts with another block. Give the item words before that block, or put the block before or after the list.';

/** What to say of a quote of more than one paragraph in a list item. */
export const LONG_QUOTE =
  'A quote in a list item of a project is one paragraph, so one of more paragraphs has no place there. To bring it in, make it one paragraph, or put it before or after the list.';

/** What to say of an alert that no style of the project writes as the file has it. */
export const NOT_AN_ALERT =
  'A project holds an alert of one paragraph, outside a list, in a paragraph style that writes its first line, such as Note. This alert has another form, or no style writes its kind. To bring it in, give it one paragraph and a kind that a style writes, or take its file in with item ingest.';

/** What to say of a quote that holds more than paragraphs. */
export const NOT_IN_QUOTE =
  'Only paragraphs have a place inside a quote. Put a list, a code block, a rule or a table before or after the quote.';

/** What to say of a table whose rows the compile would write in another place. */
export const NOT_AS_COMPILED =
  'The compile writes a table of one row under its alignment row, and a table of more rows with the alignment row under the first. To bring the table in, put its alignment row there.';

/** What to say of a footnote that another footnote's text refers to. */
export const NOTE_IN_NOTE = 'A footnote in a footnote has no place in a project.';

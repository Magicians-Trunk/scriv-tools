# Command reference

This part describes each command of scriv-tools. The groups and their order are the same as in `scriv-tools --help`, with the most used commands first. `scriv-tools <command> --help` shows the same options in the terminal, with examples. The [command line reference](https://grimspec.com/scriv-tools/reference/cli) gives them too, from the command definitions.

The synopses use these conventions:

* `PROJECT` - a project: the `.scriv` folder, or the `.scrivx` file in the `.scriv`. See [Concepts](concepts.md).
* `SELECTOR` - a selector. See [Selectors](concepts.md#selectors).
* `[ ]` - an optional argument.
* `a | b` - one of the two values.
* `...` - one or more of the argument.

All commands follow these rules:

* Each command exits with status 0 when it did all of its work. It exits with 1 when it failed, and the cause is on stderr.
* Each command can also exit with 2, 3 or 4. 2 is a command line that is not correct, and 3 is a project, file, item or other part of the project that is not there. 4 is a file that the system does not let the command use.
* The Exit status part of a command gives the causes that are special to that command.
* An option that the command does not have stops the command.
* An argument that is not correct stops the command before it writes.
* A command that acts on whole items stops with exit status 2 on a `heading:` or `text:` form in its selector. See [Selectors](concepts.md#selectors).
* A command that saves writes the paths of the files that it wrote to stdout. A command that prints an ID writes them to stderr.
* A command that saves takes `--dry-run`, `--json` and `--quiet`. `project new`, `project scrub` and `git setup` take only `--dry-run` and `--json`. See [Output](concepts.md#output).
* A command that deletes asks first, and takes `--yes` and `--no-input`. See [Questions in the terminal](concepts.md#questions-in-the-terminal).
* `scriv-tools --version` prints the version. A release also prints the commit that it came from.

See [Arguments, output and exit status](concepts.md#arguments-output-and-exit-status).


## Find and edit text

### scriv-tools item find

Lists the items that a selector names.

**Synopsis**

```
scriv-tools item find PROJECT SELECTOR [--json]
```

**Description**

`item find` prints one line for each item: its binder ID, binder path and title, with a tab between them. With a text form in the selector, it looks in the items and in all their subdocuments, and lists only the items whose text the text form names. A text form alone looks in the whole project.

**Options**

* `--json` - print the items as a JSON array. Each object has the fields `id`, `path` and `title`.

**Exit status**

2 when the selector is not correct, and 3 when it names nothing.

**Examples**

```
scriv-tools item find Notes.scriv 'path:Draft/Chapter 1' heading:Setup
scriv-tools item find Notes.scriv path:Draft --json
```

**See also**

[Selectors](concepts.md#selectors)

### scriv-tools item export

Writes the text of items to a Markdown file and a JSON file.

**Synopsis**

```
scriv-tools item export PROJECT SELECTOR -o PATH [--replace] [--dry-run] [--json] [--quiet] [--mapping FILE] [--format FORMAT] [--file-type TYPE] [--author NAME] [--author-first-name NAME] [--author-last-name NAME] [--language CODE] [--contents headings|pages] [--contents-links yes|no] [--pages-nesting binder|headings] [--pages-depth N] [--refuse-outside-files]
```

**Description**

`item export` writes the items that the selector names, with the items under them, to `PATH.md` and `PATH.json`. With a text form in the selector, it writes only the items whose text the text form names, as `item find` lists them. The Markdown file is for text, headings, lists, quotes and code. The JSON file holds the paragraphs of each item as typed data, for all other changes.

After the text of each item, both files hold its compiled text, which is read-only. In Markdown, the compiled text is a fenced block between the comments `<!-- compiled ID ... -->` and `<!-- end of compiled ID -->`. In JSON, it is the `compiled` field. For an item that the compile leaves out, the file says so. When the file holds only a part of an item, a mark says so, with the selector of the export. Each item also has a seal. The compile turns the code blocks setting off for a style with a fence, as for `project compile`. The compile warns of each missing image in the project, as `project compile` does.

**Options**

* `-o PATH`, `--output PATH` - the path of the two files, with or without `.md` or `.json` at its end. A path that ends in `/` is a folder, for files with the name of the project.
* `--replace` - replace the two files, also where one holds text that is not in the project. That text goes.
* `--dry-run` - write nothing, and print the path of each file that the command would write.
* `--json` - print the result as JSON.
* `-q`, `--quiet` - print no paths of files.
* `--mapping FILE` - a JSON file that names the styles for a quote, a code block, a code span, bold and italic, such as `{"quote":"Aside"}`. The keys are `quote`, `code`, `codeSpan`, `strong` and `emphasis`.
* `--format FORMAT` - the compile format for the compiled text.
* `--file-type TYPE` - the file type of the compiled text, as for `project compile`.
* `--author`, `--author-first-name`, `--author-last-name`, `--language`, `--contents`, `--contents-links`, `--pages-nesting`, `--pages-depth`, `--refuse-outside-files` - as for `project compile`.

**Exit status**

1 when a file at `PATH` holds text that is not in the project, and there is no `--replace`. The command then writes nothing.

2 when the selector is not correct, and 3 when it names nothing.

**Examples**

```
scriv-tools item export Notes.scriv 'path:Draft/Chapter 1' -o chapter-1
```

**See also**

[Edit text](tasks.md#edit-text), [Export files and the compiled text](concepts.md#export-files-and-the-compiled-text)

### scriv-tools item import

Writes a changed export file back into the items, and saves.

**Synopsis**

```
scriv-tools item import PROJECT SELECTOR FILE [--mapping FILE] [--refuse-outside-files] [--force] [--dry-run] [--json] [--quiet] [--remove-leftovers]
```

**Description**

`item import` reads the items again, then makes the changes in the file. It uses only the text of each item. It does not write an item whose compiled text changed, or an item that the file holds more than one time with an edit. Without `--force`, it does not write an item that changed in the project after the export, or an item with no seal. It saves the other items. When one change cannot go into the project, it writes nothing. A new picture comes in from the path of its file. See [Add a picture](tasks.md#add-a-picture).

**Options**

* `FILE` - the changed `.md` or `.json` file, or `-` to read the Markdown form from stdin. It comes last, after the text form of the selector.
* `--mapping FILE` - as for `item export`.
* `--refuse-outside-files` - stop on a new picture outside the project, and on a file of the project that is a link out of it. Without it, the command takes the picture, and names it on stderr.
* `--force` - write an item that has no seal, or that changed in the project after the export. The text in the file replaces that change. An item whose compiled text changed, or that the file holds more than one time with an edit, is still not written. When the file holds only a part of an item, `--force` does not change what the command writes.

**Exit status**

1 when `item import` did not write an item, or when it wrote nothing. For each item that it did not write, stderr gives the cause.

3 when the selector names nothing, or the file is not there.

**Examples**

```
scriv-tools item import Notes.scriv 'path:Draft/Chapter 1' chapter-1.md
```

**See also**

[Edit text](tasks.md#edit-text)

### scriv-tools item ingest

Puts a Markdown or MDX file, or a folder of them, under an item, and saves.

**Synopsis**

```
scriv-tools item ingest PROJECT SELECTOR PATH [--format FORMAT] [--file-type TYPE] [--mapping FILE] [--field FIELD_ID] [--list-mark -|*|+] [--number-mark .|)] [--list-indent marker|2|3|4] [--table-dashes COUNT|heading|columns] [--left-colons yes|no] [--dash-spaces yes|no] [--looks-around-code yes|no] [--reading ID=READING,...] [--side ID=SIDE,...] [--refuse-outside-files] [--dry-run] [--json] [--no-input] [--quiet] [--remove-leftovers]
```

**Description**

A file or folder finds its item by the binder ID in brackets at the end of its name, as in `Chapter [ID].md`, wherever the item is in the binder. A file changes only what is different in its item, and its name gives the item its title. A file with no ID becomes a new item under the selected item, and a folder with no ID becomes a folder. By the rules of a Source step, a folder whose files all go to items already makes no folder. After the save, `item ingest` renames each new file and folder to carry the ID of its item, and prints its new path. With `--dry-run`, it renames nothing. When one change cannot go into the project, `item ingest` saves nothing and renames nothing.

With the rules of a Source step, a file that moved since the last git commit goes to the items that keep its old path. The item of a folder whose files all moved to one folder takes the new path too. The command asks about a file that also has other text, and about files with the same bytes as another. See [Move a file and put it in again](tasks.md#move-a-file-and-put-it-in-again).

With those rules, `--dry-run` first prints each file with its section type and what gave it. That is a rule, by its ID and what it matches, or the layout. Where only the layout gives one and the project holds the item already, the line says that the item keeps its section type. A file whose sections differ takes a line for each section. Then it says whether the compile writes lists and tables as most of the files do, and gives the options that do. Then it lists the text that no rule matches, and the files that more than one section type fits. It lists each kind of change that the compile makes, with its count of files and an example. It says what the compile writes otherwise than the files. Last come the styles that the ingest adds to the format, and the files that the `ignore` setting leaves out. With `--json`, `classification` holds the same, with `keepsItsOwn` for a section whose item keeps its section type. `markdownStyle` holds the style of lists and tables of most `files`, and that of the `compile`. `changedKinds` holds each kind of change. `rawStyle` holds the style that the ingest adds for raw markup. `tagStyle` holds the one for HTML tags in a sentence. `moved` holds each file and folder that moved, with its old path and its items. `leftOut` holds each file and each change that does not come in, and `standing` holds what the command names that is no failure. `newItems` and `changedItems` hold the counts, and `titles` holds each title that changes. When a file cannot come in, `--dry-run` still prints the classes, then why, and fails.

**Options**

* `PATH` - the Markdown or MDX file, or the folder of them. It comes last.
* `--format FORMAT` - a compile format, as its name, file name or path. The default is the format of the last compile. The format classifies files only by the rules of a Source step, which only the `order` of a model gives, so it changes nothing here.
* `--file-type TYPE` - the file type that the compile writes for, as for `project compile`. It counts only where `--format` does.
* `--mapping FILE` - as for `item export`.
* `--field FIELD_ID` - the ID of a custom field that holds the path of each file and folder. `item ingest` finds the item of a file or folder with no ID in its name by this field. It records the path on a new item, and renames nothing.
* `--list-mark`, `--number-mark`, `--list-indent`, `--table-dashes`, `--left-colons`, `--dash-spaces`, `--looks-around-code` - as for `project compile`. The ingest compares the files with a compile in this style.
* `--reading ID=READING,...` - how each place that reads in two ways reads, with a comma between two of them. Give the option more than once for more of them. The command gives the ID of each such place. The readings are `item`, `text`, `list` and `style`. An ID that no place has stops the command, and so does one ID with two readings, or one in a file that the project compiles already.
* `--side ID=SIDE,...` - whose text each place takes that the project and a file both changed, with a comma between two of them. Give the option more than once for more of them. The sides are `project`, `file` and `both`, which puts the text of the file after that of the project. `all=SIDE` answers each place with no answer of its own. The command gives the ID of each such place where a record says what the file held before, as `grim-tools item ingest` does. With no record, no place has an ID. An ID that no place has stops the command, and so does one ID with two sides.
* `--refuse-outside-files` - stop on a new picture outside the project, and on a file of the project that is a link out of it. Without it, the command takes the picture, and names it on stderr.
* `--no-input` - ask nothing, also in a terminal. Each file that the command asks about stays out of the project, and the command exits with 1. Such a file can be a file that moved, with other text or with the same bytes as another. It can also be a file with a place that reads in two ways. Where the compile converts no links, two kinds of link of the project keep no other edit out, and the command names each. One that a file has as plain words beside a link of its own stays in the project. One whose words can be at more than one place goes out of it.

**Exit status**

1 when a file or a change to one does not come in, or when the folder has no Markdown file for the rules to classify. The command names each such file and change. 1 also when Ctrl+C stops the command at a question, and then it makes no change. The text of an item that the compile leaves out, and a file that the folder lacks, give 0 where no change stays out. 2 when git ignores the folder that the rules classify. 3 when the file or folder is not there.

**Examples**

```
scriv-tools item ingest Notes.scriv path:Draft chapters/
scriv-tools item ingest Notes.scriv path:Draft chapters/ --dry-run
```

## Change the binder

Each command on this page saves the project. Each takes one item, which a selector names, except `trash empty`. A selector that names more than one item stops the command with status 2.

### scriv-tools item add

Adds a text or a folder under an item, and prints its binder ID.

**Synopsis**

```
scriv-tools item add PROJECT SELECTOR [--title TITLE] [--folder | --plain | --template SELECTOR] [--index N] [--dry-run] [--json] [--quiet] [--remove-leftovers]
scriv-tools item add PROJECT --top [--title TITLE] [--folder | --plain | --template SELECTOR] [--dry-run] [--json] [--quiet] [--remove-leftovers]
```

**Description**

In a folder with a default template, a new text is a copy of the template, with the items under it. Other new items get the label and status that the project gives new items. The paths of the files that the command wrote go to stderr.

**Options**

* `--title TITLE` - the title of the item. Without it, a copy of a template keeps the title of the template.
* `--folder` - add a folder, not a text.
* `--plain` - add a plain text, also in a folder with a default template.
* `--template SELECTOR` - add a copy of this template in the Templates folder, with the items under it.
* `--index N` - the position among the items under the parent, from 0. The default is last.
* `--top` - add the item at the top of the binder, above the Draft folder. Give no selector.

**Exit status**

2 when the template is not in the Templates folder, or the project has no Templates folder. 3 when the selector of the template names nothing.

**Examples**

```
scriv-tools item add Notes.scriv path:Draft --title 'Chapter 2'
```

### scriv-tools item show

Makes an item the one that Scrivener opens the project on.

**Synopsis**

```
scriv-tools item show PROJECT SELECTOR [--dry-run] [--json] [--quiet]
```

**Description**

Scrivener then shows the item in the editor, and selects it in the binder. The command lists the files that it wrote.

### scriv-tools item move

Moves an item under a different item.

**Synopsis**

```
scriv-tools item move PROJECT SELECTOR --to SELECTOR [--index N] [--dry-run] [--json] [--quiet] [--remove-leftovers]
```

**Options**

* `--to SELECTOR` - the new parent. Necessary.
* `--index N` - the position under the new parent, from 0. The default is last.

**Examples**

```
scriv-tools item move Notes.scriv 'path:Draft/Chapter 2' --to path:Draft --index 0
```

### scriv-tools item trash

Moves an item to the Trash.

**Synopsis**

```
scriv-tools item trash PROJECT SELECTOR [--dry-run] [--json] [--quiet] [--remove-leftovers]
```

**Exit status**

1 when the item is already in the Trash.

### scriv-tools item delete

Deletes an item in the Trash, with the items under it, and lists the files that it removed.

**Synopsis**

```
scriv-tools item delete PROJECT SELECTOR [--dry-run] [--json] [--quiet] [--remove-leftovers] [--yes] [--no-input]
```

**Description**

`item delete` removes the files of each item, with its snapshots. When the index of an item's snapshots cannot be read, its snapshots stay, and the command warns. You cannot undo a delete, so it asks first. To agree without a question, add `--yes`. Without a yes, it changes nothing and exits with status 1.

**Exit status**

1 when the item is not in the Trash.

### scriv-tools trash empty

Deletes all the items in the Trash, and lists the files that it removed.

**Synopsis**

```
scriv-tools trash empty PROJECT [--dry-run] [--json] [--quiet] [--remove-leftovers] [--yes] [--no-input]
```

**Description**

`trash empty` removes the files of each item, with its snapshots. When the index of an item's snapshots cannot be read, its snapshots stay, and the command warns. You cannot undo a delete, so it asks first. To agree without a question, add `--yes`. Without a yes, it changes nothing and exits with status 1.

### scriv-tools item convert

Changes a text to a folder, or a folder to a text. It does what Convert to Folder and Convert to File do in Scrivener.

**Synopsis**

```
scriv-tools item convert PROJECT SELECTOR --to folder|text [--dry-run] [--json] [--quiet] [--remove-leftovers]
```

**Description**

Only the type of the item changes. Its text, synopsis, notes and the items under it stay.

**Options**

* `--to folder|text` - the new type. Necessary.

**Examples**

```
scriv-tools item convert Notes.scriv 'path:Draft/Chapter 2' --to folder
```

### scriv-tools item set

Changes the details of an item. Only the options given change.

**Synopsis**

```
scriv-tools item set PROJECT SELECTOR [--title TITLE] [--synopsis TEXT] [--notes TEXT] [--label NAME] [--status NAME] [--section NAME] [--compile yes|no] [--field FIELD_ID [--value VALUE]] [--templates-folder yes|no] [--default-template SELECTOR] [--dry-run] [--json] [--quiet] [--remove-leftovers]
```

**Options**

* `--title TITLE` - the title.
* `--synopsis TEXT` - the synopsis.
* `--notes TEXT` - the notes. The text replaces the notes.
* `--label NAME` - a label by name. `""` clears it.
* `--status NAME` - a status by name. `""` clears it.
* `--section NAME` - a section type by name. `""` gives the item the section type of its level in the binder.
* `--compile yes|no` - whether the compile includes the item.
* `--field FIELD_ID` - the ID of a custom field to set.
* `--value VALUE` - the value of that field. Without `--value`, the field becomes empty.
* `--templates-folder yes|no` - whether the item is the Templates folder of the project. The item must be a folder outside the Draft folder and the Trash.
* `--default-template SELECTOR` - the template in the Templates folder for new texts in this folder, or in this text with items under it. The folder can also be the Draft or Research folder. `""` makes new texts plain.

**Exit status**

1 when the custom field is not in the project. 2 when the item cannot be the Templates folder, or cannot take a default template. Also 2 when the project has no Templates folder, or the template is not in it. 3 when a label, status or section type is not in the project, or when the selector of the template names nothing.

**Examples**

```
scriv-tools item set Notes.scriv 'path:Draft/Chapter 2' --status Done --compile no
```

### scriv-tools item copy

Copies an item, with all the items under it, into a different project.

**Synopsis**

```
scriv-tools item copy PROJECT SELECTOR TARGET --to SELECTOR [--index N] [--dry-run] [--json] [--quiet] [--remove-leftovers] [--yes] [--no-input]
scriv-tools item copy PROJECT SELECTOR TARGET --replace SELECTOR [--dry-run] [--json] [--quiet] [--remove-leftovers] [--yes] [--no-input]
scriv-tools item copy PROJECT SELECTOR TARGET --new [--dry-run] [--json] [--quiet] [--yes] [--no-input]
```

**Description**

`item copy` saves the target, and does not change the source. It prints the binder ID of the copy. On stderr, it lists the files that it wrote and removed, and what it added or left out. Each item keeps its binder ID, unless the target uses it. Styles, section types, section layouts and custom fields that the target does not have come with the copy. For one that the target has with different formatting, the copy takes the name with a number in brackets, such as "Note (2)". With `--new`, it also names the first ten titles with other hashes, and counts the rest. `titlesRehashed` in the JSON has all of them.

**Options**

* `TARGET` - the project to copy into. It comes last. With `--new`, the `.scriv` folder to make.
* `--to SELECTOR` - the item in the target to put the copy under.
* `--index N` - the position under that item, from 0. The default is last.
* `--replace SELECTOR` - the item in the target that the copy replaces. The command deletes that item and the items under it. They do not go to the Trash, so the command asks first. To agree without a question, add `--yes`.
* `--new` - make the target as a new project, with the compile format and section types of the source. The copy goes in its Draft folder.

Give one of `--to`, `--replace` and `--new`.

**Exit status**

1 in these conditions. The command then writes nothing.

* The target has a custom field with the same title and a different type.
* A style, section type or layout needs a compile format that the target does not have.
* The source and the target are the same project.
* The item is the Draft, Research or Trash folder.

**Examples**

```
scriv-tools item copy Notes.scriv 'path:Draft/Chapter 2' Book.scriv --to path:Draft
```

**See also**

[Copy a section to another project](tasks.md#copy-a-section-to-another-project)


## Compile and read

### scriv-tools project compile

Compiles the Draft folder of a project with a compile format.

**Synopsis**

```
scriv-tools project compile PROJECT [-o PATH] [--format FORMAT] [--file-type TYPE] [--group GROUP] [--field FIELD_ID] [--one-file] [--suffix-files every|last] [--list-mark -|*|+] [--number-mark .|)] [--list-indent marker|2|3|4] [--table-dashes COUNT|heading|columns] [--left-colons yes|no] [--dash-spaces yes|no] [--looks-around-code yes|no] [--check] [--dry-run] [--json] [--quiet] [--quiet-placeholders] [--author NAME] [--author-first-name NAME] [--author-last-name NAME] [--language CODE] [--contents headings|pages] [--contents-links yes|no] [--pages-nesting binder|headings] [--pages-depth N] [--refuse-outside-files]
```

**Description**

`project compile` makes text from the Draft folder, or another compile group, as the MultiMarkdown compile of Scrivener does. It uses the choices of the compile panel and a compile format. Without `-o`, it writes the text to stdout. It writes images only with `-o`, next to the output file. It lists on stderr each placeholder that it leaves as written, as Scrivener leaves it. It warns of each image, and each text file that an include names, that it does not find, and names the file and the item. The code blocks setting of the format can name a style with a fence on a line of its own. The compile then turns that setting off for the run. It says so on stderr, and leaves the format and its file as they are. See [Code blocks and their languages](concepts.md#code-blocks-and-their-languages).

With `--group`, it compiles a compile group in place of the Draft folder: a container in the Draft folder, the items selected in the binder, or a collection. The project keeps the options of each kind of group, and the group that the compile panel showed last. Without `--group`, the command takes that group, and names it on stderr. It takes the Draft folder where the project keeps none. A compile with no document in it stops, and says what leaves the documents out.

With `--field`, it writes one file for each value of a custom field. Items with the same value share a file, at the path that the value gives under `-o`. A value that does not end in `.md` or `.mdx` is a folder, where each item has a file named after its title in kebab case. A link between items goes to the file of the item. The command lists each item with no value. Without `--field`, a project with a TargetFile custom field compiles to the files it names, and any other project compiles to one file. With `--one-file`, a project with a TargetFile custom field compiles to one file too.

With `--check`, it writes nothing. It compares the compile with the files that git has staged at `-o`.

**Options**

* `-o PATH`, `--output PATH` - the output file. A path that ends in `/` is a folder, for a file with the name of the project. The command makes each folder that is not there. `-` writes to stdout, for a compile of one file with no images. With `--field`, the folder for the files.
* `--format FORMAT` - the name, file name or path of a compile format. The default is the format that the project used last.
* `--file-type TYPE` - the file type that the compile writes its Markdown for: `mmd`, `mmd-latex`, `mmd-html`, `mmd-odt`, `mmd-odf`, `mmd-pdf`, `pandoc-docx`, `pandoc-docbook` or `pandoc-epub`. The default is `mmd` where the format has it, then the one type of the format, then the current type of the project.
* `--group GROUP` - the compile group: `draft`, `selection` for the items selected in the binder, `collection:<title>`, or a selector that names one container in the Draft folder. The default is the group that the project keeps, or the Draft folder where it keeps none.
* `--field FIELD_ID` - the ID of a custom field. Needs `-o` with a path. Without it, the project's TargetFile field, when it has one.
* `--one-file` - compile to one file, also in a project with a TargetFile custom field. Cannot go with `--field`.
* `--suffix-files every|last` - which files of a compile to many files end with the format's Document suffix. `every`, the default, ends each file with it. `last` ends only the last file in compile order.
* `--list-mark -|*|+` - the mark of a bulleted item. The default is `*`.
* `--number-mark .|)` - what stands after the number of a numbered item. The default is a full stop.
* `--list-indent marker|2|3|4` - how many spaces each level of a list goes in. `marker` goes in as far as the mark of the item above is wide, with its space. Each value also keeps the indent of an inner item in a list style. Without the option, a level goes in by four spaces, and such an item goes in by none.
* `--table-dashes COUNT|heading|columns` - how many dashes each cell has in the row under the heading of a table. `heading` makes each cell as wide as its heading. `columns` makes each as wide as its column, and pads every cell to that width. The default is 5.
* `--left-colons yes|no` - whether that row has a colon for a column that lines up on the left. The default is `yes`.
* `--dash-spaces yes|no` - whether a space stands on each side of the dashes. The default is `yes`.
* `--looks-around-code yes|no` - whether the marks of bold, italics and struck text go around the code in that text too. The default is `no`.
* `--check` - compare with the staged files, and write nothing. Needs `-o` with a path.
* `--dry-run` - write nothing, and print the path of each file that the compile would write. Needs `-o` with a path. Cannot go with `--check`.
* `--json` - print Write's output artifact: the full path of each file that the compile wrote, and each warning as an object. A warning has its message, and the ID, name and pane of the setting that it is about, where it is about one. Needs `-o` with a path. Cannot go with `--check`.
* `--quiet-placeholders` - do not list the placeholders that stay as written. The compile still warns of each missing image.
* `--author NAME` - your name, for `<$author>`, where the compile metadata names no author.
* `--author-first-name NAME` - your first name, for `<$forename>`, where the compile metadata has none.
* `--author-last-name NAME` - your last name, for `<$surname>`, where the compile metadata has none.
* `--language CODE` - the language and region of the dates, the times and the number words, such as `fr-FR`. The default follows `LANG`.
* `--contents headings|pages` - what each `<$toc>` lists: `headings`, the default, or `pages`.
* `--contents-links yes|no` - whether each entry of a `<$toc>` links to its heading or its file. The default is `yes`.
* `--pages-nesting binder|headings` - how a list of pages nests: `binder`, the default, as the first item of each page nests in the binder, or `headings`, by the level of each page's top heading, down to Contents Depth.
* `--pages-depth N` - with `--pages-nesting binder`, how many levels the list of pages takes in. It leaves out the pages further down. The default is every level.
* `--refuse-outside-files` - stop on an image or a text file outside the project that the text names. Also stop on a file of the project that is a link out of it. Without it, the compile takes the file, and names it on stderr.

**Exit status**

1 when the compile cannot run. 6 when `--check` finds a file that is different, or a file that git does not track, and each difference is on stderr.

2 when `--field`, a TargetFile field, `--check`, `--dry-run` or `--json` has no `-o` with a path. Also 2 when `--one-file` comes with `--field`, and when `--suffix-files` comes with a compile to one file. Also 2 when `--dry-run` or `--json` comes with `--check`. Also 2 when `--check` has an `-o` in no git repository. Also 2 when `--group` names an item that is not a container in the Draft folder, or `selection` in a project that saved no binder selection. Also 2 when `--pages-depth` is not a whole number from 1, or comes with `--pages-nesting headings`. Also 2 when `--suffix-files` is not `every` or `last`, and when the name of the output ends in the extension of another kind of document, such as `.docx`.

3 when `--group` names a collection that the project does not have. Also 3 when the project no longer has the group that it keeps, and the command has no `--group`.

3 when the project has no custom field with the ID that `--field` gives. The error lists the IDs of the fields that the project has.

**Examples**

```
scriv-tools project compile Notes.scriv -o Notes.md
scriv-tools project compile Notes.scriv --field targetfile -o . --check
```

**See also**

[Compile a project](tasks.md#compile-a-project), `scriv-tools item read`, `scriv-tools project choices`

### scriv-tools project uncompile

Reads the compiled files back into the project, and saves.

**Synopsis**

```
scriv-tools project uncompile PROJECT -o PATH [--format FORMAT] [--file-type TYPE] [--group GROUP] [--suffix-files every|last] [--list-mark -|*|+] [--number-mark .|)] [--list-indent marker|2|3|4] [--table-dashes COUNT|heading|columns] [--left-colons yes|no] [--dash-spaces yes|no] [--looks-around-code yes|no] [--fitting-style yes|no] [--author NAME] [--author-first-name NAME] [--author-last-name NAME] [--language CODE] [--contents headings|pages] [--contents-links yes|no] [--pages-nesting binder|headings] [--pages-depth N] [--refuse-outside-files] [--dry-run] [--json] [--yes] [--no-input] [--fix ID,...] [--side ID=SIDE,...] [--quiet] [--remove-leftovers]
```

**Description**

`project uncompile` compares each compiled file with the compile of the project as git last committed it. It prints a line for each change: its file, the part of the project that it belongs to, and where it maps. A change of several blocks, such as a new heading and its text, gives one line. A change to the definition of a footnote maps to the item that holds the footnote. The number in a footnote's marker is no change, since the compile numbers the footnotes again. A change to a line that the project writes in the metadata block maps to its row of the Metadata tab. Where the file holds no metadata block that can be told, no row changes, and a line says so. Windows line ends and a byte order mark are no change. A linked footnote stays a linked one, also where its marker moves. A footnote that moves between two items changes both or neither. So does a paragraph that moves between two items, or into a new document. A paragraph moves where both places have the same words. A paragraph that went and one that came may differ, but share most of their words, or a word that stands at no other place. They may be one move or two changes. Where only one of the two places maps back, the command shows both paragraphs and asks which it is, in a terminal only. For two changes, it makes the one that maps back. For one move, neither place changes, and that is the last answer, for an empty line and for Ctrl+D. A placeholder stays where a change leaves the words that it writes, and a change to those words cannot map back. A word that runs on from those words changes on its own, so `<$n>th` to `<$n>st` keeps the placeholder. A digit put beside a number, or a letter beside a word, touches the placeholder's words. Then it makes each change that maps back, and saves once. Where a heading changed in place with its text, and both fixes compile to the file, the command asks which fix to make, in a terminal only: the item renamed, the item replaced by a new document, or neither. Leave it, the last answer, is the answer to an empty line and to Ctrl+D. Ctrl+C at the question stops the command, which then changes nothing. A link to another compiled file comes back as a link to its item. The command asks where a link can go to more than one item. The question says why: the file holds more than one item, or only the capitals differ. A link can also go to a new file or a new heading of the same edit. A new file that holds a link with a title stays out, since a project has no place for the title. It asks the case of a new title that the layout writes in capitals or small letters. It asks the place of a new heading that the compile writes the same at more than one. The `newTitleCase` and `newHeadingPlace` settings of the Source step answer the last two. Where one setting with one known value keeps a change out, the command offers to set it. It offers this only where the project then compiles to the file. The command also asks which fix to make of each section that went whole, and which style a text takes, where more than one compiles to the file. With `--no-input`, with no terminal, or with `--dry-run`, it asks no question. A change with no `--fix` then cannot map back, and the command names each of its fixes with an ID. The change's line then says why, and names both paragraphs of a possible move. Before it writes new text over an item's text, it takes a snapshot of that text, titled "Pre-Uncompile Overwrite". A new Markdown file in the output folder comes in last in the Draft folder, with its path as its items' TargetFile. A new file that the `ignore` setting of the Source step matches stays out. A file that moved gives its items the TargetFile of its new path. The command finds the files that moved as the defaults of the Source step's `movedFiles` setting say. A warning names each new file that is too large to read for that. The items of a file that went move to the Trash. Where the project changed the same words, or the same row of the metadata, the project's words stay. A change that cannot map back stays out of the project, and its line says why, with the fix to choose where there is one. The one file of a compile to one file that went is such a change, and the project's items stay as they are. A change that the project already has is nothing to do, also before the project is committed. Before the command writes, it checks that the project, the compiled files and the last commit are as it read them. Where one changed, it names it and writes nothing. Where no change stays out, it then compares the compile of the project with the files, and names the first file and line that differ. Where a file differs only by the backslash before a star or an underscore, a line of its own says so. A dry run compares them too. It gives no warning of a missing image.

**Options**

* `-o PATH`, `--output PATH` - the compiled file, or the folder of a compile to many files, as `project compile` takes it. Necessary.
* `--format FORMAT`, `--file-type TYPE`, `--suffix-files every|last`, `--list-mark`, `--number-mark`, `--list-indent`, `--table-dashes`, `--left-colons`, `--dash-spaces`, `--looks-around-code`, `--author`, `--author-first-name`, `--author-last-name`, `--language`, `--contents`, `--contents-links`, `--pages-nesting`, `--pages-depth`, `--refuse-outside-files` - as for `project compile`.
* `--group GROUP` - the compile group that the files came from, as for `project compile`. The default is the group that the project kept at the last commit, or the Draft folder where it kept none. The command names the kept group on stderr. It stops on `selection`, since the project keeps only the last selection.
* `--fitting-style yes|no` - for this run, whether text that a style fits, which writes no text of its own, comes back in that style. The default is `yes`.
* `--dry-run` - change nothing, and print where each change maps.
* `--json` - print the report as JSON in the field `report`, beside the files of the save. The report's `settings` gives each setting that a picked fix changes, in words. Its `writtenOtherwise` names each file whose wrapped lines join the line before them. A heading changed in place whose item the fix replaces is a change of the new document, and the field `trashed` lists the item that goes to the Trash.
* `--yes` - move the pages of each compiled file that went to the Trash, with no question. It picks no fix.
* `--no-input` - ask nothing, also in a terminal. Where a file went and its pages would move to the Trash, the command then changes nothing and exits with 1, unless `--yes` agrees. Each change that the command asks about stays out of the project, unless `--fix` names its fix, and the command exits with 1. Such a change comes with the ID of each of its fixes. The command asks about a setting that keeps a change out, a section that went whole, a text that several styles fit, a heading that changed in place with its text, a paragraph that may have moved, a file with the same bytes as another that may have moved, words that a tool after the compile changed too, a link that can go to more than one item, a comment whose words moved to a place that is not sure, or a new heading whose place or title case the compile loses. Where the compile converts no links, two kinds of link of the project keep no other edit out, and the command names each. One that a file has as plain words beside a link of its own stays in the project. One whose words can be at more than one place goes out of it.
* `--fix ID,...` - make this fix of a change that waits for one. The command names each such change, and the ID of each of its fixes. An ID holds for one fix of one choice. It stops when the text that the fix acts on changes, in the project or in a file. It stops too when the fix would change other files. Where one setting keeps changes of several files out, its choice is for them all. Put a comma between two IDs, or give the option more than once. The command stops with exit status 2 at an ID that names no fix, and at two fixes of one change. It then changes nothing.
* `--side ID=SIDE,...` - whose text each place takes where a record can't tell which side changed since the last compile, with a comma between two of them. The sides and the IDs are those of [`scriv-tools item ingest`](#scriv-tools-item-ingest). `scriv-tools` keeps no record, so no place has an ID. `grim-tools project uncompile` names each such place, with its ID and both texts.

**Exit status**

5 when the project changed the same words as a file, with `--dry-run` too. A conflict comes first, so a run or a dry run with one exits with 5. 1 when a run with no conflict has a change that cannot map back, a new file that cannot come in, or a link of the project that a person has to check. `--dry-run` exits with 1 for such a link too. The command still makes the other changes. 1 also when Ctrl+C stops the command at a question, or when the project, a compiled file or the last commit changed since the command read it, and then it makes no change. 1 also when the project, with the changes in it, compiles to other text than the files, for a reason other than a change of the project or of a tool. 6 when `--dry-run` finds no conflict and no link to check, and a file with a change that the project does not have.

1 also when a compiled file went, and nobody agrees that its pages move to the Trash. The command then makes no change.

2 when the project is in no git repository. 2 also when the folder is not there, or holds none of the files that the project compiled to at the last commit. The command then makes no change. 3 when the repository has no commit, or the last commit holds no project there. Each error says how to commit the project.

**Examples**

```
scriv-tools project uncompile Notes.scriv -o Notes.md --dry-run
scriv-tools project uncompile Notes.scriv -o Notes.md
```

**See also**

[Bring changes to the compiled files back](tasks.md#bring-changes-to-the-compiled-files-back), `scriv-tools project compile`

### scriv-tools binder show

Prints the binder as JSON.

**Synopsis**

```
scriv-tools binder show PROJECT [--limit N] [--json]
```

**Description**

Each item in the output has its binder ID, type, title, and the items under it. The Templates folder of the project has `templatesFolder: true`. An item with a default template has `defaultTemplate`, the binder ID of that template. The output leaves out both when they are not set.

**Options**

* `--limit N` - print only the first N items, in binder order. An item comes before the items under it, and keeps only the items under it that the limit takes. On stderr, the command says how many items it left out.
* `--json` - print each error as JSON too. The output is always JSON.

**Exit status**

3 when the project is not there, and 1 when the command cannot read the project.

**Examples**

```
scriv-tools binder show Notes.scriv
```

### scriv-tools item read

Prints the text of one item, as the compile writes it, or its notes.

The compile turns the code blocks setting off for a style with a fence, as for `project compile`. It warns of each missing image that the item names.

**Synopsis**

```
scriv-tools item read PROJECT SELECTOR [--notes] [--format FORMAT] [--file-type TYPE] [--quiet-placeholders] [--author NAME] [--author-first-name NAME] [--author-last-name NAME] [--language CODE] [--contents headings|pages] [--contents-links yes|no] [--pages-nesting binder|headings] [--pages-depth N] [--refuse-outside-files]
```

**Description**

A `<$toc>` in the item lists its own headings. With `--contents pages`, it lists the pages of the file that holds the item, in the compile to the project's TargetFile field. In a project with no TargetFile field, or in an item that no file holds, a list of pages stops the command.

**Options**

* `SELECTOR` - the item, as a selector. The command reads the whole item, so the selector takes no text form.
* `--notes` - print the notes of the item, as plain text, one paragraph on each line.
* `--format`, `--file-type`, `--quiet-placeholders`, `--author`, `--author-first-name`, `--author-last-name`, `--language`, `--contents`, `--contents-links`, `--pages-nesting`, `--pages-depth`, `--refuse-outside-files` - as for `project compile`.

**Exit status**

2 when the selector is not correct, and 3 when it names nothing.

**Examples**

```
scriv-tools item read Notes.scriv 'path:Draft/Chapter 1'
```

`ITEM_ID` is the binder ID of an item.

### scriv-tools project choices

Prints or changes the choices of the compile panel.

**Synopsis**

```
scriv-tools project choices PROJECT [--set FILE] [--format FORMAT] [--file-type TYPE] [--dry-run] [--json] [--quiet] [--remove-leftovers]
```

**Description**

`project choices` prints, as JSON, the choices that the compile panel keeps for the project. The choices for all formats tell which items the compile includes, what it removes and converts, the metadata of the project, its replacements, and its table of contents. `tableOfContents` has `generate`, `depth` (Contents Depth, from 1 to 6), `title`, `flat` and `boldTopLevel`.

The front and back matter are choices for one format. `frontMatter` and `backMatter` each have the binder ID of a folder. `lockFrontMatter` and `lockBackMatter` tell whether the file type has a front matter and a back matter of its own. `--format` and `--file-type` name the format and the file type. When the project has no format to compile with, the command does not print these four.

With `--set`, it changes the choices from a JSON file of the same shape, and saves the project. The file can hold only a part of the choices. A choice that the file leaves out stays. `"filter": null` turns the filter off. `"frontMatter": null` and `"backMatter": null` take the folder off.

The project keeps no choice of scriv-tools' own.

Some projects have no contents settings or metadata settings, such as a project from the APA starter. A part that is not there stays out when the command writes the settings. A change to the contents settings first gives the project the contents settings of a new project. A change to metadata settings that the project does not have stops.

**Options**

* `--set FILE` - a JSON file with the choices to change.
* `--format FORMAT` - the format whose front and back matter the command prints and changes.
* `--file-type TYPE` - the file type whose front matter the command prints, changes and locks.

**Exit status**

2 when the file does not hold valid JSON. Also 2 when the file holds a value that the choices do not take, such as a scope other than `Included`, `Excluded` or `All`. Also 2 when the file holds a key that the choices do not have. The error names each such value and key, and the command changes nothing. 1 when the command cannot make a change, such as a front matter folder that is the Draft folder or is in the Trash. 3 when the project has no format of the name in `--format`.

**Examples**

```
scriv-tools project choices Notes.scriv --set choices.json
```

**See also**

[Change the choices of the compile panel](tasks.md#change-the-choices-of-the-compile-panel)


## Compile formats

`--format FORMAT` takes the name, file name or path of a compile format. Without it, a command uses the format that the project used last. The commands that act on the format itself take it as an argument, with no option. `format use`, `format copy` and `format delete` need it. `format set`, `format show` and `format export` use the last format without it. The commands that change a format change only the formats of the project, and save.

### scriv-tools format list

Lists the compile formats of the project, with the file of each one.

**Synopsis**

```
scriv-tools format list PROJECT [--json]
```

**Description**

scriv-tools looks only in the `Settings/Compile Formats` folder of the project.

The command prints one line for each format: the name and the file, with a tab between them. A format that shares its ID with another has a third column, `shares its ID`. The command then also says on stderr how to give those formats new IDs.

**Options**

* `--json` - print the formats as a JSON array. Each object has the fields `name`, `file` and `sharesId`. `sharesId` is true for a format that shares its ID with another.

**Examples**

```
scriv-tools format list Notes.scriv --json
```

### scriv-tools format show

Prints the design of a format as JSON.

**Synopsis**

```
scriv-tools format show PROJECT [FORMAT] [--json]
```

**Description**

`FORMAT` is the name, file name or path of the format. Without it, the command takes the format that the project used last.

The output also gives the file of the format, and the layout that the project gives each section type. Its `documentPrefix` and `documentSuffix` are the Document prefix and suffix of the format's Text Layout, empty for none (L&L manual 24.6, Text Layout). Scrivener gives a Document prefix only to a plain-text compile, so a MultiMarkdown compile writes none. Its `clashes` field lists each set of styles whose output starts with the same text, with that text. A reader of the output cannot tell those styles apart. Text that only starts the same way as a longer text is no clash, because a reader takes the longer text first.

### scriv-tools format use

Makes a format the one that the project compiles with.

A project keeps the last format of each file type. The command keeps the format under `--file-type`. Without it, that is `mmd` where the format has it, or the one type that the format has. A type other than `mmd` becomes the current one of the project. A compile with no options still uses the last format for `mmd`, where the project has one, and writes `mmd` where the format has it. The command then says which `--file-type` to give.

**Synopsis**

```
scriv-tools format use PROJECT FORMAT [--file-type TYPE] [--dry-run] [--json] [--quiet] [--remove-leftovers]
```

### scriv-tools format new

Makes a new format in the project.

**Synopsis**

```
scriv-tools format new PROJECT NAME [--dry-run] [--json] [--quiet] [--remove-leftovers]
```

**Description**

The format has eight section layouts to start with, and no section type has one of them. The format becomes the format that the project compiles with. A name that a format of the project already has stops the command.

**Examples**

```
scriv-tools format new Notes.scriv Site
```

### scriv-tools format copy

Copies a format into the project with a new name. The copy becomes the last format for the type that the original compiles to, as with `format use`. The command says so where a compile with no options uses another format, or where the copy has no type of Markdown.

**Synopsis**

```
scriv-tools format copy PROJECT FORMAT NAME [--mapping FILE] [--dry-run] [--json] [--quiet] [--remove-leftovers]
```

**Description**

The copy has the same choices as the format, and becomes the format that the project compiles with. The copy also gets a language style for each language style of the project. A copy whose Code Block has no fence for a language to follow gets none of these styles. The command then says why on stderr. When the code blocks setting of the copy names a style with a fence, the command turns that setting off and says so on stderr.

**Options**

* `--mapping FILE` - as for `item export`. The copy gets a style for each language of the code block style that the file names.

**Examples**

```
scriv-tools format copy Notes.scriv GitHub 'Notes Markdown'
```

### scriv-tools format delete

Deletes a format of the project, with its file. Another format of the same type becomes the last one. If there is none, the project keeps the last format of another type, or takes another format that has a type of Markdown. You cannot undo a delete, so the command asks first. To agree without a question, add `--yes`.

**Synopsis**

```
scriv-tools format delete PROJECT FORMAT [--dry-run] [--json] [--quiet] [--remove-leftovers] [--yes] [--no-input]
```

### scriv-tools format export

Writes a compile format of the project to a `.scrformat` file, for another project to import.

**Synopsis**

```
scriv-tools format export PROJECT [FORMAT] -o FILE [--replace] [--dry-run] [--json] [--quiet]
```

**Description**

The file holds the format as the project holds it. Without `FORMAT`, the command takes the format that the project used last. It prints the path of the file. It keeps a file that is already there, unless you add `--replace`. It refuses a file in the project's own `Settings/Compile Formats` folder.

**Exit status**

7 when the file is already there, and there is no `--replace`. The command then writes nothing.

**Examples**

```
scriv-tools format export Notes.scriv Site -o Site.scrformat
```

### scriv-tools format import

Imports `.scrformat` files into the compile formats of the project.

**Synopsis**

```
scriv-tools format import PROJECT FILE... [--name FILE=NAME]... [--dry-run] [--json] [--quiet] [--remove-leftovers]
```

**Description**

Each format takes a new ID. It keeps its own name, unless `--name` gives it another. The project can't take a name that it already has, in any capitals. A name that two files of the import take counts as taken too. The command checks every file before it writes any. A taken name, a blank name, a file that is no compile format, a `--name` for no file of the import, or two names for one file refuse the whole import. The error has a line for each, and the project stays as it was.

When the code blocks setting of a format names a style with a fence, the command turns that setting off and says so on stderr. Each format also gets a language style for each language style of the project. A format whose Code Block has no fence for a language to follow gets none of these styles. The command then says why on stderr.

**Options**

* `--name FILE=NAME` - the name of one file's format in the project. FILE is the path of the file, as the command line gives it or in full. Give it once for each file to rename. With one file, `--name NAME` is enough.

**Examples**

```
scriv-tools format import Essay.scriv Site.scrformat --name 'Site 2'
```

This imports Site.scrformat as Site 2.

```
scriv-tools format import Essay.scriv Site.scrformat Print.scrformat --name 'Print.scrformat=Print 2'
```

This imports both files, with the format of Print.scrformat as Print 2.

### scriv-tools format fix-ids

Gives each compile format of the project that shares its ID with another a new ID.

**Synopsis**

```
scriv-tools format fix-ids PROJECT [--dry-run] [--json] [--quiet] [--remove-leftovers]
```

**Description**

Every format of a shared ID gets a new ID, and none keeps the old one. The project's choices for the old ID go, so the section types of those formats have no layouts. The command says so on stderr. Give them again with `format assign`. When the project last used the old ID, it now uses the first of those formats in `format list`, under its new ID, and the command says so on stderr. With no formats that share an ID, the command writes nothing, and says so.

**Examples**

```
scriv-tools format fix-ids Notes.scriv
```

### scriv-tools format set

Changes the settings of a format. Only the options given change.

**Synopsis**

```
scriv-tools format set PROJECT [FORMAT] [--name NAME] [--project-metadata yes|no] [--key KEY [--value VALUE]] [--paragraph-spacing yes|no] [--pandoc yes|no] [--closing-hashes yes|no] [--block-quote STYLE] [--code-block STYLE] [--code-span STYLE] [--caption STYLE] [--design FILE] [--dry-run] [--json] [--quiet] [--remove-leftovers]
```

**Options**

* `--name NAME` - the name of the format.
* `--project-metadata yes|no` - whether the format has a place for the metadata of the project. With `no`, a compile writes none of the metadata of the project.
* `--key KEY` - a metadata key of the format.
* `--value VALUE` - the value of that key. Without `--value`, the command removes the key.
* `--paragraph-spacing yes|no` - whether Convert to plain text changes paragraph spacing into empty lines.
* `--pandoc yes|no` - whether the format writes Pandoc syntax, not MultiMarkdown syntax. Pandoc syntax writes a link to a heading as a link to its anchor, `[text](#anchor)`.
* `--closing-hashes yes|no` - whether a title ends with the hashes that start it.
* `--block-quote STYLE` - the style of the format for block quotes, which starts each line with `>` and a space. `""` gives none.
* `--code-block STYLE` - the style of the format for code blocks, which starts each line with a tab. `""` gives none. When the style has a code fence, the command turns the setting off and says why on stderr.
* `--code-span STYLE` - the style of the format for code spans, which puts backticks around its text. `""` gives none.
* `--caption STYLE` - the style of the format for captions. `""` gives none.
* `--design FILE` - a JSON file with a design as `format show` prints it, or a part of one. Use it for the parts of the design that no option names. Its `documentPrefix` and `documentSuffix` are the Document prefix and suffix of the format's Text Layout (L&L manual 24.6, Text Layout). An empty one takes it away. Its `countAllText`, `countNotes` and `countFootnotes` are Include all text, Only include: Notes and Count footnotes of the Statistics pane, each true or false (L&L manual 24.16, Statistics). In a format with no Statistics settings, the first one that is true adds them. The other Statistics settings are then off, so only that setting changes the counts. `countMainText`, `excludeFrontMatter` and `excludeBackMatter` are Only include: Main text, Exclude front matter and Exclude back matter. A design has no other setting of the pane. Its `plainTextConversion` is Convert to plain text, as `Off`, `Para`, `Spacing+Indents` or `Script+Margin`. `outlineIndent` and `outlineIndentPoints` are Add indent per outline level and its indent, in points (L&L manual 24.13, Transformations). The compile stops on `Spacing+Indents`, on `Script+Margin` and on `outlineIndent`. `useCommentFormat` and `commentTemplate` are Use format for comments and its text. With `useCommentFormat` true and no text, the format takes Scrivener's own text. `latexDocumentClass` is the document class of the LaTeX Options, one of `None`, `Article`, `Manuscript`, `Memoir`, `Tufte Book` or `Custom`. With `None`, the format adds no class, and the metadata has full control (L&L manual 24.12, LaTeX Options). It is empty where the file names no class, and a change never empties it. `latexHeader`, `latexBeginDocument` and `latexFooter` are the texts of a `Custom` class. `postProcess` is Post-process on command-line, which the compile skips. A layout takes `pagePadding`, the empty lines at the top of a page. A style takes `bold`, `italic` and `headerLevel`. A value in the file that a design does not take stops the command with exit status 2. Examples are text in place of true or false, an unknown letter case, and a key that a design does not have. The error names each such value and key, and the command changes nothing. A text with a character that no XML file can hold, such as U+0007, stops the command too, and the error gives the character's code.

**Examples**

```
scriv-tools format set Notes.scriv 'Notes Markdown' --pandoc yes
```

### scriv-tools format metadata

Changes the metadata of the project, as the Metadata tab of the compile panel does.

**Synopsis**

```
scriv-tools format metadata PROJECT [--clear] [--key KEY [--value VALUE]] [--dry-run] [--json] [--quiet] [--remove-leftovers] [--yes] [--no-input]
```

**Description**

A compile writes this metadata where its format has a place for it.

**Options**

* `--key KEY` - a metadata key of the project.
* `--value VALUE` - the value of that key. Without `--value`, the command removes the key.
* `--clear` - remove all the keys first. The command asks before it does so, where the project has a key.

### scriv-tools format layout

Prints, adds, copies, changes or removes a section layout of a format. Only the options given change.

**Synopsis**

```
scriv-tools format layout PROJECT LAYOUT [--format FORMAT] [--add | --copy NAME | --remove] [--name NAME] [--title yes|no] [--metadata yes|no] [--synopsis yes|no] [--text yes|no] [--notes yes|no] [--title-prefix TEXT] [--title-suffix TEXT] [--title-case CASE] [--prefix-case CASE] [--suffix-case CASE] [--title-style STYLE] [--prefix-style STYLE] [--suffix-style STYLE] [--text-style STYLE] [--run-in yes|no] [--hashes N|level] [--prefix-inside-hashes yes|no] [--suffix-inside-hashes yes|no] [--override-formatting yes|no] [--space-before TWIPS] [--space-after TWIPS] [--yes] [--no-input] [--dry-run] [--json] [--quiet] [--remove-leftovers]
```

**Description**

With no change, the command prints the layout as JSON. Its `styles` has the name of the style of each part that the layout formats. A part with no style has an empty object.

`--add` makes a layout with a title and the text, and the plain formatting samples of Scrivener. `--copy` copies the layout, and changes the copy. `--remove` removes the layout, unless a section type uses it.

**Options**

* `LAYOUT` - the name of the layout.
* `--add` - add a layout with this name.
* `--copy NAME` - copy the layout to a new layout with this name, and change the copy.
* `--remove` - remove the layout.
* `--name NAME` - the new name of the layout.
* `--title`, `--metadata`, `--synopsis`, `--text`, `--notes` `yes|no` - whether the layout includes the title, metadata, synopsis, text or notes of the item.
* `--title-prefix TEXT` - the text before a title.
* `--title-suffix TEXT` - the text after a title.
* `--title-case CASE`, `--prefix-case CASE`, `--suffix-case CASE` - the letters of the title, prefix or suffix: `Normal`, `Uppercase`, `SmallCaps` or `Lowercase`.
* `--title-style STYLE`, `--prefix-style STYLE`, `--suffix-style STYLE`, `--text-style STYLE` - the paragraph style of the title, its prefix, its suffix or the text, by its name in the format. `""` takes the style off. The compile uses the style of the text with Override text and notes formatting on.
* `--run-in yes|no` - whether the title runs into the text after it.
* `--hashes N|level` - how many hashes start a title: a number, 0 for none, or `level` for one hash for each level of the item.
* `--prefix-inside-hashes yes|no` - whether the prefix of a title goes inside its hashes.
* `--suffix-inside-hashes yes|no` - whether the suffix of a title goes inside its hashes.
* `--override-formatting yes|no` - whether text in no style gets the text formatting of the layout (Override text and notes formatting).
* `--space-before TWIPS` - the space before each paragraph in the text formatting of the layout, in twips (20 twips are one point). 0 gives none.
* `--space-after TWIPS` - the space after each paragraph, in twips. 0 gives none.

**Examples**

```
scriv-tools format layout Notes.scriv 'Folder Title' --copy 'Chapter Title' --title-prefix 'Chapter '
```

### scriv-tools format assign

Gives a section type a layout of a format.

**Synopsis**

```
scriv-tools format assign PROJECT TYPE LAYOUT [--format FORMAT] [--dry-run] [--json] [--quiet] [--remove-leftovers]
```

**Description**

`As-Is` as the layout writes the text of the item with nothing added. When the format has a layout of its own with that name, the section type gets that layout. The command also makes the format the one that the project compiles with.

**Examples**

```
scriv-tools format assign Notes.scriv Heading 'Chapter Title'
```

### scriv-tools format style

Adds, changes or removes a style of a format. Only the options given change.

**Synopsis**

```
scriv-tools format style PROJECT STYLE [--format FORMAT] [--add Para|Char|Para+Char | --remove] [--prefix TEXT] [--suffix TEXT] [--line-prefix TEXT] [--line-suffix TEXT] [--delete-text yes|no] [--raw-markup yes|no] [--space-before TWIPS] [--space-after TWIPS] [--yes] [--no-input] [--dry-run] [--json] [--quiet] [--remove-leftovers]
```

**Description**

The style of a format tells what a compile writes around text in the project style of the same name.

When a change gives the style for code blocks a code fence, the command turns that setting of the format off and says why on stderr. The setting puts a tab before each line, which turns a fence into code.

A change to the Code Block style gives the format a language style for each language style of the project. When the Code Block has no fence for a language to follow, the command says why on stderr. A new fence for the Code Block style goes to each language style of the format too.

**Options**

* `STYLE` - the name of the style.
* `--add Para|Char|Para+Char` - add the style first, with this type. The command also adds it to the project, if the project has no style with that name. The new style starts with the formatting of the project style with that name.
* `--remove` - remove the style from the format.
* `--prefix TEXT` - the text before a run of text in the style.
* `--suffix TEXT` - the text after a run of text in the style.
* `--line-prefix TEXT` - the text at the start of each line in the style.
* `--line-suffix TEXT` - the text at the end of each line in the style.
* `--delete-text yes|no` - whether a compile leaves out the text in the style.
* `--raw-markup yes|no` - whether the text in the style is markup that the compile writes as typed.
* `--space-before TWIPS`, `--space-after TWIPS` - the space before and after each paragraph in the formatting of the style, in twips. 0 gives none.

**Examples**

```
scriv-tools format style Notes.scriv Aside --format 'Notes Markdown' --add Para --prefix '> '
```

**See also**

[Change a compile format](tasks.md#change-a-compile-format)


## The project's lists

Each command on this page, except `project lists`, changes a list of the project and saves. `--index` gives a position in the list as `project lists` shows it, from 0.

### scriv-tools project lists

Prints the section types, labels, statuses, custom fields and styles of a project as JSON.

**Synopsis**

```
scriv-tools project lists PROJECT [--json]
```

**Description**

The output also tells how many items use each label, status, field and list choice.

### scriv-tools section-type add

Adds a section type, as the Section Types pane of Project Settings does.

**Synopsis**

```
scriv-tools section-type add PROJECT NAME [--index N] [--dry-run] [--json] [--quiet] [--remove-leftovers]
```

**Description**

When the project has the section type already as you ask, the command changes nothing, and exits with status 0. When it has the section type with a different position, the command changes nothing, says what differs, and exits with status 7. See [Run a command again](concepts.md#run-a-command-again).

**Options**

* `NAME` - the name of the section type.
* `--index N` - its position in the list, as `project lists` prints it, from 0. The default is last.

### scriv-tools section-type set

Renames a section type, or moves it in the list.

**Synopsis**

```
scriv-tools section-type set PROJECT TYPE [--name NAME] [--index N] [--dry-run] [--json] [--quiet] [--remove-leftovers]
```

**Options**

* `TYPE` - the name of the section type.
* `--name NAME` - its new name.
* `--index N` - its new position in the list, as `project lists` prints it, from 0. The default is its current position.

### scriv-tools section-type remove

Removes a section type.

**Synopsis**

```
scriv-tools section-type remove PROJECT TYPE [--yes] [--no-input] [--dry-run] [--json] [--quiet] [--remove-leftovers]
```

**Description**

The command also takes the section type out of each format's choice of layouts. The items that had it by hand get their type from the binder structure again. A level row that had it keeps its place, so no level moves, and takes the first section type of the list.

### scriv-tools section-type level

Gives a level of the binder a section type.

**Synopsis**

```
scriv-tools section-type level PROJECT folders|groups|files LEVEL [TYPE] [--add | --remove] [--dry-run] [--json] [--quiet] [--remove-leftovers]
```

**Description**

The binder gives a section type to folders, groups and files by level. A group is a text with items under it. Level 0 is the first row. The last row applies to each deeper level.

**Options**

* `folders|groups|files` - the kind of item.
* `LEVEL` - the level, from 0.
* `TYPE` - the name of the section type.
* `--add` - add a level under this level. The new level gets the type of this level, or `TYPE` when the command names one.
* `--remove` - remove this level. The levels under it move up.

**Exit status**

2 when `--remove` comes with `--add`, or with `TYPE`. Also 2 when the command line gives none of `TYPE`, `--add` and `--remove`. The error names each, and the command changes nothing.

**Examples**

```
scriv-tools section-type level Notes.scriv folders 0 Heading
```

### scriv-tools label add

Adds a label, as the Label List pane of Project Settings does.

**Synopsis**

```
scriv-tools label add PROJECT NAME [--index N] [--dry-run] [--json] [--quiet] [--remove-leftovers]
```

**Description**

When the project has the label already as you ask, the command changes nothing, and exits with status 0. When it has the label with a different position, the command changes nothing, says what differs, and exits with status 7. See [Run a command again](concepts.md#run-a-command-again).

**Options**

* `NAME` - the name of the label.
* `--index N` - its position in the list, as `project lists` prints it, from 0. The default is last.

### scriv-tools label set

Renames a label, moves it in the list, or makes it the label of new items.

**Synopsis**

```
scriv-tools label set PROJECT ENTRY [--name NAME] [--index N] [--color COLOR] [--default] [--dry-run] [--json] [--quiet] [--remove-leftovers]
```

**Description**

The entry for no label can also get a new name, and become the default again.

**Options**

* `ENTRY` - the name of the label.
* `--name NAME` - its new name.
* `--index N` - its new position in the list, as `project lists` prints it, from 0. The default is its current position.
* `--color COLOR` - its colour: red, green and blue, each from 0 to 1, such as `1,0.5,0`. The entry for no label has no colour.
* `--default` - make it the label that new items get.

### scriv-tools label remove

Removes a label. The items that had it have no label.

**Synopsis**

```
scriv-tools label remove PROJECT ENTRY [--yes] [--no-input] [--dry-run] [--json] [--quiet] [--remove-leftovers]
```

### scriv-tools label title

Changes the title of the label list.

**Synopsis**

```
scriv-tools label title PROJECT TITLE [--dry-run] [--json] [--quiet] [--remove-leftovers]
```

### scriv-tools status add

Adds a status, as the Status List pane of Project Settings does.

**Synopsis**

```
scriv-tools status add PROJECT NAME [--index N] [--dry-run] [--json] [--quiet] [--remove-leftovers]
```

**Description**

When the project has the status already as you ask, the command changes nothing, and exits with status 0. When it has the status with a different position, the command changes nothing, says what differs, and exits with status 7. See [Run a command again](concepts.md#run-a-command-again).

**Options**

* `NAME` - the name of the status.
* `--index N` - its position in the list, as `project lists` prints it, from 0. The default is last.

### scriv-tools status set

Renames a status, moves it in the list, or makes it the status of new items.

**Synopsis**

```
scriv-tools status set PROJECT ENTRY [--name NAME] [--index N] [--default] [--dry-run] [--json] [--quiet] [--remove-leftovers]
```

**Description**

The entry for no status can also get a new name, and become the default again.

**Options**

* `ENTRY` - the name of the status.
* `--name NAME` - its new name.
* `--index N` - its new position in the list, as `project lists` prints it, from 0. The default is its current position.
* `--default` - make it the status that new items get.

### scriv-tools status remove

Removes a status. The items that had it have no status.

**Synopsis**

```
scriv-tools status remove PROJECT ENTRY [--yes] [--no-input] [--dry-run] [--json] [--quiet] [--remove-leftovers]
```

### scriv-tools status title

Changes the title of the status list.

**Synopsis**

```
scriv-tools status title PROJECT TITLE [--dry-run] [--json] [--quiet] [--remove-leftovers]
```

### scriv-tools field add

Adds a custom field, as the Custom Metadata pane of Project Settings does, and prints its ID.

**Synopsis**

```
scriv-tools field add PROJECT TITLE [--type Text|Checkbox|List|Date] [--index N] [--dry-run] [--json] [--quiet] [--remove-leftovers]
```

**Description**

When the project has the custom field already as you ask, the command changes nothing, and exits with status 0. When it has the custom field with a different title, type or position, the command changes nothing, says what differs, and exits with status 7. See [Run a command again](concepts.md#run-a-command-again). A title that differs only in case is a different title. The command prints the ID of the field, also when the field was there.

**Options**

* `TITLE` - the title of the field.
* `--type` - the type of the field. The default is `Text`.
* `--index N` - its position in the list, as `project lists` prints it, from 0. The default is last.

**Examples**

```
scriv-tools field add Notes.scriv Source --type List
```

### scriv-tools field set

Changes a custom field. Only the options given change.

**Synopsis**

```
scriv-tools field set PROJECT FIELD [--title TITLE] [--type Text|Checkbox|List|Date] [--index N] [--wrap yes|no] [--color COLOR] [--checked yes|no] [--none TEXT] [--ignore-time-zone yes|no] [--date-format Short|Medium|Long|Full|Short+Time|Medium+Time|Long+Time|Full+Time|TimeOnly|Custom] [--custom-format PATTERN] [--yes] [--no-input] [--dry-run] [--json] [--quiet] [--remove-leftovers]
```

**Description**

The values of the field stay with a new title. A new type clears the values, and the settings of the old type.

**Options**

* `FIELD` - the ID of the field.
* `--title TITLE` - the title.
* `--type` - the type.
* `--index N` - its new position in the list, as `project lists` prints it, from 0. The default is its current position.
* `--wrap yes|no` - whether a Text field wraps its text.
* `--color COLOR` - the colour of the text of a Text field, such as `1,0.5,0`. `""` gives no colour.
* `--checked yes|no` - whether a Checkbox field is ticked on items that never had a value.
* `--none TEXT` - what a List field shows for an item with no choice.
* `--ignore-time-zone yes|no` - whether a Date field records new dates with no time zone.
* `--date-format Short|Medium|Long|Full|Short+Time|Medium+Time|Long+Time|Full+Time|TimeOnly|Custom` - the format of a Date field's dates. `Short` to `Full` are the date formats of the computer. `Short+Time` to `Full+Time` add the time. `TimeOnly` is the time alone. `Custom` takes the custom format.
* `--custom-format PATTERN` - the custom format of a Date field, a date pattern such as `yyyy-MM-dd`, which the format Custom uses.

### scriv-tools field remove

Removes a custom field, and its value from each item.

**Synopsis**

```
scriv-tools field remove PROJECT FIELD [--yes] [--no-input] [--dry-run] [--json] [--quiet] [--remove-leftovers]
```

### scriv-tools field choice

Adds, changes or removes a choice of a List field.

**Synopsis**

```
scriv-tools field choice PROJECT FIELD CHOICE [--add | --remove] [--name NAME] [--index N] [--yes] [--no-input] [--dry-run] [--json] [--quiet] [--remove-leftovers]
```

**Description**

The command clears a removed choice from the items that had it. A renamed choice keeps its items. With `--add`: when the project has the choice already as you ask, the command changes nothing, and exits with status 0. When it has the choice with a different position, the command changes nothing, says what differs, and exits with status 7. See [Run a command again](concepts.md#run-a-command-again).

**Options**

* `FIELD` - the ID of the field.
* `CHOICE` - the name of the choice.
* `--add` - add a choice with this name.
* `--remove` - remove the choice.
* `--name NAME` - its new name.
* `--index N` - its position in the list, as `project lists` prints it, from 0. The default is last for a new choice, and the current position for a choice that exists.

**Exit status**

2 when `--add` comes with `--remove` or `--name`. Also 2 when `--remove` comes with `--name` or `--index`. The error names each such option, and the command changes nothing.

**Examples**

```
scriv-tools field choice Notes.scriv FIELD Interview --add
```

`FIELD` is the ID that `field add` printed.

### scriv-tools style add

Adds a style to the stylesheet, as the Styles panel does.

**Synopsis**

```
scriv-tools style add PROJECT STYLE [--type Para|Char|Para+Char] [--dry-run] [--json] [--quiet] [--remove-leftovers]
```

**Description**

The new style has no formatting until Scrivener gives it a look. Without `--type`, a style with the name that the project gives a heading, block quote, code block or code span becomes that kind of style. A style for code in a language, such as `Code Block ts`, takes the type of the Code Block style, and takes itself as its next style. When the project has the style already as you ask, the command changes nothing, and exits with status 0. When it has the style with a different type, the command changes nothing, says what differs, and exits with status 7. See [Run a command again](concepts.md#run-a-command-again).

**Options**

* `STYLE` - the name of the style.
* `--type Para|Char|Para+Char` - the type of the style. Necessary, unless the name gives the type.

**Exit status**

1 when the command has no `--type`, and the name gives no type.

### scriv-tools style set

Changes the name, keyboard shortcut, highlight box or next style of a style.

**Synopsis**

```
scriv-tools style set PROJECT STYLE [--name NAME] [--next STYLE] [--shortcut DIGIT] [--box COLOR] [--dry-run] [--json] [--quiet] [--remove-leftovers]
```

**Options**

* `--name NAME` - its new name. The text in the style stays in it.
* `--next STYLE` - the paragraph style of the next paragraph, by name. It can be the same style. `""` gives none.
* `--shortcut DIGIT` - the digit of its keyboard shortcut. A style that had that digit loses it. `""` gives no shortcut.
* `--box COLOR` - the colour of the highlight box around its text, such as `1,0.5,0`. `""` gives no box.

**Exit status**

2 when `--shortcut` is not one digit or `""`. The command then changes nothing.

### scriv-tools style remove

Deletes a style.

**Synopsis**

```
scriv-tools style remove PROJECT STYLE [--yes] [--no-input] [--dry-run] [--json] [--quiet] [--remove-leftovers]
```

**Description**

The text in the style keeps its formatting. Each document that lists the style, but does not use it, then lists only the styles that it uses. If a different style names this style as its next style, the command fails.

STYLE can also be `id:` and the ID of a style. If the stylesheet has no style with that ID, the command takes the ID out of each document that lists it, but does not use it. If no list changes, the command fails.

**See also**

[Change the lists and styles](tasks.md#change-the-lists-and-styles)


## Snapshots and other files

### scriv-tools project files

Prints the other files of a project as typed JSON.

**Synopsis**

```
scriv-tools project files PROJECT [--json]
```

**Description**

The output has the version of the file format, the items last opened, the checksums and the search index. It also has the window state, the preferences, the favourites, the custom icons and the files that iOS keeps. It leaves out a file that the project does not have.

**Examples**

```
scriv-tools project files Notes.scriv
```

### scriv-tools snapshot list

Lists the snapshots of an item: the date and the title of each, with a tab between them. With `--json`, it prints them as JSON.

**Synopsis**

```
scriv-tools snapshot list PROJECT SELECTOR [--json]
```

**Examples**

```
scriv-tools snapshot list Notes.scriv 'path:Draft/Chapter 1'
```

### scriv-tools snapshot take

Takes a snapshot of the text of an item, and prints the date of the snapshot.

**Synopsis**

```
scriv-tools snapshot take PROJECT SELECTOR TITLE [--dry-run] [--json] [--quiet]
```

**Options**

* `TITLE` - the title of the snapshot. It comes last.
* `--dry-run` - write nothing, and print the path of each file that the command would write.
* `--json` - print the result as JSON. Its `snapshot` field has the title and the date of the snapshot.
* `-q`, `--quiet` - print no paths of files.

**Exit status**

1 when the item has no text. A snapshot keeps only the text of an item, so the command takes none.

**Examples**

```
scriv-tools snapshot take Notes.scriv 'path:Draft/Chapter 1' 'Before the edit'
```

### scriv-tools snapshot read

Prints the RTF of one snapshot of an item.

**Synopsis**

```
scriv-tools snapshot read PROJECT SELECTOR SNAPSHOT
```

**Options**

* `SNAPSHOT` - the date of the snapshot, as `snapshot list` gives it. It comes last.

**Exit status**

2 when the date is not in the form that `snapshot list` gives. The command then opens no project. 3 when the item has no snapshot with that date.

**Examples**

```
scriv-tools snapshot read Notes.scriv 'path:Draft/Chapter 1' '2026-11-12 09:30:00 -0500'
```

### scriv-tools snapshot delete

Deletes one snapshot of an item, as the Snapshots inspector of Scrivener does.

**Synopsis**

```
scriv-tools snapshot delete PROJECT SELECTOR SNAPSHOT [--dry-run] [--json] [--quiet] [--yes] [--no-input]
```

**Description**

The command deletes the RTF file of the snapshot, and its entries in the snapshot indexes of Scrivener. It lists the files that it wrote and removed. You cannot undo a delete, so the command asks first. To agree without a question, add `--yes`.

**Options**

* `SNAPSHOT` - the date of the snapshot, as `snapshot list` gives it. It comes last.

**Exit status**

2 when the date is not in the form that `snapshot list` gives. The command then opens no project. 3 when the item has no snapshot with that date.

**Examples**

```
scriv-tools snapshot delete Notes.scriv 'path:Draft/Chapter 1' '2026-11-12 09:30:00 -0500'
```

**See also**

[Take and delete snapshots](tasks.md#take-and-delete-snapshots)


## Make projects and templates

### scriv-tools project new

Makes a new project, blank or from a template.

**Synopsis**

```
scriv-tools project new NAME [--folder FOLDER] [--template FILE] [--author-file FILE] [--keep-placeholders] [--author-first-name TEXT] [--author-last-name TEXT] [--author-full-name TEXT] [--author-initial TEXT] [--author-street TEXT] [--author-city TEXT] [--author-zip TEXT] [--author-state TEXT] [--author-country TEXT] [--author-phone-number TEXT] [--author-email TEXT] [--dry-run] [--json] [--quiet]
```

**Description**

Without `--template`, `project new` makes a blank project. The blank project has one empty item in its Draft folder. It also has styles of its own, among them Tip, Important, Warning and Caution for alerts. It holds three compile formats: Default, GitHub and MultiMarkdown. The project compiles with GitHub, which writes Markdown for a repository, with Pandoc syntax and code in fences. A new project has no metadata, so its compile starts with the text. Its compile does not convert links, so a link becomes its words alone. To write links as Markdown, set `convertLinks` to `true` in the compile choices. See [Change the choices of the compile panel](tasks.md#change-the-choices-of-the-compile-panel).

With `--template`, `project new` makes the project from a project template. The author options fill the placeholders of the template. The command prints the path of the new project.

The project file of the new project names this machine as its device, by the name that Scrivener gives it. On a Mac, that is the local hostname.

**Options**

* `NAME` - the name of the project, with or without `.scriv` at its end. The folder is `NAME.scriv`.
* `--folder FOLDER` - the folder for the project. The default is the current folder.
* `--template FILE` - a project template, a `.scrivtemplate` file.
* `--author-file FILE` - a JSON file with all the author details. The keys are `firstName`, `lastName`, `fullName`, `initial`, `street`, `city`, `ZIP`, `state`, `country`, `phoneNumber` and `email`.
* `--keep-placeholders` - fill no placeholder of the template.
* `--dry-run` - make nothing, and print the folder of the project that the command would make.
* `--json` - print the folder of the new project, and the warnings, as JSON.
* `--author-first-name TEXT` - fills `<$template_firstName>`.
* `--author-last-name TEXT` - fills `<$template_lastName>`.
* `--author-full-name TEXT` - fills `<$template_fullName>`. The default is the first name and the last name.
* `--author-initial TEXT` - fills `<$template_initial>`. The default is the first letter of the first name.
* `--author-street TEXT`, `--author-city TEXT`, `--author-zip TEXT`, `--author-state TEXT`, `--author-country TEXT`, `--author-phone-number TEXT`, `--author-email TEXT` - fill `<$template_street>`, `<$template_city>`, `<$template_ZIP>`, `<$template_state>`, `<$template_country>`, `<$template_phoneNumber>` and `<$template_email>`. Without `--author-email`, `<$template_email>` becomes "Your e-mail address".

**Exit status**

1 when the command cannot make the project. For example, the template has no icon.

2 when the file of `--author-file` does not hold valid JSON, or holds JSON that is not an object, such as `["Ada"]`. Also 2 when the file holds a key that is not an author field, or a value that is not text. Also 2 when `--author-file` comes with an `--author` option. Also 2 when `--author-file`, an `--author` option or `--keep-placeholders` comes without `--template`. The error names each such key, value and option, and the command makes nothing.

7 when the folder already has a project of that name.

**Examples**

```
scriv-tools project new Notes --folder ~/Writing
```

**See also**

[Make a project and compile it](getting-started.md#make-a-project-and-compile-it), [Make and use project templates](tasks.md#make-and-use-project-templates)

### scriv-tools project scrub

Copies a project for a test fixture.

**Synopsis**

```
scriv-tools project scrub PROJECT DESTINATION [--words FILE] [--dry-run] [--json] [--quiet]
```

**Description**

`project scrub` writes a copy of a project, and does not change the source. The project file of the copy says Mac, and names no author. The copy leaves out the files that Scrivener keeps for one person or one session. These are the window state, recent items, Quick Look, the lock and autosave. They are also the search indexes, writing history, backups, snapshot indexes and `.DS_Store` files. The command prints the path of the copy.

With `--words`, `project scrub` also changes each word of the text, notes, synopses and snapshots to the word in a map. It also changes the words of titles, collections, saved searches, keywords, section types, labels and statuses. It changes custom metadata, bookmarks and auto-complete words too. In the compile settings, it changes the titles, the names of the authors, and the metadata of the title page. The RTF around each word stays as it was. The default names of Scrivener, such as Draft, Heading, Red and No Status, stay, unless the map has them.

**Options**

* `PROJECT` - the project to copy.
* `DESTINATION` - the `.scriv` folder for the copy. It must not exist.
* `--words FILE` - a JSON word map. Each key is a lower case word, and its value is letters of the same length.
* `--dry-run` - make nothing, and print the folder of the copy that the command would make.
* `--json` - print the folder of the copy, and the warnings, as JSON.

**Exit status**

1 when a word in the text of a saved search is not in the map. The message names the search.

2 when the file of `--words` does not hold valid JSON, or holds JSON that is not an object. Also 2 when the file holds a value that is not text, or an entry that is not a lower case word and letters of its length. The error names each such entry, and the command makes nothing.

7 when the destination exists.

**Examples**

```
scriv-tools project scrub Notes.scriv fixtures/Notes.scriv --words words.json
```

### scriv-tools project mac-device

Makes each project file say that a Mac saved it, with no computer name.

**Synopsis**

```
scriv-tools project mac-device PROJECT... [--dry-run] [--json] [--quiet]
```

**Description**

`project mac-device` changes only the device in each project file. It writes nothing for a file that already says Mac. It lists each file that it wrote. Use it before you publish a project, such as in a pre-commit step. A save keeps the device that the project file names.

**Options**

* `PROJECT...` - one or more projects.

**Exit status**

1 when the command cannot read or write a project.

**Examples**

```
scriv-tools project mac-device Notes.scriv Book.scriv
```

### scriv-tools template list

Lists the project templates in a folder.

**Synopsis**

```
scriv-tools template list FOLDER [--json]
```

**Description**

The command writes one line for each template: title, category, file, icon and styles. The icon is a name that `template save --icon` accepts, or `custom image` for an image of the template. Styles is `yes` or `no`, as `--styles` accepts it.

**Options**

* `--json` - print the templates as a JSON array. Each object has the fields `title`, `category`, `file`, `icon` and `styles`. In JSON, `styles` is `true` or `false`.

**Examples**

```
scriv-tools template list ~/Templates --json
```

### scriv-tools template save

Saves a project as a project template, a `.scrivtemplate` file.

**Synopsis**

```
scriv-tools template save PROJECT -o FILE --title TITLE --category CATEGORY (--icon NAME | --icon-image FILE) [--styles yes|no] [--replace] [--dry-run] [--json] [--quiet]
```

**Description**

`template save` writes the project as a template file, and prints the path of that file. It makes the folder of the file where there is none. It keeps a file that is already there, unless you add `--replace`.

**Options**

* `-o FILE`, `--output FILE` - the template file to write. Necessary.
* `--title TITLE` - the title of the template. Necessary.
* `--category CATEGORY` - `Fiction`, `NonFiction`, `Scriptwriting`, `Miscellaneous`, or a category of your own. Necessary.
* `--icon NAME` - an icon of Scrivener, by name.
* `--icon-image FILE` - an image file for the icon.
* `--styles yes|no` - whether a project made from the template gets the styles of the template. The default is `no`.
* `--replace` - replace the file where it is already there. What it holds goes.
* `--dry-run` - write nothing, and print the path of each file that the command would write.
* `--json` - print the result as JSON.
* `-q`, `--quiet` - print no paths of files.

Give `--icon` or `--icon-image`, not both.

**Exit status**

2 when the template has no icon, or has both icon options.

7 when the file is already there, and there is no `--replace`. The command then writes nothing.

**Examples**

```
scriv-tools template save Notes.scriv -o ~/Templates/Notes.scrivtemplate --title Notes --category NonFiction --icon-image notes.png
```

**See also**

[Make and use project templates](tasks.md#make-and-use-project-templates), `scriv-tools project new`


## Versions and merges

These commands read only the compile formats in the projects, never the formats of Scrivener or of the user.

### scriv-tools version compare

Shows what changed between two versions of a project.

**Synopsis**

```
scriv-tools version compare WAS NOW [--json]
```

**Description**

`version compare` shows the changes part by part: the binder, the text and notes of each item, synopses, styles, compile settings and formats, and project settings. In the text of an item, `-` marks a paragraph that went, `+` a paragraph that came, and `~` a paragraph whose look changed. For two versions that read the same, it prints nothing. A save date is not a change, and neither is what Scrivener records of the writing sessions. A custom field shows as `custom.` and its title.

**Options**

* `WAS`, `NOW` - the version before and the version after, each a project.
* `--json` - print the full comparison as JSON, with each paragraph and each word that changed.

**Examples**

```
scriv-tools version compare before/Notes.scriv Notes.scriv
```

### scriv-tools version merge

Merges theirs into ours, from a base that both came from, and saves ours.

**Synopsis**

```
scriv-tools version merge BASE OURS THEIRS [--take ours|theirs] [--dry-run] [--json] [--quiet] [--remove-leftovers]
```

**Description**

`version merge` saves into ours what theirs changed after the base. When both changed the same thing, the value of ours stays, and the command lists the conflict on stderr.

**Options**

* `BASE` - the version that both came from.
* `OURS` - the version to merge into.
* `THEIRS` - the version to merge in.
* `--take ours|theirs` - the side whose words stay where both changed the same place in the text of an item. Without it, those places stay conflicts.
* `--json` - print the files written and the conflicts as JSON.

**Exit status**

5 when there is a conflict. 2 when `--take` is not `ours` or `theirs`. The command then opens no project.

**Examples**

```
scriv-tools version merge base/Notes.scriv Notes.scriv theirs/Notes.scriv
```

### scriv-tools version merge-scrivx

Merges one `.scrivx` file, and writes the result over ours.

**Synopsis**

```
scriv-tools version merge-scrivx BASE OURS THEIRS [PATH] [--json]
```

**Description**

Items merge by ID and by field. The Draft, Research and Trash folders and the Binder and search results collections merge by kind, since a project has one of each. The dates that a save writes never conflict. When both changed the same thing, ours stays, and the command lists the conflict. The arguments are in the order that git gives a merge driver. When the command cannot merge a file, it writes one line that names the path.

**Options**

* `BASE`, `OURS`, `THEIRS` - the three `.scrivx` files.
* `PATH` - the path of the file in the repository, which git gives as `%P`. The messages use it.
* `--json` - print the conflicts as JSON.

**Exit status**

5 when there is a conflict, and 1 when the command cannot merge the file.

**Examples**

```
git config merge.scrivx.driver 'scriv-tools version merge-scrivx %O %A %B %P'
```

### scriv-tools version merge-checksums

Merges one `Files/Data/docs.checksum` file, and writes the result over ours.

**Synopsis**

```
scriv-tools version merge-checksums BASE OURS THEIRS [PATH] [--json]
```

**Description**

The checksum of each file comes from the side that changed it. When both changed the checksum of the RTF file of a page, the line takes the checksum of the page as `version merge-page` merges it, from the commits that git merge joins. When both changed the checksum of another file, or the page does not merge, ours stays, and the command lists the conflict. The arguments are in the order that git gives a merge driver.

**Options**

* `BASE`, `OURS`, `THEIRS` - the three `docs.checksum` files.
* `PATH` - the path of the file in the repository, which git gives as `%P`.
* `--json` - print the conflicts as JSON.

**Exit status**

5 when there is a conflict, and 1 when the command cannot merge the file.

**Examples**

```
git config merge.scriv-checksums.driver 'scriv-tools version merge-checksums %O %A %B %P'
```

### scriv-tools version merge-page

Merges one file of a page, its text or its notes, and writes the result over ours: its RTF, its `.styles` or its `.comments`.

**Synopsis**

```
scriv-tools version merge-page BASE OURS THEIRS [PATH] [--json]
```

**Description**

The page merges by paragraph and by word, as `version merge` merges the text of an item, and the command writes the file as the merged page has it. A file that only one side changed comes out as that side wrote it. When both changed the same words, the words of ours stay, and the command lists the conflict. The command reads the three versions of the whole page, and the styles of the project, from the commits that git merge joins: HEAD, the commit that git names for the driver, and their merge base. A rebase, cherry-pick or revert names no commit for a driver, so there the file stays as ours has it, and the command lists the conflict with the reason. So does a version that git hands it that is not the file at its commit, as in a merge on a base that git makes itself. RTF in no item's folder, such as the RTF of a snapshot, merges on its own, with no styles or comments. The arguments are in the order that git gives a merge driver.

**Options**

* `BASE`, `OURS`, `THEIRS` - the three versions of the file.
* `PATH` - the path of the file in the repository, which git gives as `%P`. Without it, the command takes the path of `OURS`.
* `--json` - print the conflicts as JSON.

**Exit status**

5 when there is a conflict, and 1 when the command cannot merge the file.

**Examples**

```
git config merge.scriv-page.driver 'scriv-tools version merge-page %O %A %B %P'
```

### scriv-tools version merge-styles

Merges the `Files/styles.xml` file of a project, its list of styles, and writes the result over ours.

**Synopsis**

```
scriv-tools version merge-styles BASE OURS THEIRS [PATH] [--json]
```

**Description**

Each style merges by its ID. When both changed the same style, the style of ours stays, and the command lists the conflict. Two styles that share a name after the merge are a conflict too. Both stay in the list, for you to give one of them another name. A style that one side removed stays in the list where a merged page uses it, and goes where none does. A page in conflict counts with the styles of both sides. To learn which styles the merged pages use, the command reads the pages from the commits that git merge joins: HEAD, the commit that git names for the driver, and their merge base. It reads them only where a side removed a style. A rebase, cherry-pick or revert names no commit for a driver. So there, when a side removed a style, the file stays as ours has it, and the command lists the conflict with the reason. The arguments are in the order that git gives a merge driver.

**Options**

* `BASE`, `OURS`, `THEIRS` - the three versions of the file.
* `PATH` - the path of the file in the repository, which git gives as `%P`. Without it, the command takes the path of `OURS`.
* `--json` - print the conflicts as JSON.

**Exit status**

5 when there is a conflict, and 1 when the command cannot merge the file.

**Examples**

```
git config merge.scriv-styles.driver 'scriv-tools version merge-styles %O %A %B %P'
```

### scriv-tools version textconv

Prints one file of a project as readable text, for git to diff.

**Synopsis**

```
scriv-tools version textconv FILE
```

**Description**

`version textconv` prints what `version compare` reads of the file. For the `.rtf` file of a page, it prints a line for each paragraph. Under it comes a line for each footnote, annotation, link and picture in the paragraph. For a `.scrivx` file, it prints the title of each binder item, with a `#` for each level. The ID and the fields of the item follow, and the project settings come last. It leaves out the dates that a save writes. Any other file, such as a `synopsis.txt` file, prints as it is.

Git runs the command once for each version of a file that it diffs. For a committed version, git gives it a copy of the file with no project around it, so the text of a page does not name its item. When a file is not whole, such as one with conflict marks or one cut off, the command prints the file as it is, and stderr says so. Git thus goes on with its diff.

**Options**

* `FILE` - the file to print. Put `--` before a path that starts with a dash.

**Examples**

```
git config diff.scriv.textconv 'scriv-tools version textconv --'
```

**See also**

[See a change in git](tasks.md#see-a-change-in-git)

### scriv-tools version edits

Prints, as JSON, the edits that turn one version of a project into another.

**Synopsis**

```
scriv-tools version edits WAS NOW [--json]
```

**Description**

The edits are in the order that `version apply` makes them. First come settings and styles, then compile settings and formats, the binder, and each item.

### scriv-tools version apply

Makes on a project the edits between two versions, and saves the project.

**Synopsis**

```
scriv-tools version apply PROJECT WAS NOW [--dry-run] [--json] [--quiet] [--remove-leftovers]
```

**Description**

Where the edits apply, the project must be the same as `WAS`. Swap `WAS` and `NOW` to undo a change.

**Exit status**

3 when an edit names a part that the project does not have. The command then writes nothing.

**Examples**

```
scriv-tools version apply Notes.scriv before/Notes.scriv after/Notes.scriv
```

### scriv-tools version rebase

Moves the change that theirs made to one item over the change that ours made, as a merge does.

**Synopsis**

```
scriv-tools version rebase BASE OURS THEIRS --item ID [--part content|notes] [--ties after|before] [--json]
```

**Description**

`version rebase` prints, as JSON, the edits to make on ours, and the conflicts. The edits leave out the conflicts. It writes nothing.

**Options**

* `--item ID` - the binder ID of the item. Necessary.
* `--part content|notes` - the part of the item: `content` for its text, or `notes` for its notes. The default is `content`.
* `--ties after|before` - where the paragraphs of theirs go when both added paragraphs at one place. The default is `after`.

**Exit status**

5 when there is a conflict.

2 when `--item` is not a binder ID, or `--part` or `--ties` has a value that the command does not take. The command then opens no project. 3 when ours has no item with that ID.


## Git setup and this install

The `git` commands work on the git repository of the current folder. They take no project.

### scriv-tools git setup

Sets up the git repository to merge and diff Scrivener projects with scriv-tools.

**Synopsis**

```
scriv-tools git setup [--yes] [--replace] [--no-input] [--dry-run] [--json] [--quiet]
```

**Description**

`git setup` adds the `.scriv` merge and diff rules to `.gitattributes`. It adds to `.gitignore` the temporary files that scriv-tools writes beside a `.scriv` folder. It sets five merge drivers in the git config of the clone (`git config --local`). Four drivers run `scriv-tools` from the PATH: for the `.scrivx` file, the `docs.checksum` file, the list of styles, and the RTF, style IDs and comments of each page. The fifth keeps the search index of the current branch, which Scrivener makes again. Where scriv-tools does not run, git 2.42 and newer stop the merge before it changes a file.

The command sets a diff driver there too, which runs `scriv-tools version textconv` from the PATH. With it, `git diff`, `git log -p` and `git show` print a change to a page or to the `.scrivx` file as text.

The command also sets two hooks there, which run `scriv-tools git complete-styles` in a merge that changes a `.scriv` file: one before git commits a merge, and one before each commit. They run beside each hook that the repository has. Where they cannot run the command, they say so, and the merge goes on. They need git 2.54 or newer. The command checks that the hooks run. It warns when the git of the clone runs no hook from the git config, and does not fail for it.

The command shows what it will write, and asks first. The question goes to stderr. Then it runs each scriv-tools driver, to make sure that it works. A rule or key that already has a different value stays as it is. The command lists it, and tells how to correct it. When it runs again, it changes nothing.

**Options**

* `--yes` - write without a question. Use it in a script or an agent.
* `--replace` - also set each driver key that has a different value, such as a driver that runs a different scriv-tools. Also change each `.gitattributes` line that gives a `.scriv` file a different merge or diff, such as the `merge=binary` of an older scriv-tools. The command shows the old and new value of each key and line first.
* `--no-input` - ask no question, also in a terminal. Without `--yes`, the command then writes nothing.
* `--dry-run` - write nothing, and print the path of each file that the command would write.
* `--json` - print the files that the command wrote, and its warnings, as JSON.

**Exit status**

1 in these conditions:

* The current folder is not in a git repository.
* The top of the repository is a `.scriv` folder, where the rules match no path.
* A `.gitattributes` or `.gitignore` that the command would write is a link, which git does not follow.
* The answer is no, or the command cannot ask and has no `--yes`. It cannot ask with no terminal, or with `--no-input`.
* A rule or key has a different value.
* A driver does not run.

**See also**

[Set up git to merge projects](tasks.md#set-up-git-to-merge-projects)

### scriv-tools git status

Shows the parts of the setup that the repository has.

**Synopsis**

```
scriv-tools git status [--json]
```

**Description**

`git status` shows each `.gitattributes` rule, `.gitignore` rule and local driver key. For each, it prints `ok`, `absent` or `differs`. It also shows whether each scriv-tools driver runs, as git would run it. It runs only the lines that `git setup` writes, and names a driver with another line. It shows whether the hooks can run `scriv-tools git complete-styles`, and it warns when the git of the clone runs no hook from the git config. It writes nothing.

With `--json`, it prints the setup as JSON, with the fields `top`, `rules`, `ignores`, `keys`, `drivers` and `ready`. In JSON, the state of a rule or key is `present`, `missing` or `different`. The state of a driver is `ready`, `not set`, `unknown`, `unreadable` or `fails`. `unknown` means that the driver names a command that this scriv-tools does not have. `unreadable` means that its line is more than a command and its arguments, so the check does not run it. `ready` is `true` when no part is absent or different, and each driver runs.

**Options**

* `--json` - print the setup as JSON.

**Exit status**

6 when a part is absent or has a different value, or when a driver or the hooks do not run.

**Examples**

```
scriv-tools git status --json
```

### scriv-tools git merge

Merges a branch or commit into the current branch with the scriv-tools version merge drivers.

**Synopsis**

```
scriv-tools git merge REF [--dry-run] [--json] [--quiet]
```

**Description**

`git merge` never rebases. When the `.gitattributes` of the current branch does not have the `.scriv` rules, it uses the rules of the ref. It makes the merge commit itself, with the message that git gives it, so no git hook runs on that commit. A style that one branch removed stays in the list of styles of a project where a merged page uses it. Two styles that then have one name are a conflict. On a conflict, it lists the files in three groups: `.scriv` pages, files that a driver merged, and other files. It then leaves the merge in progress. It never fetches, pushes or aborts.

**Options**

* `REF` - the branch or commit to merge in, such as `origin/main`.
* `--dry-run` - merge nothing. Say what stops the merge, or print the commits that it would bring. It does not tell of conflicts.
* `--json` - print the result as JSON: the outcome, the ref, and what the outcome has, such as the commits or the files in conflict.
* `-q`, `--quiet` - print nothing of a merge with no conflicts.

**Exit status**

5 when the merge has a conflict. The merge then stays in progress.

1 when the command does not merge. It does not merge in these conditions:

* The ref names no commit.
* HEAD is detached.
* The ref is the current branch.
* A merge is in progress.
* The working tree has changes that are not committed.
* The drivers are not set, or do not run.
* Neither branch has the `.scriv` rules in `.gitattributes`.

1 also when the merge commit fails, such as when git has no name and email to commit with, or when the command cannot read the list of styles of a project. The merge then stays in progress. Fix what failed, then finish the merge with `git commit`, or take it back with `git merge --abort`.

**Examples**

```
scriv-tools git merge origin/main
```

**See also**

[Merge a git branch](tasks.md#merge-a-git-branch)

### scriv-tools git complete-styles

Puts back in the list of styles of each project the styles that one side of a merge removed and a merged page uses.

**Synopsis**

```
scriv-tools git complete-styles
```

**Description**

`git setup` sets this command as two hooks: one that git runs before it commits a merge, and one that it runs before each commit. It can also run by hand, while a merge is in progress. When no merge is in progress, it does nothing. It reads the commits that the merge joins, and the pages in the working tree. Where a list lacks a style that a page uses, it writes the list with the style, and stages it. A list in conflict stays as it is. When no list lacks a style, it writes nothing.

Git does not take what the hook before the merge commit stages into that commit. So when the command changes a list there, git stops before the commit. To finish the merge, run `git commit`. A commit takes in what the hook before it stages, so a commit that finishes a merge goes on. This holds for `git commit`, `git commit -a` and `git merge --continue`: the command stages the list into the index that git names. Two styles that share a name in a merged list are a conflict, whether or not the command wrote the list. It stops each commit until each style has a name of its own.

**Exit status**

6 when the command changed a list before git wrote the record of the merge, when two styles share a name in a merged list, or when another program still writes one of the projects after 10 seconds.

1 when the current folder is not in a git repository.

**See also**

[Set up git to merge projects](tasks.md#set-up-git-to-merge-projects)

### scriv-tools link

Puts a link to this scriv-tools in a bin folder, so that a shell runs it by name.

**Synopsis**

```
scriv-tools link [--dir FOLDER] [--remove] [--yes] [--replace] [--dry-run] [--json] [--quiet] [--no-input]
```

**Description**

`link` links the file that runs, from a release or an installed package. It shows the link and its target, and asks first. The question goes to stderr. When there is no terminal, or with `--no-input`, it changes nothing without `--yes`. When the folder is not on the PATH, it says so, and gives the line to add for the shell. It never replaces a folder.

**Options**

* `--dir FOLDER` - the bin folder. The default is `~/.local/bin`.
* `--remove` - remove the link, when it points at this scriv-tools.
* `--yes` - go ahead without a question.
* `--replace` - replace, or with `--remove` remove, a different file or link at that place.
* `--dry-run` - change nothing, ask nothing, and print what the command would do.
* `--json` - print the result as JSON: the target of the link, the links that the command writes and removes, and its warnings.
* `-q`, `--quiet` - print nothing of what the command does. Warnings and errors still go to stderr.
* `--no-input` - ask no question, also in a terminal. Without `--yes`, the command then changes nothing.

**Exit status**

1 when the answer is no, or when the command cannot ask and has no `--yes`. The command then changes nothing.

2 when `--dir` is empty, since it then names no folder. The command then changes nothing.

7 when the place holds a folder, or holds a different file or link without `--replace`.

With `--remove`, 1 when the place holds a different file or link without `--replace`.

When the link is already there, the command changes nothing, and exits with status 0.

**Examples**

```
scriv-tools link --dir ~/bin --yes
```

**See also**

[Run scriv-tools by name](getting-started.md#run-scriv-tools-by-name)

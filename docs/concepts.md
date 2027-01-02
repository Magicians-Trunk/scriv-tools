# Concepts

These pages tell how scriv-tools works. The tasks and the command reference use these terms:

* Project - a Scrivener project: the `.scriv` folder, or the `.scrivx` file in it.
* Binder - the tree of items in a project.
* Item - one text or folder in the binder.
* Section - an item with all the items under it.
* Selector - an argument that names items. See [Selectors](#selectors).
* Compile - make text from the Draft folder with a compile format.
* Compile format - the settings that tell the compile what to write.
* Step - one part of the compile, such as the styles or the punctuation. The steps run in Scrivener's order. See [The compile rules](library.md#the-compile-rules).
* Source step - the first step, which reads the project. Its settings say how Markdown files classify, which files stay out, and how moved files pair. They also say which field keeps the path of each file, which style each kind of Markdown text takes, and where new documents go.
* Output artifact - the JSON document that says what a step of the compile made: the files that it wrote and removed, and its warnings. See [The compile rules](library.md#the-compile-rules).
* Step input and output - the JSON documents that a step of the compile takes and gives: the state of the compile before the step and after it. Write gives its output artifact in place of the state. See [The compile rules](library.md#the-compile-rules).
* Language style - a paragraph style for code in one language, such as `Code Block ts`. See [Code blocks and their languages](#code-blocks-and-their-languages).
* Export - write the text of items to a Markdown file and a JSON file.
* Import - write a changed export file back into the items.
* Compiled text - the read-only part of an export file. It shows what the compile makes of an item.
* Seal - a mark in an export file. It records the text of an item at the time of the export.
* Save - write the changed files of a project to the disk.
* Exit status - the number from 0 to 7 that a command gives when it stops. See [Arguments, output and exit status](#arguments-output-and-exit-status).
* Version - one copy of a project, such as the project in one git checkout.
* Base - in a merge, the version that both versions came from.
* Ours - in a merge, the version to merge into.
* Theirs - in a merge, the version to merge in.
* Target - the project that a copy goes into.

## Selectors

A command that works on items takes a selector after the project. A selector names one or more items in the binder. It has one item form. It can have one text form after the item form. A text form can also be the whole selector. It then names text anywhere in the project.

The item forms:

* `id:<ID>` - the item with that binder ID. `binder show` and `item find` show the binder IDs.
* `path:<binder path>` - the titles from the top of the binder, with `/` between them, such as `path:Draft/Chapter 1`. A title that contains `/` matches as one whole title. An item with no title has the title that the binder shows.
* `field:<field ID>=<value>` - each item whose custom field has that value.

The text forms make the selector name text in the items:

* `heading:<text>` - the heading with exactly that text. It includes the text under the heading, up to the next heading of the same level or a higher level.
* `text:<text>` - each paragraph that contains that text.

Only `item find`, `item export` and `item import` use the text forms. The commands that act on whole items take no text form: `item add`, `item show`, `item move`, `item trash`, `item delete`, `item convert`, `item set`, `item copy`, `item read`, `item ingest`, `snapshot list`, `snapshot take`, `snapshot read` and `snapshot delete`. A text form in their selector stops them with exit status 2. `item find`, `item export` and `item import` look for the text in the items and in all their subdocuments, as a search of a binder selection does. They take each item whose text matches, and no other item.

A command for one item, such as `item move` or `item set`, stops when its selector names more than one item, or has no item form. A command also stops when its selector is not correct, or names no item. It then shows the error and the selector forms. When the selector names no item, the exit status is 3. In the other conditions, it is 2.

To see the items that a selector names before you change them, use `item find`:

```
scriv-tools item find Notes.scriv 'path:Draft/Chapter 1' heading:Setup
```

## Arguments, output and exit status

### The order of the arguments

Most commands take the project first, and the selector second. These commands are different:

* `project new` - the name of the new project.
* `template list` - a folder of templates.
* `link` and the `git` commands - no project. The `git` commands work on the git repository of the current folder.
* `project mac-device` - one or more projects.
* `version compare` and `version edits` - the version before, then the version after.
* `version apply` - the project to change, then the version before and the version after.
* `version merge` and `version rebase` - the base, then ours, then theirs.
* `version merge-scrivx`, `version merge-checksums`, `version merge-page` and `version merge-styles` - the files of the base, ours and theirs. Then, if you want, the path of the file in the repository.
* `item copy` - the project, the selector, then the target.

### Values

* A number, such as a level or an `--index`, is a whole number from 0, in decimal digits. An empty value is not 0: the command stops.
* An option that takes `yes` or `no` accepts only those two words.
* A colour is three numbers from 0 to 1, for red, green and blue, such as `1,0.5,0`.
* For `item set --label` and `item set --status`, `""` clears the value. For `item set --section`, `""` gives the item the section type of its level in the binder.

### Output

* A command writes its result to stdout. The result is JSON, an ID, text, or a list of files. The list has the path of each file that the command wrote, and `removed` before the path of each file that it removed.
* A command writes warnings and errors to stderr.
* A command that prints an ID, such as `item add` or `item copy`, or a date, as `snapshot take` does, writes the list of files to stderr.
* A command that saves the project or writes files takes `--json`, `--quiet` and `--dry-run`.
* `project compile` takes `--json` and `--dry-run` only with `-o` and a path, and not with `--check`.
* With `--json`, a command that saves or writes files prints one JSON object. It has the fields `id` when the command makes an item or a custom field, `dryRun`, `written`, `removed` and `warnings`. `version merge` adds `conflicts`, and `git setup` adds `keys` and `failed`. `project compile` prints Write's output artifact instead, with `version` and the full path of each file (see: [The compile rules](library.md#the-compile-rules)).
* With `--quiet` or `-q`, a command that saves or writes files prints no paths of files. Warnings and errors still go to stderr.
* With `--dry-run`, a command that saves or writes files writes nothing. It prints the files that it would write and remove, and says on stderr that it wrote nothing. `project new` and `project scrub` print the folder of the project that they would make. `git setup` also prints what it would set.
* `item find`, `format list`, `template list` and `git status` write JSON when you add `--json`. `version compare`, `version merge-scrivx`, `version merge-checksums`, `version merge-page` and `version merge-styles` also take `--json`.
* `binder show`, `project lists`, `project choices`, `project files`, `format show`, `version edits` and `version rebase` always write JSON, and take `--json` too.
* `binder show --limit` prints only the first items of the binder. On stderr, it says how many items it left out.
* With `--json`, a command writes an error as one line of JSON on stderr. The line has the fields `error`, `message`, `arguments` and `hint`.
* The `error` field names the exit status: `failed`, `usage_error`, `not_found`, `permission_denied`, `conflict`, `difference` or `already_exists`.

### Exit status

Each command exits with one of these values:

* 0 - the command did all of its work.
* 1 - the command failed. The cause is on stderr.
* 2 - the command line is not correct. See [Errors on the command line](#errors-on-the-command-line).
* 3 - a project, file, folder or binder item that the command line names is not there. A selector that names nothing also gives 3. So does a part of the project that the command line names, such as a label, a style, a custom field or a compile format.
* 4 - the system did not give permission to read or write a file.
* 5 - a conflict. Two versions changed the same thing.
* 6 - a check found a difference, such as `project compile --check`, `project uncompile --dry-run` or `git status`. `git complete-styles` gives it too, when git must stop before the commit of a merge.
* 7 - the project or file that `project new`, `project scrub` or `link` makes is already there. A command that adds a part by its name also gives 7 when the project has that part with a difference. See [Run a command again](#run-a-command-again).

The merge commands exit with 5 for a conflict: `version merge`, `version merge-scrivx`, `version merge-checksums`, `version merge-page`, `version merge-styles`, `version rebase` and `git merge`. `project uncompile` exits with 5 where the project changed the same words as a compiled file. The Exit status part of each command in the [Command reference](command-reference.md) gives the statuses of that command. To see the exit statuses in the terminal, run `scriv-tools --help`.

When a command cannot change or copy an item in the binder, the error names the item by the title that the binder shows.

A bug in scriv-tools stops the command with status 1. Then stderr shows the stack trace, and tells you where to report the bug. With `--json`, the error is one line of JSON. Its `message` is the stack trace, and its `hint` says where to report the bug.

### Errors on the command line

When the command line is not correct, the command writes nothing, and exits with status 2. These errors stop a command:

* An option that the command does not have. The error names the nearest option that the command has. When no option is near, the error tells you how to give a value that starts with `-`: write it after an equals sign, such as `--option=-draft`.
* An option before the name of a command, when scriv-tools or the command group does not have that option. The error names the nearest option, or tells you to give the option after the name. Then it names the help of scriv-tools or of the group.
* An argument that the command needs and does not get, or a value that is not correct.
* More arguments than the command takes. The error names each argument too many, before the command opens a project. A selector takes two arguments at most: an item form, then a text form. An argument that takes one or more, such as the files of `format import`, takes each one that you give.
* A selector that is not correct, or that names more than one item for a command that takes one item.
* A command group, such as `format` or `git`, with no command. The error shows the help of the group. With `--json`, the error is one line of JSON, with no help.

On stderr, the command shows the error and the usage of each argument that the error is about. Then it tells you to run `scriv-tools <command> --help`.

To give a value that starts with `-`, write the option and the value as one argument, such as `--title=-draft`.

When you give a command that this scriv-tools or a command group does not have, scriv-tools stops with status 2. On stderr, it names the nearest command, when one is near. Then it tells you to run `scriv-tools --help`, or the `--help` of the group. With `--json`, the error is one line of JSON.

### Questions in the terminal

These commands can ask a question: `link`, `git setup`, `project uncompile`, `item ingest` and the commands that delete. The commands that delete are `item delete`, `trash empty`, `snapshot delete`, `item copy --replace` and `format delete`, and these:

* `field remove`, `field choice --remove`, and `field set` with a new `--type`, which removes the values of the field.
* `section-type remove`, `label remove`, `status remove` and `style remove`.
* `format layout --remove`, `format style --remove` and `format metadata --clear`.

No other command asks. The questions go by these rules:

* `link` and `git setup` show what they will change, then ask you to agree. A command that deletes asks you to agree to the delete, because you cannot undo it. The question goes to stderr.
* To agree without a question, add `--yes`.
* When your answer is no, the command changes nothing, and exits with status 1.
* Ctrl+D or Ctrl+C at the question is the same as no.
* `project uncompile` asks before the pages of a compiled file that went move to the Trash. With no terminal or with `--no-input`, it changes nothing without `--yes`, and exits with status 1.
* `project uncompile` asks about a change that it can't tell. Ctrl+D at its question leaves the change out, and Ctrl+C stops the command. See [Bring changes to the compiled files back](tasks.md#bring-changes-to-the-compiled-files-back).
* `item ingest` asks about a file that can be a file that moved, with other text or with the same bytes as another. It also asks about a place in a file that reads in two ways. Ctrl+D at these questions leaves the file out, and Ctrl+C stops the command. See [Move a file and put it in again](tasks.md#move-a-file-and-put-it-in-again) and [Say how a place in a file reads](tasks.md#say-how-a-place-in-a-file-reads).
* `item ingest` asks about a link that it can't tell, where the compile does not convert links. See [Put a file in again](tasks.md#put-a-file-in-again).
* When there is no terminal to ask, `link`, `git setup` and the commands that delete change nothing without `--yes`. They exit with status 1.
* `--no-input` stops each question, also in a terminal. Each command that asks takes this option.
* With `--dry-run`, `git setup` and the commands that delete ask no question, because they write nothing.
* With `--no-input` and no `--yes`, `link`, `git setup` and the commands that delete change nothing, and exit with status 1.

### Run a command again

A command that adds a part to the project by its name changes nothing when the project already has that part as you ask. It exits with status 0. These commands are `section-type add`, `label add`, `status add`, `field add`, `field choice --add` and `style add`.

* A part with the name at the place that you give, or with no place given, is the part that you ask for. So is a style or a custom field of the type that you give, or with no type given.
* When the project has the part with a different place or type, the command changes nothing. It says what differs, and exits with status 7.
* A custom field whose title differs only in case also differs.
* `field add` prints the ID of the field, also when the field was there.
* `item add` and `item copy` make a new item each time.

### Commands that change nothing

These commands only read. Use them to see a change before you make it:

* `project compile --check` - compares the compile with the files that git has staged.
* `version edits` - prints the edits that `version apply` would make.
* `version rebase` - prints the edits that would move a change from one version to another.
* `git status` - shows each part of the git setup as `ok`, `absent` or `differs`.
* `item find` - shows the items that a selector names.
* `--dry-run`, on a command that saves - prints the files that the command would write and remove.

### Run scriv-tools from a script or an agent

* To learn one command, run `scriv-tools <command> --help`. It shows the options, examples and exit statuses of that command.
* Read the result from stdout, and the messages from stderr.
* Add `--json` where a command takes it. Then read each error from its JSON line on stderr.
* Check the exit status of each command. Each status that is not 0 is a failure, so do not look only for 1.
* Add `--yes` to `link`, `git setup` and the commands that delete. Add it to `project uncompile` where you deleted a compiled file on purpose.
* Add `--no-input` to `link`, `git setup` and the commands that delete. Then these commands never wait for an answer.
* Add `--dry-run --json` to a command that saves, to see the files that it would write before you make the change.
* Use a command that changes nothing to see a change before you make it.

## Export files and the compiled text

`item export` writes the items that a selector names, with the items under them, to two files. With a text form in the selector, it writes only the items whose text matches, as `item find` shows them. Each item is in a file one time. The two files hold the same text in two forms:

* `<name>.md` - Markdown. Use it to change text, headings, lists, quotes and code.
* `<name>.json` - the paragraphs of each item as typed data. Use it for all other changes. What Markdown cannot show stays as it was.

After the text of each item, the export adds its compiled text. The compiled text is the output of `project compile` for that item, with its replacements, prefixes, suffixes and titles. In a project with a TargetFile custom field, it comes from the file of that compile that holds the item, and an item that no file holds has none (see: Write one file for each value of a custom field). `item export` takes the options of a table of contents that `project compile` takes. It is read-only. In the Markdown file, it is a fenced block between two comments. In the JSON file, it is the `compiled` field of the item.

Each item in an export file has a seal. The seal records the text of the item at the time of the export. `item import` uses the seal to find a change made in the project after the export.

An export with a text form can hold only a part of an item. The file then has a mark that says so. The mark has the selector of the export, and seals for the text before and after the part. In the Markdown file, it is the comment that starts with `<!-- part of`, after the compiled text. In the JSON file, it is the `part` field of the item. Do not change it.

`item import` reads the items in the project again before it writes. It uses only the text of each item. It never puts the compiled text into an item.

`item import` does not write an item in these conditions:

* You changed the compiled text of the item.
* The item changed in the project after the export. Your file would remove that change.
* The item has no seal.
* The item is in the file more than one time, and one of the copies has an edit. Keep one copy of it, with your changes, and import the file again.
* The file holds only a part of the item, and you import it with a selector that names other text. The command shows the selector of the export.
* The file holds only a part of the item, and the part is not as it was at the export. The place of your text is then not known. Export the item by its ID, and make the edit there.
* The file has a new paragraph at the edge of a part, and the text beside it changed in the project after the export. The command then cannot know if the new paragraph is there already.
* The file has text for an item whose text the text form of the selector does not match. Export the item by its ID, and make the edit there.

`--force` writes an item that changed in the project after the export. It replaces that change with the text in your file. `--force` also writes an item that has no seal. It never writes an item whose compiled text you changed, or an item in one of the last five conditions. It also does not write a part of an item that has no seal.

`item import` passes over an item that has nothing to write, and does not tell you. This is so in three conditions: the file holds the item more than one time with no edit, the project already has the text in the file, or the export showed no text of the item.

`item export` replaces the two files where they are there already. It does not replace a file that holds text that is not in the project, such as an edit that you did not import. It then writes nothing, and exits with status 1. The seals of the file tell it so. In the JSON file, each item has a seal for all that it holds, also its title. The Markdown file ends with one for all its text. To replace the file and lose its text, add `--replace` to `item export`.

When `item import` does not write an item, it saves the other items. Then it exits with status 1. When one change in the file cannot go into the project, `item import` writes nothing.


## Saves and Scrivener

A command that changes a project saves it. A save writes only the files that changed. It keeps the settings and files that scriv-tools does not read, as Scrivener wrote them. A save keeps the device that the project file names. To make the file name no machine, use `project mac-device`.

A save makes all the files before it writes one. If scriv-tools cannot make a file, the save stops and writes nothing. scriv-tools writes each file to a temporary file beside the project's `.scriv`, on the same volume, since nothing of scriv-tools' goes inside a `.scriv`. Then the temporary file replaces the old file. Thus a crash or a full disk does not damage a file.

A crash can leave such a temporary file. Its name starts with the name of the `.scriv` and ends in `.scriv-tools-writing`. A save that finds one stops, and names it. It changes nothing. To remove these files and then save, run the command again with `--remove-leftovers`. Each command that saves takes this option.

A save changes the lines of `Files/Data/docs.checksum` for the files that it writes or removes. The lines of each item that it deletes for good go. `version merge` also corrects each line that does not match its file. A line for an item that the binder does not have stays, because Scrivener can have that item.

A save that stops before its end can leave some items new and some items old. The binder then stays as it was before the save.

Some project files can contain bytes that are not UTF-8. scriv-tools reads these files, but it does not write over them. It tells you so. A compile that puts in a synopsis with such bytes stops, and names its file. `item read` and `item export` warn of the synopsis.

A file can also hold a value that scriv-tools does not know, such as a Yes or No setting that holds neither `Yes` nor `No`. scriv-tools reads the file, reads that setting as No, and names the value. A save that would write the file stops, and the file stays as it was.

Scrivener keeps an open project in memory. It can save over the changes of another tool. While Scrivener has a project open, the project has a lock file, `Files/user.lock`. Each command that saves gives a warning when it finds the lock, and then saves.

Close the project in Scrivener before you change it with scriv-tools.

Two programs of yours can change one project at the same time, such as two commands, or a command and GrimSpec. A program locks the project from its last look at the files through its last write. It never holds the lock while it waits for your answer. A command that finds the project locked waits 10 seconds. Then it stops, writes nothing more, and names the project. Where it wrote something before, it says what. On macOS and Linux, it also names the process that has the project.

After the wait, a save looks again at each file that it changes. Where another program changed one since the command read it, the command writes nothing, and names the file. Run the command again.

The lock covers one computer and one user. It does not cover two computers on a shared drive, or two users of one computer. Scrivener does not use it. The lock adds no file to the project, and it goes when its program ends. It is a local socket in the folder `/tmp/scriv-tools-UID`, where `UID` is the number of your user. On Windows, it is a named pipe.

A merge driver that git runs waits for no lock, since git gives it temporary files outside the project.


## What the compile writes

A compile writes the project as one MultiMarkdown text, or as Pandoc Markdown when the format writes Pandoc's syntax. It can also write the Markdown for another file type, such as LaTeX or Word. See [Compile for another file type](tasks.md#compile-for-another-file-type). It works in the order of the Scrivener manual. First come the binder items, then their section types and section layouts. Then come the styles, separators, replacements, placeholders and transformations. The metadata block comes last.

* Items - the compile takes the items of the front matter folder, then the Draft folder, then the back matter folder, in binder order. A compile group takes part of the Draft folder in place of all of it, and decides whether the front and back matter come too. See [Compile part of the project](tasks.md#compile-part-of-the-project). A file type's own front or back matter replaces the default where it is locked to that file type. Include in Compile decides which items go in. A filter by label, status or custom metadata keeps or leaves out more items. An item that the compile leaves out still gives the items under it that go in.
* Metadata document - when the first item is called "Metadata", "Meta-data" or "Meta data", in any case, its text does not compile as a section. Its text goes through the replacements and placeholders, and joins the metadata block. Its rows go where the format has its place for the metadata of the project.
* Metadata block - each row of the project's metadata and of the format's is a line, such as `Title: Notes`. Each line but the last ends in two spaces, and an empty line follows the block. The rows of the project go where the format has its place for them. With Pandoc's syntax, the block is between two `---` lines, and the names of those rows are in small letters. The names in a metadata document stay as typed.
* Section types - an item takes its own section type. Without one, it takes the type that the nearest item above it sets for its subdocuments. Without that, it takes the type for its level from the project's settings. The level is the item's place in the binder, also in a front or back matter folder and in a compile group. An item directly in the Draft folder, or in a folder at the top of the binder, is at level 1.
* Section layouts - the format gives each section type a layout. The layout's title, prefix, suffix and parts shape the item. A layout can set the opening words of the text in capitals. It does so after a page break and after any other separator, with Uppercase even when section is not after a page break on or off. A section prefix or suffix keeps its lists, tables, links and pictures. With Convert rich text to MultiMarkdown on, its lists, tables and links are plain text there, and its pictures stay out. An empty line sets such a list or table apart from the paragraph next to it. A style in the prefix or suffix takes effect there, but the text that the style writes stays out. A suffix that starts with a list, with no paragraph break before it, runs on into the text before it. The first item of that list then stays as it is in the editor. A prefix that ends with a list, with no paragraph break after it, runs on into the title. The compile stops on a table at the start of a suffix, with no paragraph break before it. With Convert to plain text set to Paragraph spacing, the title line and each subtitle write the empty lines of their paragraph spacing. A prefix with one paragraph that runs into the title gives the line its own spacing. A suffix that runs into the text writes no empty lines of its own. The compile writes none for any other prefix or suffix with paragraph spacing, or for a title that runs into the text, and warns. A layout can add the item's metadata, synopsis and notes next to its text. The metadata has a line for each date of the item, its status and its label. Then it has a line of the item's keywords in the item's own order, when it has some. Last comes a line for each custom field with a value. A List field writes the name of its choice, or of its none. A Checkbox field writes Yes or No, and a Date field writes its date in the format of the field. The notes go before the text, unless Place notes after main text is on. An empty line sets each part apart, and a part that holds nothing is left out. With more than one of these parts and subtitles on, each part gets a heading, such as `**Synopsis**`. A prefix can follow the title, and a suffix can follow the subdocuments of the item. Such a suffix runs on into a list whose last item has no paragraph break. The compile then stops where the next separator is a single return and the next section has no heading. It writes an empty line before a custom separator there, and warns of one that is not `* * *`.
* Titles - a title gets one `#` for each level of the item in the binder, or a fixed number of hashes. The items of a folder that is the compile group count their levels from that folder. Each document of a collection is at level 1. The format can also close it with hashes, or set it in capitals. A title prefix and a title suffix stand inside the hashes, or outside them. With no hashes, the title is a plain line, and the text starts on the next line. A layout with no title but with a title prefix or suffix still writes a heading, which holds that prefix or suffix alone. A title that is empty, or that holds only spaces, counts as no title. An item with no title gets no title line, and `<$title>` gives its first line of text. With Include placeholder titles for untitled items on, such an item takes the name that the binder shows for it. With Do not add prefix or suffix to placeholder titles on, it takes no title prefix or suffix.
* Separators - a separator of an empty line leaves one, and so does a single return before a heading. Before other text, a single return is a line break. Markdown can then read the end of one section and the start of the next as one paragraph. The compile warns of it once, with the count of such places, and names the two sections of the first one. A page break writes a `----` line. For LaTeX and PDF, it writes a line of raw LaTeX, `\newpage`. Custom text goes on its own line. A section can be a prefix alone. Before custom text, it keeps the empty lines at the end of its prefix. A separator of a return counts those lines as its own. An image placeholder in it writes the image. Every other placeholder tells of the section after the separator, also in a separator that goes after a section. A counter there counts before the ones in that section. In a compile to many files, the separators of a file tell of the sections of that file, and a separator that no file holds counts nothing. An ingest finds such a separator only where it holds text beside its placeholders, and where the section after it gives its title or its count. Any other line like it stays in the text. In an uncompile, a renamed heading comes in with its separator as it was, or with the new title in it. The next compile writes the separator. A text after a text, or a folder after a folder, gets the "between" separator. A text after a folder, or a folder after a text, gets the "before" separator. A layout's "after" separator takes the place of the separator that follows its items. A layout can set separators of its own. A layout's blank line separator takes the place of each empty line in the text. With Ignore blank lines using styles, an empty line in a paragraph style stays empty where the styled text around it holds content, such as a line of spaces. A layout can pad the top of its page, which writes nothing, since Markdown has no pages.
* Styles - the compile matches each named style of the project to the style of the same name in the format. The format says what each style writes, and a style can delete its text. A paragraph whose text a style deletes still leaves an empty line. A style writes its paragraph prefix at the start of each paragraph, and its paragraph suffix at the end. A paragraph style that goes on over several paragraphs writes its prefix and its suffix once. A character style writes them in each paragraph. Where a character style ends and starts again with nothing between, it writes them once. Where a style deletes the text between the two, the second prefix goes in front of the first one, such as `{{one} two}`. Raw markup takes placeholders, replacements and straight punctuation as other text does. Where a paragraph style and a character style have one name, each counts for its own kind of text.
* Layout styles - a layout can put its title, title prefix, title suffix, metadata, synopsis, notes and text in a style of the format. Each part then takes what the style writes, deletes or keeps as raw markup. The text and the notes take a style only with Override text and notes formatting on, and their styled text ignores it. A character style that goes on from one part of a title to the next writes its prefix and suffix once. The compile stops on a style that writes text on the subtitles, and on a paragraph style that writes text on a title with hashes.
* Rich text - with Convert rich text to MultiMarkdown off, only what a style writes around its text gives it marks. The compile leaves out other bold and italic text, and warns once for each document and look. Code takes the style of code spans alone, so the marks of bold text close before code in it, and open again after it. A compile can put the marks of a look around the code too, with `--looks-around-code yes`. The compile of a `.grimspec` does so. Scrivener has no such setting, so it compiles that text with the marks closed. With it on, bold and italic text goes between its marks. So does text that a style of the format makes bold or italic. The bold and the italics of a layout write no marks. The compile writes those marks around each line, after a heading's hashes, a list marker or a quote's `>`. It writes them only where a CommonMark reader reads the text as bold or italic. The marks go around the prefix and the suffix of a style too. Text beside it in the same look goes in one pair of marks with it. A prefix and suffix that write the marks themselves get no more. Where a reader would not read them there, they go around the text alone, and the compile warns. It also warns of a line that holds only a prefix or a suffix, and of a line inside code or HTML, which get no marks. Elsewhere, the compile writes no marks and warns. A paragraph with an HTML header level becomes a heading, with a hash for each level. For a paragraph in a style, only the level of the style counts. The spaces at the start of a paragraph go. An empty line sets each paragraph apart from the next, except inside a code block or raw markup. An empty paragraph is an empty line of its own, also where a placeholder leaves it empty. That splits a table, a code fence or front matter that you type over several paragraphs. The compile warns of each one, and names its document. Mark such a block as raw markup, with a style that is raw markup, or with Preserve Formatting and Treat "Preserve Formatting" as raw markup. The compile writes underlined text, superscript and subscript as plain words, and warns. Struck-through text goes between two pairs of tildes, such as `~~text~~`, in a format for GitHub's Markdown, with Convert rich text to MultiMarkdown on or off. Such a format has Use Pandoc syntax on, and a style that writes an alert, such as `> [!NOTE]`. The spaces at the ends of the text stay outside the tildes. In code, where a reader would show the tildes, the text gets none, and the compile warns. It also warns where a replacement puts other text in the place of struck text and the text before it, and where the struck text is an include. Any other format writes the text as plain words, and the compile warns. Escape special characters puts a backslash before each mark that Markdown reads. It does so in the text, in what a style writes around the text, and in what a replacement writes in it. A placeholder in the text that the compile leaves as written takes them too. A title keeps its marks as typed, and a link to it escapes them. Escape special characters also puts one before a number, a dash or a plus sign that would start a list. A star with a space on each side, and a line of dashes, stay as they are. An ampersand becomes `&amp;`. The replacements and transformations match the text as typed, and the escapes come after them. Treat "Preserve Formatting" as raw markup keeps such text as typed. With Escape special characters off, the compile still puts a backslash before a star and an underscore, and before no other mark. A star with a space on each side stays as it is.
* Lists - a bullet becomes `*` and a space, and a number becomes `1.` and a space. An item that shows a number in a list of bullets takes a number too. Each level of a list adds four spaces. An inner item in a list style, such as Bullet List or Numbered List, adds none, and counts on in the outer list. To keep its indent, name one with `--list-indent`. The numbers of each level count up, such as `1.` and `2.`. A level counts through the whole list, so its numbers go on after an item of a higher level. A block between two items, such as a code block, starts the numbers at 1 again. Where a list goes on after the block with an inner item, that item counts once in each level above it. An empty line sets the list apart from the text next to it. The options of [Write lists and tables in another style](tasks.md#write-lists-and-tables-in-another-style) give another mark and another indent. A line break inside a list item starts a new paragraph of the item, indented with a tab. In other text, it stays Unicode's line separator character. With Convert tables and lists to MultiMarkdown off, each item keeps the marker that the text shows. An item with no text that ends a list is in the style of the items before it.
* Tables - a table becomes a MultiMarkdown table. Cells merged across columns write `||`. The first row with no merged cells is the header. Where each row has some, the first row is the header. The cells of the header row set the side that each column lines up on. A cell that lines up on another side than the cell of the first row above it takes one more space after its text. Only the cells under the first two cells of the first row do, and an empty cell does not. A row that goes on with a cell from the row above goes on the line of that row. The alignment row of a table with one row goes above it. In a cell, a space joins two paragraphs, and a line break writes nothing. A table inside a cell gives each of its own cells as a paragraph there. A style in a cell writes its prefix and suffix, with no mark of a quote or a code block. The compile stops on a paragraph style that crosses the edge of the table and writes text there. With Convert tables and lists to MultiMarkdown off, each paragraph of a cell is a line of plain text, with no mark of a quote. A paragraph in the caption style next to a table becomes the table's caption. A caption between two tables belongs to the second table, and goes under it. Stitch together adjacent tables if possible and Insert blank row between stitched-together tables change nothing in Markdown.
* Links - a link to an address becomes `[text](address)`. A link to another document goes to the heading that the compile wrote for it. In MultiMarkdown, a link whose text is that heading writes it once, such as `[Notes][]`. In MultiMarkdown, a link goes to the first heading with its name. Each heading that repeats the name of an earlier one gets a label, such as `[ref1]`, and links to it go by the label. The heading of a document is its title. The heading of a document that writes no title is the first one in its text. The compile warns of a link that leads to no heading of its own, and writes it. An example is a link to a title with no letter or number. A link to a document that the compile leaves out stays plain text. With "Update titles in document links", a link whose text is its document's title takes the title prefix and suffix too, on one line, with no marks of bold or italics. The format can leave the title suffix out of such a link, or write the title prefix alone. It can also put a separator of its own between the title prefix and the title, and markers around the title suffix. A link to a title that Markdown does not read as a heading stays plain text. With Insert links back to Scrivener in each section, a link that opens the document in Scrivener follows each title. With Insert unique document identifiers only, the ID of the document takes its place. Text that `<$include>` brings in starts with its own document's link or ID.
* Images - an embedded image at its own size stands in its place, as `![chart.png](chart.png)`. Alone in its paragraph, it is a reference, such as `![][chart]`. So does the image of an `<$img:...>` that gives no size. An embedded image at another size, an `<$img:...>` with a size, and each linked image become references too. Their definitions go after the text, with the size in points. An image linked to a file or to an image in the binder has no size there when its link shows it at its own size. An embedded PDF is always a reference, with the size of its page. MultiMarkdown takes a size as `width=60px height=30px`, and Pandoc takes it as `{width=60 height=30}`. A linked image whose file is not there becomes `MISSING_IMAGE:` and its path, as Scrivener writes a broken link (L&L manual 15.6.4, Fixing Broken Links). An `<$img:...>` that names no image stays as it is. The compile warns of each missing image.
* Image addresses - the address of an image's file has a code for each space, bracket and letter that an address can't hold. So `my chart.png` is `![my chart.png](my%20chart.png)`. The file keeps its name.
* Image names - an embedded image with no file name is `Image1`, then `Image2`, counted through the whole compile. A number that another image has in its name is left out. Each reference has a label and a definition of its own. The second reference to `chart` is `![][chart-1]`, and the third is `![][chart-2]`. The compile stops on two different images with one file name, also where the names differ only in case. It stops too on an embedded image that is no PNG and no JPEG.
* Image captions - a caption goes in the image's reference, such as `![A chart][chart]`. An image that stands in its place takes no caption, so its caption stays text. A caption is in straight quotes or square brackets after the image, on a line with no other text. It can also be on the line before or after the image, in square brackets or in the format's captions style. A line in square brackets that is code or a heading is no caption. The compile warns of one in another paragraph style or in a table cell, which stays text.
* Links to images - in typed Markdown such as `![A chart](here)`, a document link on `here` to an image in the binder becomes the address of the image's file. The compile exports the image.
* Footnotes and comments - each footnote becomes `[^cf1]`, with the numbers counted through the whole compile. In a compile to many files, the numbers count from 1 in each file. The definitions come at the end. A footnote in the text of a character style takes that style. A footnote in text that a style deletes goes with it. The mark of Use footnote marker does not go in the text. A footnote that holds only `[Reference]` takes the text of the footnote that starts with it. Where two footnotes start with it, the compile warns, and writes each as a footnote of its own. A citation in Pandoc's form, such as `[@smith2020]`, is such a reference too. A comment across paragraphs is one comment around all of its words, and a linked footnote across paragraphs goes after the last word. Across the items of a list, only the last item holds the comment. Across the cells of a table, only the last cell holds the footnote. Where the format turns paragraph spacing into empty lines, each cell holds it. The format says how the compile writes annotations and linked comments, and whether it deletes struck-through text. With Use format for comments off, a comment goes after the words that link to it, between the markers of annotations. An annotation across paragraphs keeps its paragraphs, with the markers at its two ends. With Convert annotations to HTML-style text on, an annotation is a `<span>`, or a `<div>` where it is all that its paragraph holds. One across paragraphs beside other text joins them, with a `<br/>` between each two. A comment takes the format for comments. With Use format for comments off, the compile then stops on a comment that it keeps. It deletes that text before it reads the rest of the markup. In the template for linked comments, `<$n>` counts the comments alone, once for each comment, and `<$date>` gives today's date in short format.
* Replacements - the project's replacements run first, then the format's, from top to bottom. Each one takes the text that the one before it wrote. A row with an empty Replace changes nothing. When its With has text, a warning gives its place in the list. In a replacement, `$@` stands for any text on the same line. A row with `$@` at the start or the end of its Replace, or in its Replace alone, changes nothing. The replacements also change titles, the prefixes and suffixes of layouts, and the values of the metadata. A plain replacement that ignores case writes its text in capitals where the match was all capitals. A replacement with Whole Word changes its text only where no letter, digit or underscore stands just before or after it. A combining accent is a part of the letter before it. The same holds for a regular expression, and for a replacement with `$@`. In the replacement text of a regular expression, `$1` is the first group, and a backslash writes the next character as it is.
* Smart punctuation - with Convert "Smart" punctuation to "dumb" punctuation on, curly quotes become straight ones, and an ellipsis becomes three full stops. An em dash becomes `---`, and an en dash becomes `--`. This comes after the replacements and the placeholders.
* Includes - a link whose whole text is `<$include>` puts the linked document in its place. The text before the link joins the first paragraph of that document, and the text after it joins the last one. `<$include:Title>` puts in the document with that title, and `<$include:notes/aside.txt>` puts in the text of a file. The included text compiles as part of the document that includes it, but its placeholders describe the document that they are in. Its hierarchical number goes on from the last one at the level of that document. In a footnote, a new line and a tab join the included paragraphs. In a table cell or an annotation, `<$include:Title>` stays as it is. There, the compile stops on a link to a document of more than one paragraph, or of a table. Where the included document starts with a table, the text before it joins the first cell. With Remove trailing whitespace from documents on, the text after a table at its end joins the last cell. The rest of the first row goes, and the compile warns with the names of both documents. In the prefix or suffix of a layout or a title, an include puts in the whole section of the document, with its heading and its footnotes.
* Placeholders - the compile fills placeholders in two passes, one before the replacements and one after them. Thus a replacement can write a placeholder. The placeholders in the prefixes and suffixes of a layout, and in the metadata of the format, wait for the second pass. Only their `<$title>` does not. After a replacement that changes the text of a document, the compile fills the placeholders in the last paragraph of that text. So the replacements after it can change what a placeholder writes there. One backslash before most placeholders writes the placeholder as it is, without the backslash. Before the placeholder `linkID`, the backslash stays. Two backslashes before a placeholder stay, and the compile fills it. A placeholder that the compile leaves as written still has the placeholders in its argument filled. A placeholder whose whole text is a link to a document describes the linked document. A placeholder that a replacement writes takes the link of the first character that it replaces. `<$custom:...>` finds its field by the title as typed, and is empty when no field has that title. With no title in it, it stays as it is. A placeholder in capitals writes its value in capitals. See [Compile a project](tasks.md#compile-a-project).
* Numbers - the compile fills Scrivener's auto-numbering, such as `<$n>`, `<$r>` and `<$w>`. It fills named streams such as `<$n:figure>`, and hierarchical numbers such as `<$hn>`. `<$rst>` starts only the number right after it again. `<$n#figure>` refers to a number of a stream. Each kind of number has a count of its own through the whole compile, and so has each named stream. `<$sn>` counts from 1 again after each `<$n>`. `<$t>` writes a number as a word with a capital, such as `One`. `<$rst_figure>` starts the stream `figure` again. `<$n:figure:cat>` gives a number the name `cat`, and `<$n#figure:cat>` writes that number, also before it in the text. `<$hn_0>` starts at 0, `<$hn_level2>` counts from the third level down, and `<$ahn>` writes a letter first, such as `a.1`. `<$aon>` writes the number of its own level as an outline does. The first seven levels are `I`, `A`, `1`, `a`, `i`, `1` and `a`, and the compile stops below them.
* Names and places - `<$author>` writes the first author. `<$initial>` writes `?` where there is no forename. `<$doccount>` writes how many documents compile, and the placeholder `linkID` writes the place of the document among them.
* Text - the compile reads the RTF of each document itself, so it keeps each character and space, such as curly quotes and double spaces.
* Trimming - after the replacements and placeholders, the compile trims the start of each table cell, both ends of each footnote and the end of the metadata block, as Scrivener does. With Remove trailing whitespace from documents on, the empty lines and the spaces at the end of each document's text go too. They also go from a document that a text includes, so the text after the include follows its last word. An embedded picture that is then all of the last paragraph becomes a reference with a label. An ingest names each text that ends in such whitespace, since the file compiles without it.
* End of a file - in a compile to many files, the spacing of the last paragraph says how many line breaks end the file, where the format turns paragraph spacing into empty lines. A heading, a table, a quote, a code block, footnotes and the addresses of images have no place for that number. Neither has a style with spacing of its own in the format, as the list styles of GitHub have. Neither has a list with inner items and no empty line, in such a format, unless it has both numbers and bullets and none of its items has a style. A file that ends in one of these ends in one line break. Nothing follows the Document suffix.
* Document suffix - the format's Document suffix follows the last character of the compile, after the footnote definitions. The compile adds no line break of its own. The replacements and placeholders change it, as they change the prefix and suffix of a layout. A compile to many files ends each file with it, or only the last file. See [Write one file for each value of a custom field](tasks.md#write-one-file-for-each-value-of-a-custom-field).

The compile is the same as Scrivener's compile, byte for byte, but for the differences below. See [Check the compiles](development.md#check-the-compiles).

### Coming from Scrivener: where the compiles differ

Each item gives what the compile of Scrivener 3.5.2 writes, what scriv-tools writes, and why.

* Inner items in a list style - Scrivener writes an inner item in the style Bullet List or Numbered List with no indent, and counts it in the outer list. scriv-tools does the same for a `.scriv`, and warns. With `--list-indent`, and for each project with a `.grimspec`, it keeps the indent and the count of the inner list. The file then shows the list that the editor shows. Two cases have no comparison with Scrivener. One is a list style with more than one level, where scriv-tools takes an inner item in as far as the levels of the style go. The other is a format other than GitHub, where scriv-tools follows the same rule as in GitHub.
* A table at the end of a section - where a single return goes between two sections, the compile of a `.scriv` ends the last row with two spaces, as it ends any other text. The next section then stands right under the table. For each project with a `.grimspec`, scriv-tools writes an empty line there, so that a reader does not take the next text as a row.
* Table of contents - Scrivener writes nothing for `<$toc>` in Markdown. scriv-tools writes a list of links there, since a Markdown file has no other table of contents.
* Struck-through text - Scrivener writes it as plain words. scriv-tools writes it between two pairs of tildes in a format for GitHub's Markdown, because GitHub reads them. In each other format, it writes plain words too.
* Links to headings, with Use Pandoc syntax on - Scrivener writes `[text][]`, and gives some headings that repeat a name a label, such as `{#ref1}`. scriv-tools writes `[text](#anchor)`, and no label, so that the links work on GitHub.
* Many files - Scrivener writes one file. scriv-tools writes one file for each value of a Text field titled TargetFile, where the project has that field. `--one-file` writes one file.
* Two images with one file name - Scrivener exports only the second image, with no message. scriv-tools stops and names the two, since one of them would be lost.
* Post-processing - Scrivener runs the script or tool of the format after the compile. scriv-tools skips it and warns, so that a compile runs no program that a project brings.
* Indents as spaces - Scrivener writes spaces for the indents of a paragraph with Convert to plain text set to "Paragraph spacing and indents" or to one of the two choices of "All whitespace". With "Add indent per outline level", it writes spaces for each level of the outline. scriv-tools stops on each of these settings, since it writes no spaces for indents.
* Other file types - Scrivener makes the LaTeX, web page, Word, OpenOffice, PDF or ePub file. scriv-tools writes the Markdown for that file, and another tool makes the file from it. It stops on Plain Text, since it writes Markdown only.
* Language of dates and number words - Scrivener takes the language and region of the Mac. scriv-tools takes those of `LANG` or `--language`, so that each computer can write the same file.
* Regular expressions - Scrivener runs each pattern of its replacements with ICU. scriv-tools stops on a part of a pattern that it cannot match as ICU does, and on a pattern that takes too long.

A compile that stops writes no file, where Scrivener writes one. The error names the setting or the text that stopped it. The counts of some text, such as a numbered list, can differ from Scrivener's too. The compile warns of each one.


## Code blocks and their languages

A code block is code on lines of its own, such as a command or a part of a program. This section tells how a code block goes from Markdown into a project, and from the project into the compiled text.

### The Code Block style

A project keeps a code block as paragraphs in the Code Block style, one paragraph for each line of code. It keeps no fence and no indent. If your project gives code blocks a style with another name, a mapping file names it. See [Use the style names of your project](tasks.md#use-the-style-names-of-your-project).

The compile format decides what the compiled text has around the code. It can mark the code in two ways:

* A fence - the Code Block style of the format has a prefix and a suffix. The prefix opens the fence, and the suffix closes it. A fence is a line of three backticks or more, or of three tildes or more.
* An indent - the code blocks setting of the format names the Code Block style. The compile then puts a tab before each line of code. `format set --code-block` sets it.

The GitHub and MultiMarkdown formats of a project that `project new` makes use a fence. Use a fence or an indent, not both. The tab of the setting goes before the fence line too, and Markdown then reads the fence as code.

### Language styles

A fence can name the language of its code, such as `ts` right after the fence at the start. A project keeps the language in a language style. Its name is the name of the Code Block style, a space and the language, such as `Code Block ts`. An import makes a language style the first time that it finds the language. See [Put code in a language](tasks.md#put-code-in-a-language).

A compile format matches the styles of the project by name alone. So each format needs a `Code Block ts` style of its own too. The language style of a format is a copy of its Code Block style, with the language right after the fence. It also copies the paragraph spacing of the Code Block style.

A language goes only after a fence on a line of its own. An indent has no fence for the language to follow. A fence with no line break after it puts the code on the fence line, so it has no place for the language either. A format with either of these takes no language style.

A fence can say more than a language, such as `js [vite.config.js]`. All such code goes in one style, Code Block with Fence Line. The first line of the block holds what the fence says, in the character style Fence Line.

### What each command gives a format

* `item import` and `item ingest` - a fence with a language gives the project its language style. Each format that can take one gets it too. When the format that the compile uses can take no language, the command refuses the code block. The error says what to change in the format, or tells you to take the language off the fence. The command leaves each other format that can take none as it is, and a warning names it. A format with a damaged file gets the same treatment. `project uncompile` follows the same rule.
* `format copy` - a copy whose code blocks setting names a style with a fence gets that setting off. The command says so. The copy also gets a language style for each language style of the project. A copy that can take no language gets none, and the command says why.
* `format import` - each format that the command imports gets the same as a copy.
* `format style` - a change to the Code Block style gives the format the language styles of the project, or says why it cannot. A new fence, such as `~~~` in place of three backticks, goes to each language style of the format too. When the change gives a fence to the style that the code blocks setting names, the command turns the setting off and says so. A tab through `--line-prefix`, with no fence, goes to each language style too, which then has no fence or language. The command lists those styles on stderr. A `--prefix` or `--suffix` that leaves the opening fence and the closing fence different stops the command with exit 2, and nothing changes. The error names the matching closing fence to give after the text. A prefix that only adds a language after the fence, such as `ts`, still matches.
* `format set` - `--code-block` with a style that has a fence turns the setting off again, and says why. A new fence through `--design` goes to each language style too. A `--design` that leaves the opening fence and the closing fence of a style different stops the command, as for `format style`.

The messages go to stderr.

### When a compile turns the code blocks setting off

`project compile`, `item read` and the compiled text of `item export` all read the format in the same way. The code blocks setting can name a style whose prefix has a fence on a line of its own. The compile then turns the setting off for that run, and says so on stderr. It does not change the format, in the project or in a `.scrformat` file that `--format` names.

The compile keeps the tab when the style has no fence, or when the fence has no line break after it. In both cases no fence line comes before the code.

> **Note:** Coming from Scrivener - The code blocks setting of Scrivener puts the tab before the fence line too. scriv-tools' compile leaves the setting off for such a style, so the fence stays a fence.

### Example

This example puts code in TypeScript into a new project, and gives the GitHub format a fence of tildes.

1. Make a project, `Notes.scriv`, in the current folder.
2. Write a file, `setup.md`, with the text below.
3. Put the file into the Draft folder. The project gets a `Code Block ts` style, and the GitHub and MultiMarkdown formats get one too.
4. Give the Code Block style of the GitHub format a fence of tildes. The `Code Block ts` style of the format takes the new fence too.
5. Compile the project with the GitHub format.

The text of `setup.md`:

```
# Setup

~~~ts
const answer = 42;
~~~
```

The commands for steps 1, 3, 4 and 5:

```
scriv-tools project new Notes
scriv-tools item ingest Notes.scriv path:Draft setup.md
scriv-tools format style Notes.scriv 'Code Block' --format GitHub --prefix $'~~~\n' --suffix $'\n~~~\n'
scriv-tools project compile Notes.scriv --format GitHub
```

The compile writes the code in its fence, with its language:

```
# Setup

~~~ts
const answer = 42;
~~~
```

### Limits

* With paragraph spacing on, a Code Block style with space after it puts empty lines between the lines of code in a fence.

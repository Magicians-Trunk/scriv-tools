# Tasks

Each page in this part gives the steps for one task. For all the options of a command, see the [Command reference](command-reference.md), or run `scriv-tools <command> --help`.

The examples use a project, `Notes.scriv`, in the current folder.


## Compile a project

To compile the Draft folder to one Markdown file, use this command:

```
scriv-tools project compile Notes.scriv -o Notes.md
```

The compile uses the compile format that the project used last. To use a different format, add `--format` with the name, file name or path of the format. See [Change a compile format](#change-a-compile-format).

A compile writes Markdown, so it stops on an output such as `Notes.docx`. Make that file from the Markdown, with a tool such as Pandoc. Without `-o`, or with `-o -`, the compile writes to stdout. The compile writes images only to a file: with `-o`, it puts them next to the file. With `-o -`, a compile that has images stops.

A compile to many files writes nothing while two file names differ only in capitals, or only in the form of an accented letter, because a disk can take them for one file. The error names the files and their items.

The compile writes nothing where a folder on the way to a file is a link that leads out of the output folder. It looks again before each file. Another program that makes such a link between that look and the write can still lead the write out of the folder.

The compile replaces each file that is there already at a path that it writes, also one that you changed by hand. To bring such a change into the project first, see: Bring changes to the compiled files back.

The compile leaves some placeholders as they are in the text, as Scrivener does. It lists each of them on stderr. To stop this list, add `--quiet-placeholders`.

The compile warns on stderr of each image that it does not find. The warning names the image, and the item whose text names it, so an image missing in two items gives two warnings. It warns in the same way of each text file that an include names and it does not find, and the include stays as written. `--quiet-placeholders` does not stop these warnings, and they do not change the exit status.

The text of a project can name an image or a text file anywhere on the computer. The compile takes a file from outside the project, and names each one in a warning. A file of the project can also be a link to a file outside it, such as in a clone. A warning names each such link, and where it leads. To stop on both kinds, add `--refuse-outside-files`, such as in a CI job. It stops on a path that the text names also where no file is there. `project compile`, `project uncompile`, `item read` and `item export` take this option.

With `--json`, they are in the JSON. A linked image whose file is not there compiles to `MISSING_IMAGE:` and its path. An `<$img:...>` stays as it is when it names no image of the binder and no image file. To clear a warning, put the image there, or correct its name or path in the item. An image that is there, but that scriv-tools can't read, stops the compile. So does an image whose disk gives no answer in 30 seconds, and the error names it. Connect the disk or change the link, then compile again.

The compile also warns of each item that uses a style which the project's list of styles does not have. A merge on GitHub can leave such an item, because GitHub runs no merge driver. So can a rebase or cherry-pick, where one side removed the style, because git then runs no hook that puts it back. The warning names the item and the ID of the style, since only the list holds the name of a style. The text compiles in no style. To clear the warning, add the style to the project again, or put the text in another style.

For the order of the compile, and what it writes for each part of a project, see [What the compile writes](concepts.md#what-the-compile-writes).

When the project or its format turns on a setting that the compile does not make, the compile warns or stops. A warning names the setting and its pane in Scrivener. It says what the compile leaves out, and names the items where the compile found the setting. The compile gives each such warning once, on stderr and in the `--json` warnings, and writes its files. A stop names the setting and its pane, and writes nothing. It also says how to get past the stop, or that no change to the project or its settings gets past it. A setting that is off, or at Scrivener's default, gives no warning. A setting only for a different output, such as print, PDF, Word or an ebook, has no effect on Markdown. The compile neither warns nor stops on it, and a save of the format keeps it as it was. A format's post-processing runs a script or a tool after the compile. The compile skips it, warns that it does, and writes its files.

A regular expression in the replacements uses the syntax of ICU regular expressions, and `\N{...}` in one matches a character by its name, in any case. The compile stops on a part of one that it cannot match as ICU does, and names that part. It also stops on a pattern that takes too long in a text, such as `(a+)+$`, which goes back over each of its choices. All replacements of a compile, plain ones too, share one limit of the steps that they take, and one of the text that they add. A compile that comes to a limit stops, and names the replacement. A search in the binder stops on such a pattern too. `\N{...}` matches the character with that name, as the ICU of macOS reads it. The name is the one that Unicode gives the character, in any case of its ASCII letters. An alias names no character, and neither does the name of a control or private use character. With the `x` flag, the compile passes over white space and comments in the name. The compile stops on a name that no character has. With the `w` flag, `\b` and `\B` match at ICU's word boundaries, as the ICU of macOS finds them. The compile stops on them only where a text holds the same 256 characters on each side of a boundary and of a place that is not one. Where a replacement ignores case, its text matches by full case folding. This holds for plain text, and for a literal string in a regular expression, as in ICU. So `ss` matches `ß`, and `ß` matches `SS`. A set in a regular expression, such as `[s]`, matches one character at a time.

The compile fills placeholders in two passes: one before the replacements, and one after them. Thus a replacement can also write a placeholder. The compile fills these placeholders:

* the auto-numbering of Scrivener;
* the placeholders of a document, such as its title, position, label, status, synopsis, keywords, custom metadata, targets, revision number and dates;
* the date and time of today;
* the word and character counts of the compile;
* the name of the compile group, and the number of documents in it;
* the placeholders of the project and of its author.

A `<$...>` that is not a placeholder of Scrivener stays as it is in the text. Examples are a typo, or `<$template_projectName>` from a project template. The page number, the page count, the number that restarts on each page, the page group titles and the media time also stay in the text, because Markdown has no use for them. The page number in Roman numerals stays as `<$p>`. The page group titles stay as `<$sectiontitle>` and `<$sectionparenttitle>`. The place where an ebook opens, `<$ebook_start>`, writes nothing. So do the placeholders that only ebooks, web pages and scripts read, such as `<$htmlref>` and `<$char_name>`. The compile warns of a placeholder that it fills in another way than Scrivener, and says how. It stops on a placeholder of Scrivener that it does not fill, and names the placeholder.

You can write the name of a placeholder in any capitals. A placeholder in capitals, such as `<$AUTHOR>` or `<$TITLE>`, writes its value in capitals. A document with no label writes `No Label`, and one with no status writes `No Status`.

The word and character counts, such as `<$wc>` and `<$cc>`, count the text before it becomes Markdown. The Statistics pane of the format chooses what they take in. With a format that has no Statistics settings, each count is 0. With Include all text on, a count takes in the compile group alone, with its placeholders filled in. With it off, a count goes from the start of the manuscript to the end of the compile group. It takes in each part of a document before the compile fills its placeholders in, so a placeholder counts by its name. A placeholder of a count always counts by its name. A mark such as a hyphen, a colon or an underscore between two letters or digits parts no word, so `4:00` is one word. Each line break, tab, bullet and image counts as one character. A footnote counts at its mark, so it runs on from the word before it. A comment starts a new line. The footnotes count only where all text or the main text does. The compile warns of a count that can differ from the one of Scrivener. Examples are the count of a numbered list or a linked footnote, and the characters of a text with a title or a caption. The words also warn where a mark other than a hyphen, or a colon between digits, joins two of them, such as an apostrophe. A count of the main text alone warns where the compile has a contents filter. Counts and targets have a mark between their thousands, such as `4,422`.

The dates, the times and the number words, such as those of `<$w>`, take the language and region that `LANG` gives. To set them, add `--language`, such as `--language fr-FR`. The dates and the times read as macOS writes them in that language, on each computer. GrimSpec goes by your computer's own languages instead, so its dates can differ. To make the two agree, choose a Language in GrimSpec, and give the same one to `--language`. The number words come from Unicode's CLDR, which has them for more than 80 languages. In a language that it has none for, such as Basque, the compile writes them in US English and warns. The field `V` of a date pattern writes the short name of the time zone, such as `usnyc`, which comes from CLDR too. The dates take the calendar of the language too, such as the Buddhist one in `th-TH`. The compile stops on a field of a date pattern that it cannot write in that calendar.

`<$include:Title>` in the text of a document puts in the text of the document with that title. In the prefix or suffix of a title or a layout, it puts in that document's whole section, with its heading and its footnotes. The compile stops where that document's layout places its suffix after the subdocuments. In a title, in the metadata, in a table cell and in an annotation it stays as it is. It also stays as it is where another placeholder gives the title. `<$include:notes/aside.txt>` puts in the text of a file, by its path from the folder that the project is in. The file is plain text in UTF-8, or RTF, and the compile takes in its text alone. It warns where an RTF file holds footnotes, annotations, comments or images. A link to a file on `<$include>` stays a link.

An `<$img:...>` can give the size of the image, such as `<$img:chart;w=400;h=200>`. Each is a whole number of points above 0. With a width or a height alone, such as `<$img:chart;w=400>`, the image keeps its shape. The compile reads the file for the other side, and rounds it to the nearest whole point. It stops where the file gives no size, as a PDF does.

Put `<$toc>` on a line of its own, and the compile writes a table of contents there, one entry to a line. Options of `project compile`, `item read` and `item export` choose what the list holds, how it nests and how it writes each entry. The project keeps none of them, so each command takes its own, or the defaults. A `<$toc>` that shares its line with other text stays as it is. With Generate HTML table of contents off, the compile writes nothing for a `<$toc>`, wherever it is. The compile stops on a `<$toc>` that is alone in a footnote, or alone in the value of a metadata field.

With `--contents headings`, the default, the list names each heading of the file, nested by its level. Contents Depth sets the deepest heading level that the list takes in, and a project with no Table of Contents settings takes three. With `--contents pages`, the list names the other files in the file's folder and below, in binder order. Each file takes the text of its first `#` heading, or the title of its first item when it has none. A folder below with a file that has a table of contents of its own is listed as that file alone. Only a compile to many files has pages to list: one with `--field`, or one of a project with a TargetFile field. `item read` and `item export` list pages from the files of the TargetFile field. A compile to one file stops on a list of pages.

`--pages-nesting` sets how a list of pages nests. With `binder`, the default, each page nests as its first item nests in the binder, as an ebook's contents nest in Scrivener. `--pages-depth` limits how many levels the list takes in, and leaves out the pages further down, as Contents Depth leaves out headings. With `headings`, each page nests by the level of its top heading, and the list leaves out a page whose top heading is deeper than Contents Depth.

With `--contents-links yes`, the default, each entry links to its heading or its file. With `no`, each entry is its text alone.

With Use flat table of contents on, no entry nests. With Bold top-level items on, the entries at the top of the list are bold. The list leaves out the sections of a layout that has Hide entry in HTML table of contents on, and each heading with no text. The list has no title of its own. The compile warns of a Table of contents title that you changed, unless a heading in the section of the list shows it.

> **Note:** Coming from Scrivener - Scrivener's compile writes nothing for `<$toc>` in MultiMarkdown. scriv-tools fills it, and writes nothing only with Generate HTML table of contents off. Scrivener also writes struck-through text as plain words in every format. scriv-tools writes `\~~text~~` in a format for GitHub's Markdown. Its options and the TargetFile field go beyond Scrivener, which has no list of pages, no setting for links and no compile to many files. scriv-tools reads the ebook's Table of Contents tab for its list. Center body text of HTML table of contents has no effect on Markdown. Scrivener's manual says only that post-processing keeps its values while it is off (L&L manual 24.22, Processing). scriv-tools keeps the values of every compile setting that is off, Convert to plain text and Add indent per outline level too (L&L manual 24.13, Transformations).

To fill the author placeholders, give your name with `--author`, `--author-first-name` and `--author-last-name`. The compile uses these names where the compile metadata has no author.

### Compile for another file type

A compile format can be for LaTeX, a web page, OpenOffice, PDF, Word, DocBook or ePub. The compile writes the Markdown for that file. Another tool, such as MultiMarkdown or Pandoc, makes the file from it.

To choose the file type, add `--file-type`:

```
scriv-tools project compile Notes.scriv --format Site --file-type mmd-latex -o Notes.md
```

Here, `Site` is a compile format that has the file type LaTeX.

Without `--file-type`, the compile chooses the type in this order:

1. `mmd`, plain MultiMarkdown, where the format has it.
2. The one type of Markdown that the format has.
3. The current file type of the project, where the format has it.

If none of these gives a type, the compile stops, and names the types of the format. With `--file-type` and no `--format`, the compile uses the format that the project last used for that type. A compile never changes the format or the file type that the project keeps. To change them, use `format use`.

The file type changes these parts of the text:

* Page breaks - LaTeX and PDF take a line of LaTeX, and each other type takes a `----` line.
* Front matter - a front matter folder that is only for one file type goes into the compile for that type.
* Syntax - the three Pandoc types take the syntax of Pandoc. The other types take that of MultiMarkdown, except `mmd`, which follows the setting of the format.
* Annotations - `mmd`, `mmd-html` and `pandoc-epub` can take annotations in HTML. Each other type takes the markers of the format.

For each type but `mmd`, the compile says on stderr that it wrote Markdown. For a Pandoc type, it names each setting of the project or the format that it leaves to Pandoc. It warns of each LaTeX option that the format sets, and of a setting for Pandoc syntax or HTML annotations that the type does not take.

### Compile part of the project

To compile part of the project in place of the Draft folder, add `--group` with the compile group:

```
scriv-tools project compile Notes.scriv --group 'path:Draft/Part One' -o part.md
```

Replace `Part One` with the title of a folder in the Draft folder. The compile group is one of these, as the Compile menu of the Contents tab offers them:

* `draft` - the Draft folder.
* A selector, `id:<ID>` or `path:<binder path>` - one folder in the Draft folder, or one document there with documents inside it.
* `selection` - the items selected in the binder, as the project saved them.
* `collection:<title>` - a collection, such as `collection:Search Results`. A collection is a flat list of its documents, each one once. A search takes what it finds, in binder order.

The project keeps the options of each kind of group, which the compile panel sets. A folder or document takes Treat compile group as complete manuscript and Include text of containing group. A collection takes Treat compile group as complete manuscript. A selection takes Include subdocuments. The project also keeps the group that the compile panel showed last. A compile without `--group` takes that group, or the Draft folder where the project keeps none. It names the group that it takes on stderr, or in the `warnings` of `--json`. To compile the whole Draft folder whatever the project keeps, give `--group draft`, as a build that needs each page does. Where the project no longer has the group that it keeps, the compile stops, and says so.

A collection without Treat compile group as complete manuscript has no front or back matter. Its numbers and counts go by its own documents. A collection or a selection can hold items outside the Draft folder, and the compile takes them. The compile stops on an item in the Trash, and on an item that it also takes as front or back matter, and names the item. It leaves out the Draft folder itself, whose own text never compiles, and warns of it.

A compile with no document in it stops, and says that there is nothing to compile. It gives the next step, such as another filter or another compile group. Front matter alone still compiles.

### Filter the documents that compile

The contents filter of the project keeps the documents that match it, or leaves them out. It goes by one of these:

* Label or status - one label or status, or none. A document with neither matches No Label and No Status.
* Collection - the documents that a collection lists.
* Search Results or a saved search - the documents that the search finds. The project keeps the search and not what it found, so the compile runs the search again. It takes the text of an Exact Phrase search as typed. A straight single quote in a search also finds a curly one. A word such as `mdate:7d` finds the documents that changed in the last seven days, and `cdate:2026` those made in that year. Find Duplicates keeps only the documents that hold the same as another one that the search finds, and leaves out those with no text. The compile stops on Find Duplicates with Title in Look in, and on words and a date in one Any Word search, since it does not know which documents they find. A regular expression that takes very long holds up the compile, which has no time limit.
* Current Selection - the items selected in the binder, as the project saved them, without the documents inside them.
* List or checkbox field - one option of the list or none, or Yes or No. A checkbox that nobody changed has the default of its field.

The filter does not change the front and back matter. The compile warns when the project no longer has the value that the filter goes by. It also warns of a document whose label or status is gone, and of a checkbox that holds neither Yes nor No. The compile takes each type of filter that it does not know as a filter on the current selection, and names the type in a warning. It stops when it cannot tell what matches, and names the setting and the reason. Examples are a search of the binder selection only, and a selection that the project did not save.

### Write one file for each value of a custom field

To write one file for each value of a custom field, add `--field` with the ID of the field:

```
scriv-tools project compile Notes.scriv --field targetfile -o .
```

* Items with the same value go into the same file.
* The value gives the path of the file under the `-o` folder. A value that leads out of the folder, such as `../notes.md`, stops the compile before it writes a file. So does a folder in it that is a link out of it, and an image whose name leads out of it.
* A value that does not end in `.md` or `.mdx` is a folder. Each item with that value goes into a file of its own in it, named after its title in kebab case. An item called Getting Started with the value `docs` goes into `docs/getting-started.md`. The name keeps the letters and digits of every script, and drops the rest.
* A link between items goes to the file of the item.
* An item with no value goes into no file. The command lists it.
* Where a title gives an item a file that another item is in too, the command warns once, and names the items. It gives no warning where each item names the file by its path. It gives none either for an item under the one with the title.
* A file that the system does not write, such as one with a name longer than the disk allows, stops no other file. The command names it at the end, and exits with status 1.
* The format's Document suffix ends every file. With `--suffix-files last`, it ends only the last file, in compile order.

A project with a Text custom field titled TargetFile compiles to the files that field names, with no `--field`. Scrivener gives that field the ID `targetfile`, and keeps the ID when the field takes another title, so the field names the files under any title. The project keeps no other choice of files. `--field` chooses another field for one compile, and `--one-file` compiles it to one file. A TargetFile field of another type stops the compile, and says how to correct it. A project with no TargetFile field compiles to one file. `item read` and `item export` take the compiled text of an item from the file that holds it.

### Write lists and tables in another style

The compile writes a bulleted item with `*`, each level of a list four spaces in, and five dashes under the heading of a table. To write them as your files have them, give the style:

```
scriv-tools project compile Notes.scriv --field targetfile -o . --list-mark - --list-indent marker --table-dashes heading
```

* `--list-mark` and `--number-mark` give the mark of a bulleted and of a numbered item.
* `--list-indent` gives the spaces of each level. `marker` lines an inner list up with the text of the item above it. Each value also keeps the indent of an inner item in a list style, such as Bullet List.
* `--table-dashes` gives the dashes under each heading: a count, `heading` or `columns`. `columns` also pads the cells, so that the columns line up on a screen. An emoji and a Chinese, Japanese or Korean character take two places there.
* `--left-colons` and `--dash-spaces` turn off the colon of a left column, and the spaces beside the dashes.
* `--looks-around-code yes` puts the marks of bold, italics and struck text around the code in that text too. By default, the marks close before the code and open again after it.

Give `project uncompile` and `item ingest` the same options. `item ingest --dry-run` names the ones that most files of a folder have. The project keeps none of them.

### Check the compiled files against git

To compare the compile with the files that git has staged, add `--check`:

```
scriv-tools project compile Notes.scriv --field targetfile -o . --check
```

`--check` writes nothing, and takes no `--dry-run` or `--json`. When a staged file is different, or git does not track a file that the compile makes, the command says which on stderr. It then exits with status 6. When `-o` is in no git repository, the command stops with status 2. A compile to many files, by `--field` or by the saved `filesBy`, and `--check` need `-o` with a path.

### Bring changes to the compiled files back

A person or a tool can change the compiled files in a repository. `project uncompile` brings each change back into the project. It compares each file with the compile of the project as git last committed it, so the project must be in a git repository. It stops at a compiled file, or a new one, that is not in UTF-8, and saves nothing.

The command stops on a contents filter whose documents change with no change to the project. These are a filter on the current selection, and a search that counts back from today, such as `0d`. Nothing then says which documents the files came from. `item ingest` stops on them too.

The command also stops where the project uses another compile format or file type than at the last commit. Nothing then says which one wrote the files. Give the format that wrote them with `--format`, or the file type with `--file-type`.

A commit can also hold files that a compile with another format or type wrote. The command compares each file in the commit with the compile of the committed project. Where one differs, it compiles the committed project with each other type and format of the project. If one of these gives exactly the files in the commit, the command stops, and names the options to give. If none does, such as after a commit of an edited file, the command goes on. The check cannot see a file that someone edited after a compile with another format or type. Each extra compile takes about as long as a compile of the project.

`item ingest` by the rules of the Source step makes both checks. It compares only the files that it reads, with the compile before the nodes of After Compile.

1. See where each change maps, with no change to the project.
2. Bring the changes back, and save the project.

The commands for steps 1 and 2:

```
scriv-tools project uncompile Notes.scriv -o Notes.md --dry-run
scriv-tools project uncompile Notes.scriv -o Notes.md
```

Give `-o` as `project compile` takes it: the compiled file, or the folder of a compile to many files. The command stops where the folder is not there, or holds none of the compiled files. It then changes nothing.

Where you renamed or moved a compiled file, the command offers to give its page the new path, with a fix for each file. You need no `git add` for it. Where git knows of the move, the page takes the new path with no question.

A compiled file that went takes its pages along: they move to the Trash. The command names the pages and asks first. In a script, or with no terminal, give `--yes`:

```
scriv-tools project uncompile Notes.scriv -o docs --yes
```

* The command prints a line for each change: its file, the part of the project that it belongs to, and where it maps. A change of several blocks, such as a new heading and its text, gives one line.
* It makes each change that maps back. That is the title, text, footnotes, synopsis or notes of an item, a row of the Metadata tab, a new document for a new heading, or the TargetFile of each item of a moved file.
* Where you changed a heading and the text under it together, the item can be renamed, or replaced by a new document. In a terminal, the command asks which. To leave the item as it is, answer 3, or give `--no-input`. Ctrl+C at the question stops the command. It then changes nothing, and exits with status 1.
* In MultiMarkdown, the compile labels each heading that repeats an earlier one, such as `# Notes [ref1]`. To rename such a heading, change its words, and leave the label or take it out. The next compile writes the labels again.
* Where a whole section went, the command asks which fix to make. It offers to move the item to the Trash, and to turn its Include in Compile off. It offers each one only where the project then compiles to the file.
* Where one setting keeps a change out, the command offers to set it. Such a setting is an option or a replacement row to turn off, a setting of a layout or a style, or the TargetFile of the file's items. The command tries each fix first, and offers it only where the project then compiles to the file. It changes a compile format only where the project holds it. The words of the fix give the number of other compiled files that change, and name the first. Compile the project to write those files.
* Where a change can be of more than one item, the command names the items and leaves the change out. Two items can have the same words side by side, and the file no longer has one of the two lines. New words can also stand right below one item, where the whole section below it went. To take such a change in, make it in the item in the project.
* A line that a section layout writes beside an item, or a separator, can have other words in the file. Nothing then tells whether that is the text of the format with other words, or text of the item. So the line stays out, with any other new line right beside it, and the command says why. A line of the format that moved stays out too. To take the words in as text, put them in the item in the project. Where new lines repeat a line that a section layout writes, such as in a whole new section, they stay out too. To add the section, add an item in the project. A whole block of your own inside the text of an item comes in, such as a `::: tip` block where the layout writes `::: note` and `:::`.
* New text between two sections with no heading can be the end of the one or the start of the other. It comes in, and the command names both items. If it is in the wrong one, move it in the project.
* The command compiles the project with the changes. Where an item would get other words than its own lines of the file have, the change to that item stays out, and the command names the words.
* Each section that went has a question of its own. So you can move one item to the Trash, and turn Include in Compile off for another. Where a section held another one that went too, its question says what happens to the inner one. Where a fix changes other compiled files, its words give their number and name the first.
* Where more than one style fits a text, the command tries each one. It takes the only one that compiles to the file, and asks where more than one does.
* Where a setting wrote the text that you changed, the command offers to change the setting to the new text. Such a setting is a prefix, a suffix or a separator of a layout, a separator or the Document suffix of the format, or the With column of a replacement. It can also be a metadata value of the format, or a field of the Metadata tab. The words of the fix name the setting, its old text and its new text. They also name each other compiled file that changes. The command does not offer the fix where a placeholder or a replacement wrote part of the new text.
* With no terminal, with `--dry-run` or with `--no-input`, the command names each choice that waits, and gives each fix an ID. To make a fix, run the command again with `--fix ID`. Put a comma between two IDs, or give the option again. You can give all the IDs that one run names together, in any order. Where one answer rules out another, the words of the fix say so. An ID holds for one fix of one choice. It stops when the text that the fix acts on changes, in the project or in a file. It stops too when the fix would change other files. Where one setting keeps changes of several files out, its choice is for them all. The command stops at an ID that names no fix, and at two fixes for one change. It then changes nothing.
* A link that you type to another compiled file, or to a heading of an item, comes back as a link to that item. The path can be relative, and can hold escapes such as `%20`. It can name the old or the new path of a file that you moved. It can also go to a new file or a new heading of the same edit. A link that you type in a footnote comes back the same way. A link to a page outside the project stays a plain link, and so does a link to a heading that you typed in a text.
* Where a link can go to more than one item, the command asks which. An example is the path of a file that holds two items, in a format with MultiMarkdown syntax. With Pandoc syntax, the path fits the item at the top of the file, and each item there with no heading. The command also asks where a path fits an item only in other capitals. You can pick an item, keep the link as written, or leave the change out. The question says why the command asks. A link that you do not touch keeps its item.
* A new file that holds a link with a title, such as `[text](page.md "Title")`, stays out. A project has no place for the title.
* Where a layout writes titles in capitals or small letters, a file does not show the case of a new title. The command asks which title the new document takes. It asks only for a heading in the case that the layout writes. Any other new heading in such a layout stays out, and the report says why.
* Where the compile writes a new heading the same at more than one place in the binder, the command asks where it goes. A layout with a fixed Number of hashes does so. The subdocuments of the item before the new heading can have to move into the new document. The command always asks before it moves them.
* Where the compile does not convert links, a link of the project is only its words in the file. The link goes where its words go, and a new link that you type in the file comes in. The command names a link that goes out, asks about one that it can't tell, and follows the same rules as `item ingest`. See [Put a file in again](#put-a-file-in-again).
* With `--no-input` or with no terminal, a change stays out where it holds a link or a heading that can go to more than one place in the binder. The report says why. A new file with such a link stays out too.
* Before it writes new text over an item's text, it takes a snapshot of that text, titled "Pre-Uncompile Overwrite". See [Take and delete snapshots](#take-and-delete-snapshots).
* Raw markup that the project holds, such as HTML, takes a change to its words. Lines can come or go inside it. A block of raw markup comes in new, or goes whole, where a list item holds it. Any other such block stays out, and the report says why. In an MDX file, code and an element come in and go, where the compile format has a raw markup style. In a format that writes each paragraph on a line of its own, a line that comes at the end of HTML stays out too. It can be part of the markup or of the text.
* A new Markdown file in the output folder comes in last in the Draft folder. Each of its items takes the file's path as its TargetFile.
* A file that the project doesn't own, such as a `README.md` that a person writes, stays out where the `ignore` setting of the Source step matches it. See [Classify a folder of Markdown files](#classify-a-folder-of-markdown-files).
* The items of a file that the repository no longer holds move to the Trash. The command never deletes an item.
* Where the project changed the same words, or the same row of the metadata, the project's words stay. The command says so.
* A change that cannot map back stays out of the project. The command says why, and names the fix to choose where there is one. Where a fix needs a new text and the command does not offer it, you make that change yourself. A fix that is a setting of Scrivener's compile panel names it as the panel does, and cites the section of Scrivener's manual that covers it. An example is a title that you rename in a layout that writes titles in capitals, since the file does not show the title's case.
* Windows line ends and a byte order mark in a file are no change. The number of a footnote is no change either, since the compile numbers the footnotes again.
* A linked footnote stays linked. Its marker stands where the words that link to it end. If you move the marker, the nearest word before it links to the footnote. If you take out the marker and the definition, the footnote goes from the inspector too.
* A paragraph that only wraps at other places is no change. Each new wrap joins the line before it, also in a paragraph with new words. The command names the file, with the count of these lines and the first one, and that is no failure. It does not name a line that a tool after Write wraps in the same way. In a format that writes each paragraph on a line of its own, each line is a paragraph, and a new line end parts one. There, an empty line between two paragraphs comes in as an empty paragraph, so the project compiles to the file.
* A comment goes with its words. The compile leaves comments out, so the words alone show where one goes: to another item, a new document or a new file. A linked footnote goes the same way. A paragraph that moves whole takes its comments with it. Else the same word on each side of the comment's words shows the place, also where an edit changed the comment's words. One same word beside them shows a place only at an end of the paragraph. The words then stand at that same end in both, and in no other changed paragraph. A comment stays in a paragraph that you edit in its place, and in one that you split. The command asks there only where another changed paragraph has the comment's words too. The command names each comment that goes to another item. Where no place is sure, the command asks which words the comment is on. One of the fixes takes the comment out. Two comments never take one place. With no answer, no place changes, and the comment stays on its words. Where no place can hold a comment, it goes out of the project. The command names it with its whole text, and says why, also with `--dry-run`. Where its old item goes to the Trash or out of the compile, that item keeps the comment, and the new place gets a copy.
* Front matter holds no footnote. Where you type the mark of a footnote in it, that change stays out, and the report names it. A mark that has no definition in the file is text, so it comes in.
* A new list comes in as a list of the project, with bullets or numbers, and with lists inside it. Items beside each other in the file are items of one list. Where a numbered list starts again at 1 right after another, Markdown reads the two as one list. The words come in, the numbers go on from the first list, and the report names the new number. That is no failure. To keep two lists, put a paragraph between them. The empty lines between the items of a new list come in with it.
* These lists stay out, and the report says why, and what to change in the file. They are two lists of one kind side by side, and a list inside a quote. A new list stays out where an item holds a table, a heading, a line, HTML or a quote of more than one paragraph. So does one with an item that starts with another block, such as code. In the compile of a `.scriv`, a list that starts from a number other than 1 stays out. So does a second numbered list inside a list.
* A new paragraph, a new block of code and a new quote in a list item come in, each in the style for its place in a list (see [Take Markdown files into a project](#take-markdown-files-into-a-project)). A command that finds no such style in the project adds it.
* Where the compile writes an inner point of a list with no indent, the point keeps its level in the project, also where you change its words. The report names each point whose level the file can't show, such as a new one. That is no failure.
* A list that you turn from bullets to numbers, or back, comes in. It takes the project's style for a list of that kind.
* In an item of a list that the project holds, a table, a heading, a line across the page or HTML comes in as raw markup. So does a quote of more than one paragraph, and an item that starts with a block, such as code.
* An item that starts with a list comes in as raw markup, also in a new list. A project has no item with no words above another item.
* An alert that no style of the format writes comes in as raw markup, as an ingest takes it. An alert of more than one paragraph is such an alert.
* A new table comes in as a table of the project, also beside another table. Each column lines up as the line under the table's first row says. A column with no colon there starts at the left. A row with fewer cells than the first row gets empty ones. A change to how a column of the project's table lines up comes in too. It changes each paragraph that lined up as the column did. A paragraph of a cell with an alignment of its own keeps it.
* Some tables stay out, and the report says why, and what to change in the file. They are a table with struck text where the format writes no marks for it. They are also a table with code that is bold or italic, where the marks of bold go around no code. A table with a row of more cells than the first row stays out too. So does one with text that is bold and italic at once, unless its marks are `***` and a style of the format writes them. The GitHub format of a new project has such a style. A table with a space that Markdown keeps at the start of a cell, such as a no-break space, stays out too. So does a table inside a quote.
* An HTML tag in a sentence or in a table cell needs a character style of the format that writes its text as it stands. With no such style, the tag stays out. `item ingest` gives the format that style, and `project uncompile` does not. A `<br>` in a table cell comes in without it.
* A table with a footnote, an annotation or preserved text in a cell takes changes to its other text. The file shows no annotation where Remove annotations is on. Such an annotation stays between the words beside it. Where the words on both sides of it change at once, the change stays out, and the report says so.
* A link title and curly punctuation that the format makes plain stay out. The report says what to change. So do the marks of a link that is bold or italic as a whole, where they are not at the place that the compile gives them. That place is inside the brackets. Where the marks go around code, it is around the link.
* An empty line that you put between the items of a list that the project holds, or take away, stays out too. The report names it. To change those lines, change the spacing of the items in the project.
* An empty line that you put anywhere else, or take away, is no change either. The project keeps the lines that it had. The command names the file, and the first line where the compile writes more empty lines or fewer. That is no failure.
* A footnote that moves between two items changes both items. Where one of them can't take its change, neither changes, and the report says so.
* A paragraph that moves to another item, or into a new document under a new heading, changes both places. Where one of them can't take its change, neither changes, the paragraph stays where it was, and the report says so. A paragraph moves where both places have the same words.
* A sentence that moves between paragraphs, items or files changes each of its places, or none. So does text that moves into a new file. Where the change at one place stays out, the other places stay as the project holds them, and the report says so.
* Where a section went and waits for you to pick a fix, the item that took its text keeps the text. The report names that item. The project holds the text twice until you pick a fix.
* A paragraph that you move and change can look like two changes. Only one of the two places may be able to take its change. The command can't tell what you did where the two paragraphs share most of their words, or a word that stands at no other place. In a terminal, it shows both paragraphs and asks. Answer 1 for two changes, and the command makes the one that maps back. Answer 2 for one move, and neither place changes. An empty answer and Ctrl+D are answer 2, and Ctrl+C stops the command. With `--no-input` or with no terminal, neither place changes, the command makes the other changes, and it exits with status 1.
* A placeholder stays where your change leaves the words that it writes, also in a paragraph or a footnote that you move. A paragraph that you type takes no placeholder, even where its words are those of one, and a paragraph that you edit in its place keeps its own. Where you change those words, or join two paragraphs with placeholders into one, the change cannot map back, and the command says why.
* A paragraph or a footnote with a placeholder that you move to another item changes both items, or neither, also where it trades places with a paragraph of that item. Where its placeholder writes other words in the other item, such as that item's title, neither item changes, and the command says why. Where the other item can't take your change for a reason of its own, it gives that reason, and the first item says that the paragraph moved. Where you also change the words around the placeholder's words, neither item changes, and the command says why.
* Where the command can't tell the metadata block in the file, it changes no row of the Metadata tab, and says so. To take rows out, take them out of the block, and leave the block in the file.
* When the one file of a compile to one file went, the change cannot map back. The project's items stay as they are.
* With `--dry-run`, the command changes nothing. It exits with 5 where the project changed the same words as a file. It exits with 1 where a person has to check a link, as the run does. Else it exits with 6 where a file has a change that the project does not have.
* The command gives no warning of a missing image. It compiles the last commit only to compare the files with it, and `project compile` gives the warning.
* A change that the project already has is nothing to do, also before you commit the project. A run and a dry run then say nothing of it, and exit with 0. The same is true where the project has a change of its own in the same item. The project has a change where it has the same words at the same place, with the same looks. Where only the words are the same, or the place is in doubt, the command still names the change.
* Before the command writes, it checks that the project, the compiled files and the last commit are as it read them. Where one changed, such as while a question waited, the command names it, writes nothing and exits with 1.
* At the end, where no change stays out, the command compares the compile of the project with the files. Where they differ, it names the first file and line. Where a file differs only by the backslash before a star or an underscore, a line of its own says so. A dry run compares them too. It exits with 1, or with 0 where only a change of the project or of a tool makes the difference.

Text that a style fits that writes no text of its own, such as a list item, comes back in that style. To bring it back in no style for one run, add `--fitting-style no`. See [The compile rules](library.md#the-compile-rules).

Two settings of the Source step answer for a new heading, so the command does not ask:

* `newTitleCase` - the case of a new title, where the layout writes titles in capitals or small letters. With `as-written`, NEW PART comes back as NEW PART. With `title-case`, it comes back as New Part. With `sentence-case`, it comes back as New part.
* `newHeadingPlace` - the place of a new heading, where more than one place fits. With `inside`, it goes under the item that it follows. With `beside`, it goes right after that item, in the same parent. With `top`, it goes after the outermost item above it that fits. For example, a new heading follows Scene, which is in Chapter. It goes in Scene with `inside`, after Scene with `beside`, and after Chapter with `top`. The command still asks where the place does not fit the heading.

The command pairs each file that went since the last commit with the file that came in its place. The `movedFiles` setting of the Source step says how. The commands of scriv-tools take the defaults. It has these fields:

* `compareWith` - what the last commit is compared with. With `index`, the default, a move counts after `git mv`, or after `git add` of both paths. With `working-tree`, a move counts at once. A new file that git ignores does not count, and neither does a file of another repository inside the folder.
* `likeness` - how alike two files must be, in percent, to pair. The default is 50, as in git. Files with the same bytes always pair first, where one went and one came. Where more than one did, the command asks of each new file which old file it is, unless the project already holds the move. With no answer, the new file stays out, and the items of the old files stay. The exit status is then 1. Two files of one name that no other file has pair next. They must be alike by the percentage halfway to 100, which is 75 with the default. With 100, only files with the same bytes pair.
* `limit` - the rename limit. When more pairs of files are left than its square, the command compares only files with the same bytes or the same name. The default is the `status.renameLimit` of the repository, else its `diff.renameLimit`, else 1000, as in git. With 0, there is no limit.

Where the `status.renames` of the repository, or else its `diff.renames`, turns renames off, no file pairs.

Of git's line-end settings, `working-tree` follows only `core.autocrlf` at `true` in the config of the repository. The command does not read a `core.autocrlf` in your own git config, or an `eol` in `.gitattributes`. A file with Windows line ends then reads as other bytes than the last commit holds, so it can fail to pair. To pair such files, set `core.autocrlf` to `true` in the config of the repository, or use `index`.

With `working-tree`, a new file of 2 GiB or more is too large to read. It pairs with no file, and the command names it.

To change a setting, give it in the `source` of the model's `order`.

### Read one item

To see the compiled text of one item, name it to `item read`:

```
scriv-tools item read Notes.scriv 'path:Draft/Chapter 1'
```

To see the notes of the item, add `--notes`.

### Change the choices of the compile panel

The compile panel keeps choices for the project that apply to all compile formats. These choices tell which items the compile includes, what it removes and converts, the metadata, the replacements, and the table of contents. It also keeps the front and back matter of each format.

1. Write the choices to a file.
2. Change the file. You can keep only the parts that you change.
3. Give the file to `project choices --set`.

The commands for steps 1 and 3:

```
scriv-tools project choices Notes.scriv > choices.json
scriv-tools project choices Notes.scriv --set choices.json
```

Some projects have no contents settings or metadata settings, such as a project from the APA starter. For such a project, the compile includes all the included items of the Draft folder. It uses the file name of the project as its title. A change to the contents settings first gives the project the contents settings of a new project. A change to metadata settings that the project does not have stops.


## Edit text

1. Export the items to two files.
2. Change the text in the Markdown file. Do not change the compiled text.
3. Import the changed file, with the same selector.

The commands for steps 1 and 3:

```
scriv-tools item export Notes.scriv 'path:Draft/Chapter 1' -o chapter-1
scriv-tools item import Notes.scriv 'path:Draft/Chapter 1' chapter-1.md
```

The export writes `chapter-1.md` and `chapter-1.json`. To change what Markdown cannot show, change `chapter-1.json` and import it. See [Export files and the compiled text](concepts.md#export-files-and-the-compiled-text).

To give the Markdown form on stdin, write `-` in place of the file, such as `item import Notes.scriv 'path:Draft/Chapter 1' -`.

The text must be in UTF-8. `item import` and `item ingest` stop at a file in another encoding, and name it with the reason. An ingest by the rules of the Source step leaves out such a file, names it, and takes the others in. A byte order mark of UTF-8 does not come in.

When the item changed in the project after your export, `item import` does not write it. To keep that change, export the item again and edit the new file. To replace that change with your file, add `--force` to `item import`. `--force` works only for whole items. When your file holds only a part of an item, export the item again.

### Add a picture

To put a new picture in an item, write it in the exported Markdown file with the path of its file:

```
![A chart](<~/My pictures/chart.png>)
```

The angle brackets are for a path with a space. The path can be a full path, or start with `~` for your home folder. A relative path starts from the folder that the project is in. `item import` puts a copy of the picture in the project. The picture must be a PNG or JPEG file of 100 MB or less.

On Windows, write the path with `/` in place of `\`, such as `C:/Pictures/chart.png`. Markdown takes a `\` before a punctuation mark out of the text.

The command names each picture that it reads from outside the project in a warning. To stop on such a picture, add `--refuse-outside-files` to `item import`.

### Edit one part of an item

To export only the text under one heading, add a text form to the selector. Use the same selector for the import:

```
scriv-tools item export Notes.scriv 'path:Draft/Chapter 1' heading:Setup -o setup
scriv-tools item import Notes.scriv 'path:Draft/Chapter 1' heading:Setup setup.md
```

### Use the style names of your project

Export and import use the names that Scrivener gives its styles. The headings come from the stylesheet of the project. Your project can use other style names for a quote, a code block, a code span, bold or italic. Write these names in a JSON file:

```
{"quote": "Aside", "code": "Code Example"}
```

The keys are `quote`, `code`, `codeSpan`, `strong` and `emphasis`. Give the file to `item export`, `item import`, `item ingest` or `format copy` with `--mapping`.

### Type placeholders and code

* Type a placeholder, such as `<$n>`, as the text holds it. The compile fills it in.
* To keep a placeholder as written, type one backslash before its `<`. The compile writes it without the backslash. Before the `linkID`, `include` and `np` placeholders, it keeps the backslash.
* In a code span, each character stays as you type it, also backslashes. So does each character in the style that the code blocks setting names, and in a style that treats its text as raw markup.
* A fenced Code Block style without raw markup does not keep each character. When the compile converts rich text to MultiMarkdown and escapes special characters, it escapes each mark that Markdown reads, as it does in other text. The Code Block of the GitHub and MultiMarkdown formats that `project new` makes treats its text as raw markup.

### Put code in a language

A code fence with a language, such as `ts`, gives a paragraph style for that language, such as `Code Block ts`. The style has the look of Code Block, but no keyboard shortcut. A project with no Code Block style first gets one, with the look of the Code Block style of Scrivener. Each compile format of the project whose Code Block has a fence on a line of its own also gets the new style. The format writes the language after the first fence. A new fence for the Code Block style of a format goes to each of its language styles. See [Code blocks and their languages](concepts.md#code-blocks-and-their-languages).

A format that lacks a language style that the project already has gets it in these conditions:

* An import writes code in that language.
* `format import` or `format copy` takes the format into the project.
* `format style` adds or changes the Code Block style of the format.

A language can have only ASCII letters, digits, and the characters `+`, `-`, `_`, `.` and `#`. The language becomes the name of a style.

A fence can say more than a language, such as `js [vite.config.js]`, `js twoslash` or `rust,ignore`. Such code goes in one paragraph style, Code Block with Fence Line. The first line of the block holds the language and the words, in the character style Fence Line. The compile writes that line right after the first fence. To change the words, change the line. A project with no such styles gets both.

Keep the first line when you edit the code. When you delete it, the next line takes its place, and the compile writes that line of code on the fence. The compile then warns, and names the document and the line. To correct this, put a line with the language and its words before the code. Then give the line the Fence Line style. Put no backtick in the line, since Markdown reads no code block after such a fence. The compile warns of one.

In a list item, such code goes in the style Code Block with Fence Line in List, and its first line in the character style List Fence Line. That character style writes the first fence. When you delete the line, the code has no fence, and the compile warns of it. Put the line back, in that style.

`item import` and `item ingest` do not write an item with a fenced language in these conditions. The command names the cause, and what to change:

* The Code Block of a compile format starts each line with a tab, and has no fence.
* The Code Block of a compile format has no fence on a line of its own.
* The Code Block of a compile format has no line break after its fence.
* A compile format of the project lacks the style for the language, and has settings that scriv-tools does not know. The command names the format and the settings.
* The project has a style with the name of the language, or with the name Code Block with Fence Line, but that style is not a code style.

The first four conditions apply only to a language that has no style in the project yet. For `item ingest` and `project uncompile`, they apply only to the format that the compile uses. The command leaves each other format as it is, and a warning names the format and the cause.

`item import` also does not write an item where a code fence comes right after a code block in the same language. The same is true where both have no language. Nor does it where both have words after their language. The project keeps their lines in one style, so they would compile as one fence. Join them, or put a paragraph between them. `item ingest` stops at such code too, in a project with no Source step settings.

A style for a language exports as a fence only when it has these properties:

* It has no keyboard shortcut.
* Its next style is the same style.
* It has the type of the Code Block style.

Any other style with such a name exports as a plain paragraph with that style.

In the output, a line of backticks in fenced code can end the fence too early. This occurs when the line is as long as the fence, or longer. The compile gives one warning for each document, at the first such line. To correct this, give all the fenced code styles of the format one fence. Make that fence one backtick longer than the longest line of backticks in the compile.

### Know what import does with formatting

* A paragraph whose words you change keeps what Markdown cannot show, such as a Note style. `item import` finds each paragraph again by the words that it shares with the old paragraph.
* A new paragraph gets the font, size, colour and paragraph settings of the plain paragraph before it. It is bold, italic, underlined or struck through only where its own text says so.
* A new paragraph right after text that is right above a list gets space before and after it, so it compiles as a paragraph of its own. So does one right after an MDX `import` or `export` line. The text beside it stays as it is. Where the paragraphs around it have no space between them, it gets none.
* The spaces at the end of a paragraph or a footnote stay as the project has them, where its last word is the same. An editor that trims the lines of the `.md` file takes none out. Spaces that you type at the end of a line do not come in. A paragraph that you only move keeps its spaces. To change them, use the JSON form.
* A table cell keeps the spaces at its start and at its end, on each side where the word stays.
* A line that wraps in the Markdown form joins the line before it with a space. Chinese, Japanese, Thai and the other scripts that write no spaces join with none.
* A line feed in the text of a paragraph in the `.json` form becomes a line break. In a paragraph that you add, it starts a new paragraph in the same style.
* A line break at the end of a paragraph does not show in the Markdown form, as Markdown has none there. It stays in the project.
* A line break in a table cell shows in the Markdown form as a space, as Markdown writes a cell on one line. It stays in the project.
* A line break in code shows in the Markdown form as the end of a line. The lines that were one paragraph stay one paragraph.
* A look, a link or a footnote in code shows in the Markdown form as plain code. It stays in the project. A change to the words of such a footnote stops the import.
* Text that leaves a character style, such as a code span, gets the font, size and colour of the nearest plain text. It does not get the bold, italic, underline or strike of that text.
* New words under a heading go into the empty paragraphs under it first, in their style. So an empty section takes its first text in the Markdown form.
* When you change the words of a link and keep its address, the new words keep the underline and strike of the link.
* Text in a document that has no plain paragraph gets its font from the project's own formatting while Use different default formatting for new documents in this project is on. Otherwise it gets its font from the nearest plain text in the project. With no plain text in the project, it gets its font from the formatting the project stores, which holds the app's formatting when the project was made.
* Bold and italic in a list item stay in the list style of the item.
* The line under the first row of a table says how each column lines up, such as `:-:` for the centre and `--:` for the right. The export writes `-` there, which keeps each column as it is. In the JSON form, a table cell that does not start at the left has an `alignment`.
* A table with merged cells takes a new row only at its end. It loses only a last row that no merged cell reaches. The import refuses any other change to its rows or its columns.
* A table inside a table keeps its rows and columns, and so does the table around it.
* A list item starts with its words. More paragraphs, code in a fence and a quote of one paragraph can follow them. Each takes a style for its place in a list (see [Take Markdown files into a project](#take-markdown-files-into-a-project)). Put a heading, rule, table or HTML before or after the list.
* An alert, such as `> [!NOTE]`, takes the paragraph style that writes its first line, such as Note. It has one paragraph, and stands outside a list. The import refuses any other alert with text under that line, and writes nothing. Between two new alerts of one kind side by side, it puts an empty paragraph, since the compile would write the two as one.
* The import names each numbered list whose items take other numbers in the compile of a `.scriv`. One is a list that starts at a number other than 1. The other is a second numbered list inside a list. It goes on from the numbers of the one before it.
* When Convert rich text to MultiMarkdown is off, the compile treats text as Markdown. It then removes bold and italic, as Scrivener does. To keep them, type `**`, or use a style with a prefix and a suffix.

In the JSON form only:

* You can remove an empty paragraph on its own only in the JSON form. The Markdown form keeps each empty paragraph, because Markdown cannot show it. An empty list item shows as its mark, such as `*`, so you can remove it in both forms. When you remove a paragraph in the Markdown form and put none in its place, the empty paragraph before it goes with it, else the one after it.
* A paragraph whose text has a font or size other than its style has a `look`. Set `look` to `null` to give the text the look of its style. Import accepts no other value.
* A paragraph that stays with the next paragraph has `"keepWithNext": true`. Set it to `true` or `false` in any style. If you leave it out, the paragraph keeps its setting, or takes the setting of a new style.
* A new paragraph in a table cell can have a `style`, a `level` or a `list`, as any other new paragraph can.
* A paragraph whose space is not the space of its style has `spaceBefore` and `spaceAfter`, in points. With no style, any space shows. Set a number of points, or `null` for the space of the style. If you leave them out, the paragraph keeps its space, or takes the space of a new style.
* You cannot empty a synopsis whose file has bytes that are not UTF-8.

### Take Markdown files into a project

To put a Markdown or MDX file, or a folder of them, under an item, use `item ingest`:

```
scriv-tools item ingest Notes.scriv path:Draft chapters/
```

* A file or folder whose name ends with a binder ID in brackets, such as `Chapter [ID].md`, updates that item, wherever it is. It changes only what is different. A file that holds what the compile writes for its item changes nothing in the text. Where the compile writes an inner point of a list with no indent, the point keeps its level in the project. The command names each point whose level the file can't show. Such a point is a new one in that list, one that moved, or one that changed beside a point that went. Its name gives the item its title.
* A file with no ID becomes a new item, and a folder with no ID becomes a folder. By the rules of the Source step, a folder whose files all go to items already makes no folder. `item ingest` then renames each one to carry its new ID, so the next `item ingest` updates the same item.
* `item ingest` never finds an item by its title, because two items can have the same title.
* With `--field`, `item ingest` finds the item of a file or folder with no ID by a custom field that holds its path. It renames nothing.
* A link in the folder to a file that is not there stays out. The command names the link, takes the other files in, and then exits with 1.

When one change cannot go into the project, `item ingest` saves nothing and renames nothing.

In a project with no Source step settings, a table comes in only where its rows stand as the compile writes them. A table of one row stands under its alignment row. A table of more rows has the alignment row under the first.

In such a project, an alert, such as `> [!NOTE]`, takes the style of the compile format that writes it. No style holds an alert of more than one paragraph. Such an alert, and one that no style writes, comes in as raw markup, which the compile writes as it stands. The footnotes and the link definitions that it refers to come in as raw markup with it. So does each other block that refers to such a footnote. A quote of more than one paragraph in a list item comes in as raw markup too, and so does an item that starts with a list. Where the format has no raw markup style, the command adds one and names it. A format from outside the project can't take one, so the command stops and says why.

In such a project, the command also names what a file loses, with its line:

* The bold, italics, code and struck text of a footnote, which a project holds as plain words.
* The marks of bold text in a heading.
* The title of a link.
* A footnote or a link definition that no text refers to. It does not come in.
* The place between two quotes outside a list, or two lists of one kind, in a row. The two become one.
* The numbers of a list that starts at a number other than 1, in the compile of a `.scriv`. There, a second numbered list inside a list goes on from the numbers of the one before it.

A list comes in as a list, whatever its items hold. A project has no block inside a list item. So each such block becomes paragraphs of its own after the item, in a style that says where it stands:

* `Code Block sh in List` - code in a list item, in its language.
* `Block Quote in List` - a quote of one paragraph in a list item.
* `Text in List` - a paragraph after such a block or after an inner list. A second paragraph right after the words of an outer item stays in the item, after a line break.

In an inner list, the name ends in the level of the list, such as `Text in List 2`. The ingest adds only the styles that the files need, to the project and to its compile formats. Each style writes the indent of its item. So the block is in the item in the compiled file, also when Scrivener compiles the project.

After such a block, a numbered list goes on in the project from the number of its next item. The compile of a `.scriv` starts the list there from 1 again, as Scrivener does. Markdown reads it as one list, and counts its items on. The compile of a `.grimspec` writes the number of the item.

By the rules of the Source step, only a piece that a project can't hold comes in as raw markup. The rest of its list stays a list. These are such pieces:

* A table, a heading, a thematic break, HTML or an alert in an item, and a quote of more than one paragraph.
* An item that starts with a block, such as code or a list.
* An item whose words have a look that no style gives.

In a `.scriv` alone, two kinds of list come in whole as raw markup, since its compile counts their items from other numbers. One is a list that starts at a number other than 1. The other holds two numbered lists inside it at one level. In a `.grimspec`, both are lists.

With no Source step settings, a heading, a table, a thematic break or HTML in an item stops the command. So does an item that starts with a block other than a list.

The library also takes files in by the rules of the Source step. Each section of a new file then becomes an item, with the styles and the section types that the classification gives. `ingestByRules` makes that ingest (see [Change a project](library.md#change-a-project)).

Three more settings of the Source step serve that ingest:

* `field` - the ID of the custom field that keeps the path of each file. `--field` wins over it. Without either, the field is TargetFile.
* `mapping` - the style of each kind of Markdown text, with the keys of a mapping file. `--mapping` wins over it.
* `destination` - the binder ID of the item that new documents go under, for a command that can leave out its selector. `item ingest` of scriv-tools always takes its selector.

See [Classify a folder of Markdown files](#classify-a-folder-of-markdown-files) for the rules.

### Put a file in again

With the rules of the Source step, a file that the project compiles comes in through the uncompile. The project as it is now is the base of the comparison. The ingest stops where the project uses another compile format or file type than at the last commit, since nothing says which one the files are for. It also stops where a compile with another format or type wrote the files in the commit. Give `--format` or `--file-type`. See [Classify a folder of Markdown files](#classify-a-folder-of-markdown-files).

* The command compares each block of the file with what the project compiles to, by what both come in as. A file that did not change since its ingest changes nothing, whatever form the compile gives it.
* The command makes each change that maps back to an item. A changed heading changes the title of its item, also where you gave the item another title. The command prints each title before and after, also with `--quiet`, since no snapshot keeps a title.
* A new section joins the text of the item before it where the layouts write no titles. Where they write titles, the same file can come from an item after that one, or in it. The command then names the section and does not add it. Add the item yourself, in the place that you want.
* A placeholder in the file stays a placeholder, and the words beside it can change. That holds in a title that the layout writes too. A file can have the placeholder or the value that a compile wrote. Where a placeholder comes, goes or takes the place of other text, the command names the change and changes nothing.
* A change to the front matter goes to the item that holds it. Where a file gets its first front matter, or loses all of it, the command names that and leaves the front matter as it was. Where an item holds the front matter alone, new text right after it stays out too, since it would go in that item.
* Where the compile does not convert links, a file can hold a link of the project as its words alone. The link stays in the project, and each other change to the file comes in. A link's words alone never take a link out.
* Where the words of such a link move, the link goes with them. Where they can be at more than one place, the command asks which one in a terminal. The same is true of a link on one of some words that repeat side by side, where one of them comes or goes. With no answer, also with `--no-input` or with no terminal, the link goes to no place that the command guesses. It goes out of the project, and the other edits come in. The command names the link with each place, and the exit status is 1. To put the link back, type it in the file, or add it in the project.
* Where the file no longer has the words of such a link, the link goes out. The command names it, and that is no failure. It also names each link that goes out by your answer, and says so. A link goes out too where other links took each place of its words. Where some of its words stay, and the words beside it change too, the link stays on them. The command then names it, and the exit status is 1. Where the rest of its words went to another place, the command names the words that lost the link.
* A comment goes with its words to another item or into a new file. The command names it, and that is no failure. Where no place is sure, no place changes, and the command says why. Where no place can hold the comment, it goes out. The command names it with its whole text, and says why, and that is no failure.
* Where such a file has a link of its own, an old one or a new one, the command can't tell whether you took out a link that it lacks. A link that the layout writes does not count. In a terminal, it asks about each such link. Where the file has more than one link with the same words and address, the question says which of them it is. Answer 1 to take the link out of the project. Answer 2, an empty answer and Ctrl+D keep it. The same is true with `--no-input`, with `--dry-run` or with no terminal. The command then names the link, and the exit status is 1. It asks again at each run until the file has the link too, or has no link of its own.
* Before it writes over the text of an item, it takes a snapshot of that text, titled "Pre-Uncompile Overwrite".
* The command names each change that cannot map back, such as a section that is no longer in its file, with the reason. A change to both a heading and its text is also such a change, and so is a block of raw markup that is new or goes whole. The code of an MDX file is not such a block. Neither is an element there, where the compile format has a raw markup style, nor raw markup in a list item. So they come in and go. A new alert comes in too. New words in a block of raw markup come in, and lines can come or go inside it. Another such change is one that puts a quote beside another, or code beside code in the same language, where none stood before. Raw markup of the item that has a form of its own now, such as a list from an older ingest, takes that form. Where a file adds a footnote, the changes after its front matter stay out, and the command names the footnote. Front matter holds no footnote, so a change that puts the mark of one there stays out too. A footnote with other text, or one that goes, changes its item. A change comes in only where the project, with the change, compiles to what the file says, so that the next ingest finds no change. The item and the file stay as they are, and the exit status is 1.
* A table that loses every row under its heading row stays in the project as it was, and the command says why. The compile writes a table of one row under its alignment row, where Markdown shows no table. `project uncompile` does the same.
* `scriv-tools` keeps no record of what a file held before. So each change of a file comes in, also where the project changed the same text. The command names each item that it changes. `grim-tools` keeps a record, leaves an edit of the project alone, and asks where both changed the same text (see: grim-tools, Take in Markdown files by the rules of the graph).
* A new list or a new table comes in as it does in `project uncompile`. In a file that is new to the project, a dry run lists each numbered list that takes new numbers, since it stands right after another. See [Bring changes to the compiled files back](#bring-changes-to-the-compiled-files-back).
* The text of an item that is excluded from the compile, or in the Trash, stays in the file. So does the text of an item that a contents filter leaves out. The command reads the file by the place of each item in the compile. It does not add that text again, and names the item. Where that part of the file has other words, or lacks some, the item keeps its text. The command then names those words, and the exit status is 1.
* A file whose items are all in the Trash does not come in again, where it holds only their text. The command names the items. To take the file in, move the items out of the Trash. Where the file has new text too, that text comes in to new items, with each heading above it. The command names the text that stays in the Trash. Where one block has the old words and new ones, such as a list with one more item, the block stays out, and the command names it. To take it in, put it in an item of that file in the project. The exit status is 1 where such a block stays out, or where the file lacks some of an item's text.
* New text can stand right beside the place of such an item, with no heading and no text of a layout between the two. Nothing then tells whether it is new text of the other item, or other words of the one that is left out. Where the file holds a line of that item, the text stays out. The command names both items, and the exit status is 1. To take the text in, put it in the item in the project. Where the file holds no line of that item, the text comes in, and the command names both items.
* A line that a section layout writes beside an item, or a separator, can have other words in the file. Nothing then tells whether that is the text of the format with other words, or text of the item. So the line stays out, with any other new line right beside it. The command names the lines, the text of the format and the item, and the exit status is 1. A line of the format that moved stays out too. To take the words in as text, put them in the item in the project. Where the file has the text of the format as it was, new text right beside it comes in. Where new lines repeat a line that a section layout writes, such as in a whole new section, they stay out too. To add the section, add an item in the project. A whole block of your own inside the text of an item comes in, such as a `::: tip` block where the layout writes `::: note` and `:::`.
* A file can lack a separator, or text that a section layout writes. No item holds that text, so nothing changes in the project, and the next compile writes the text again. The command names the text and the items beside it, and says where to change it. `--dry-run` names them too. That is no failure.
* New text between two sections with no heading can be the end of the one or the start of the other. It comes in, and the command names both items. If it is in the wrong one, move it in the project.
* Before it saves, the command compiles the project with the changes. Where an item would get other words than its own lines of the file have, the change to that item stays out, and the command names the words. The exit status is 1.
* Two items can have the same words side by side. Where the file no longer has one of the two lines, nothing tells which item lost it. The project keeps both lines, and the command names both items. The exit status is 1.
* A number of a list that the file changes alone stays as the compile writes it. The command names the number, and that is no failure.
* Where the folder does not hold a file that the project compiles, the command names the file and its items, and keeps them. A file that moved is not such a file, where the command pairs it with its items. See [Move a file and put it in again](#move-a-file-and-put-it-in-again).
* A heading with a line of `=` or `-` under it can stand inside the text of an item, such as in a project from an earlier ingest. The command names it once for each file, and leaves the item as it is. To give the heading an item of its own, split the item right before it.
* An older project can hold a block as raw markup that a project has a form for now, such as a list above a table. An ingest of its file makes it formatted text where the file then compiles to the same Markdown, and names the item. A snapshot keeps the text as it was.
* The ingest can't tell raw markup that a person typed from its own in an item that changed after it was made. So it leaves the raw markup there, names the item, and says what to do.
* An excluded item, such a heading and a file that the folder lacks are no failure. The command lists them in a part of their own, and the exit status is 0. So a second ingest of the same files exits with 0.
* A rule that gives a file its section type gives it to the first item of the file.

### Move a file and put it in again

With the rules of the Source step, `item ingest` pairs each file that went since the last git commit with the file that came in its place. The `movedFiles` setting of the Source step says how, as for `project uncompile`. See [Bring changes to the compiled files back](#bring-changes-to-the-compiled-files-back) for its fields.

* Where the two files have the same bytes, the items of the old file take the new path, and the command asks nothing. The bytes are those that the folder holds, also with `compareWith` at `index`. The items stay in their places in the binder.
* Where more than one file that went or came holds the same bytes, the command can't tell which one moved. It asks of each new file which old file it is. Answer with the number of that file, or of the answer that the file is new. Where only one file went and one came, it does not ask.
* Where the settings pair two files with other bytes, the command asks in a terminal. For these two files, answer 1 for one file that moved. Its items then take the new path and the new text. Answer 2 for a new file. It then makes new items, and the items of the old file stay.
* An empty answer, Ctrl+D and the last answer leave the file out. Both sides then stay as they are, and the exit status is 1. The same is true with `--no-input`, with `--dry-run` or with no terminal. Ctrl+C stops the command, and it saves nothing. For each file left out, the command says how to answer.
* A link between two files can hold the old address of a file that moved, or the new one. Neither is a change, so the link in the project still goes to its item. The next compile writes the new address. Compile the project before you commit the move, since an old address counts as a change after that.
* Where every file of a folder moved to one folder, the item of the folder takes the new path too. A new file there then goes under that item. Where the files did not all go to one folder, the item keeps its old path. It also does where they went to the top folder, or to a folder that has an item.
* A file that moves into a folder that the `ignore` setting matches still comes in, since the project compiles it. The other files there stay out.
* Where the settings do not pair two files, the new file makes new items. The command names the old file and its items, and keeps them.
* Where the folder is in no git repository, or in one with no commit, no file pairs. The ingest then takes in each file with a new path as a new file.
* Where the TargetFile of an item names a folder, and the title of the item can't give the new name of the file, the file stays out. The command says why, and the exit status is 1.

### Say how a place in a file reads

By the rules of the Source step, a place in a new file can read in two ways. A heading that fits a title of a layout becomes the title of a new item, and the command asks nothing. The command asks only where the two readings conflict:

* A level - the heading skips a level. As the title of an item, the compile writes it at the level of the item. As text in a heading style, it keeps its level.
* A replacement - a replacement of the compile can write the heading.
* The text of a layout - the text that a layout writes stands alone, so it can be an item with no text, or text of the item before it.
* A separator - a line looks like a separator with placeholders, and its values do not show whether it is one.
* A list - a paragraph style writes the same mark as a list.

The question says what the compile writes for each reading: the notes that `--dry-run` gives, or that the text stays as the file has it. Where the command finds no difference between the two, it says so. A heading that comes back at another level but skips none asks nothing. A list asks nothing either where both readings make the same raw markup.

In a terminal, the command names the place and asks which it is. Answer 1 or 2 for a reading. An empty answer, Ctrl+D and the last answer leave the file out.

With `--no-input`, with `--json`, with `--dry-run` or with no terminal, the command asks nothing. The file stays out, the other files come in, and the exit status is 1. The command names the file, the line and both readings, and gives the ID of the place. To answer, give the ID with a reading:

```
scriv-tools item ingest Notes.scriv path:Draft chapters/ --reading PLACE_ID=item
```

`PLACE_ID` is the ID that the command gives. The readings are `item` and `text`, or `list` and `style`. Put a comma between two answers, or give `--reading` again. Two readings for one ID stop the command. So does an ID in a file that the project compiles already, since the items of the file decide how it reads. An answer holds until the text of the file or a rule changes. An answer about a list goes too when the style of its mark gets another name, and one about a heading when the replacement that writes it changes.

### Link the items of the files

By the rules of the Source step, a link from one file of the folder to another becomes a link to an item. So the link follows the item when its file moves or its heading changes. The compile writes the link with the same address as before. A link becomes one to an item in these cases:

* The path of a file, such as `guide/setup.md` or `../README.md` - the link goes to the item at the top of that file.
* A path with an anchor, such as `guide/setup.md#options` - the link goes to the item with that heading.
* An anchor alone, such as `#options` - the link goes to the item with that heading in the same file.
* A path with a percent code, such as `my%20page.md` - the link goes to the item as with any other path.
* A link that names its address through a definition - the link goes to the item, and the compile writes the address in the link.

These links stay addresses, as the file has them: a link to a site, to a folder, or to a file that is not in the project. A picture stays as written, and so does a link with a title or with a space in its address.

The command names each other link to a file of the project that stays an address, with the reason, and the exit status stays 0. Such a link does not follow a file that moves. These are the reasons:

* Another address - the compile writes another address for that item. An example is `setup.md#setup`, where that heading opens the file, since the compile writes `setup.md`. Write the address that the command gives, before the ingest.
* No item - no item starts at the heading that the link names.
* More than one item - the link can go to more than one item, such as the path of a file with two items in a format with MultiMarkdown syntax. With Pandoc syntax, it is the path of a file where an item below the top has no heading.
* Capitals - the path fits a file only in other capitals.
* Left out - the compile can leave the item out, such as an excluded item.
* Other words - the format updates titles in links, so the compile can change the words of the link.

Where the compile does not convert links, each link stays an address.

An ingest reads the links of new files and of the text that changed. A link in text that did not change stays as the project has it.

### What a file keeps

The compile writes each file again as the same Markdown, with the compile format that the ingest used. An inner item of a list comes in with no list style. The compile writes an inner item in a list style with no indent. An item that has the style already keeps it. Where a project has no form for some Markdown, the ingest takes that block in as raw markup, in its own place. This is such Markdown:

* Front matter, HTML on lines of its own, MDX, a thematic break, a hard line break, a link title and the definition of a link.
* A local picture. With Escape special characters on, a picture on the web too.
* Struck text where the format writes no marks for it.
* An alert that no style of the format writes, or one with a quote mark alone on a line that its style does not write.
* An alert with text that its style can't hold, such as a link in struck text.
* A quote that holds another block, such as a list or code.
* A table with its first row alone, or with a row of more cells than its first row.
* One of two lists of one kind side by side, since the compile writes the two as one list.
* Some lists and pieces of lists. See [Take Markdown files into a project](#take-markdown-files-into-a-project).
* A list with a second paragraph in an item whose mark is as wide as `100.`, or wider.
* A heading on two lines, and a heading, quote, link or code with no text.
* Code with an empty line at its start or its end, and code with a line that would end its fence.
* A paragraph with two texts side by side in one style that writes text around each, since a project joins the two.
* A paragraph of several lines where a reader takes one of its lines by itself. Such a line starts with `:::`, `$$` or a bar, or gives a definition after a colon. It can also be `{{TOC}}` alone, or attributes such as `{.name}`.
* A footnote with bold, italics, code or more than one paragraph in it, with each block that refers to it.
* A footnote that no text refers to, and one that raw markup refers to. Such a footnote can have a label that the compile can give, such as `cf1`. Each footnote of the file is then raw markup, so that no two take one label.

A link whose address holds a double quote mark is raw markup too, since a link in a project ends there.

An HTML tag in a sentence, such as `<br>`, `<sub>` or `<span>`, is raw markup alone, in a character style. The rest of its paragraph, list item or table cell keeps its formatting. The compile format gets the style, Inline Markup, where it has none that writes its text as it stands. A key in `<kbd>` takes the style of the format that writes those tags. A project can't hold two keys side by side in that style, or a key that holds another tag. Each of their tags is raw markup instead. A tag that goes over the end of a line makes its whole block or list item raw markup. So does a tag inside the marks of bold or italics, where the compile's marks go around no code.

The two tags of a pair are two texts in the project. When you delete one tag, the other one stays, and the compile writes it alone. A browser then reads the text after it as part of the element. Delete both tags of a pair.

Text in a project takes one character style. Bold and italic text comes in with its styles, also where it holds a link or the other look. Code in bold, italic or struck text comes in as code that is bold, italic or struck itself. This needs a compile whose marks go around code, as a `.grimspec` has it, or `--looks-around-code yes`. The file then comes back with the same marks. With no such compile, the text is raw markup. So is text where the marks of two looks would meet with no space between, as in `**a *b*, c**`.

These are raw markup with each compile:

* Struck text with a link or another look in it.
* Code that is bold in a heading or a block whose style is bold itself. The same goes for italics.
* Bold text in a heading, and struck text, where the format has no style and no marks for them.

`--dry-run` lists each block that comes in as raw markup, with its text and the reason. With `--json`, the reason is in `why`, as a code, and in `says`, in words.

In an MDX file, the `import` and `export` lines are raw markup, and so is a block in braces, such as a comment. Each line of such code stays on a line of its own. The code of an `import` or an `export` ends at the first empty line where no bracket is open. An element that stands alone on its lines is one block of raw markup, up to the first empty line after it. The empty lines in a fenced code block, in braces or in a tag are part of the block. A tag that MDX can't read keeps its lines in the same way. A tag that goes over lines in a sentence makes the whole paragraph raw markup, so each line keeps its indent. A comment in HTML is one block up to its end, with each empty line in it. So is a `<pre>`, `<script>`, `<style>` or `<textarea>` element. An end tag in a fenced code block ends nothing. An end tag closes the last open element of its name. A line with a component and words after it is a paragraph. A component with one of these names, such as `<Script>`, starts with a capital letter. It ends at the first empty line that is in no fenced code block and in no braces. So does an element that has no end tag. A comment with no end stops at the first empty line that is in no fenced code block. Each block ends with the quote or the list item that holds it. An indent makes no code in an MDX file.

The compile has a form of its own for these parts. They change the characters of a file, not its meaning. `--dry-run` names each such form that it finds in a file once, with a count and the first line. It also lists each kind of change once for the whole folder, in plain words. The list gives the number of files, and one place of a file before and after:

* The number of empty lines between two sections, and between a list and the list after it.
* An empty line before the text that a section layout writes after an item. The last paragraph of the item keeps its space there, as each paragraph does, so a paragraph that you type after it stays apart.
* The empty line after a section that ends in raw markup or in the text of a section layout. It goes where the compile puts a single return between two sections and no line break ends the first. The compile then writes two spaces at the end of the section. Raw markup keeps its own line breaks, unless the compile cuts the white space at the end of each document.
* An empty line more after a table that ends a section, where a single return goes between two sections. The project can't hold the one empty line there, and the second one keeps the next section out of the table. After an `item import` of such a table, the next section stands right under it, and the command says so.
* An empty line more between two quotes, alerts, tables or code blocks side by side. An empty paragraph keeps the two apart in the project, and the space of their style can write a line beside it.
* The indent of a second paragraph in a list item. The compile writes it one tab in. In an inner item, and after a block in an item, it goes in as far as an item under that one.
* The marker of a list item and the spaces that indent it, where they are not those of the compile's style.
* The line under the first row of a table, and the spaces in its cells, where they are not those of that style.
* White space at the start of a table cell that is no plain space, such as a no-break space. The compile leaves it out.
* The mark on an empty line inside a quote, or after it.
* An empty line between two quotes, in a format that writes quotes in a row as one. An ingest of a file that the project compiles already changes nothing for it, and names the file.
* A line that wraps inside a paragraph. It joins the line before it with a space, or with none in a script that writes no spaces, such as Chinese. In a format that writes each paragraph on a line of its own, each line is a paragraph and stays. There, only a wrap inside a link or a code span joins. The ingest names each file with such lines too, with their count and the first line. An ingest of the same file again names it too, and changes nothing for a paragraph that only wraps at other places.
* An empty line between two paragraphs, in a format that writes each paragraph on a line of its own. An ingest of a file that the project compiles already changes nothing for it, and names the file with the count of these lines. The file then differs from the compile. `project uncompile` brings such a line in as an empty paragraph, so there the project compiles to the file.
* An empty line in HTML, in such a format. It ends the block of HTML. The ingest names the line, or leaves the change out and says why.
* A heading with a line under it, or with closing hashes, and a fence of tildes.
* A heading's number of hashes, where the layout takes it from the item's level in the binder. The ingest names each file whose headings the compile writes at another level than the file has, with their count and the first line. `--dry-run` names them too. The exit status stays 0.
* Bold or italic text that goes on across the edge of a link or of text in another look. The marks close at the edge, and open again on the other side of it. Where the marks go around code, they go around such text whole, and around a link that is bold as a whole. Where a letter stands right beside such a link, the marks go inside its brackets.
* A link that names its address through a definition. The link holds the address itself, and the definition stays.
* A footnote's label, its place in the file, and the empty line that stands before each one.
* The spaces after a footnote's label, and those that end its text. The compile writes one space after the label.
* A character reference in text, such as `&amp;`, where the compile escapes special characters. It comes in as its character. A reference that would mean markup as its character stays out, and the command names it. Where the compile writes the text as it stands, the reference stays as typed, so the file keeps it.
* A code span that the compile writes with other spaces or backticks, such as one that ends in a space. `--dry-run` names it. Where the compile writes the text as it stands, the span stays as typed, so the file keeps it.
* Spaces at the start of a line in a paragraph, and spaces after a list's mark beyond one.
* An empty line between a link definition and a line in curly quotes after it. Where the compile writes straight quotes, the line would be the definition's title without it.
* The line breaks at the end of a file, where the block that ends it has no place in the project for their number. The compile writes one there. `--dry-run` names a file that has none, or more than one.
* A byte-order mark. The ingest reads each file without that mark, and `--dry-run` names it.
* The line ends of a file from Windows. The compile writes a line feed alone.

These parts of the text change with the settings of the project and the format:

* A replacement of the compile changes the text that it finds. `--dry-run` names each one.
* Where a section has none of the text that its section layout writes before or after an item, the compile writes that text around it. `--dry-run` names each file with such sections, with their count and the first line.
* The compile fills in a placeholder, such as `<$title>`. `--dry-run` names each one. To keep one as written, type a backslash before its `<`. The compile leaves that backslash out, and `--dry-run` names the line.
* Where the format writes nothing for a style, such as Strong in the MultiMarkdown format of a blank project, the text loses its marks. `--dry-run` names each such style.
* Where the compile escapes the marks that a style such as Strong writes, bold and italic text takes no style. It comes in as bold or italic text, which the compile writes between its own marks.
* Where the format makes smart punctuation plain, curly quotes, dashes and ellipses become plain characters. `--dry-run` names each file with them, with the count of the lines and the first one.
* Where the compile does not convert links, as in a blank project from `project new`, a link becomes its words alone. The project keeps the link. To write links as Markdown, set `convertLinks` to `true` in the compile choices. See [Change the choices of the compile panel](#change-the-choices-of-the-compile-panel).
* Where the format does not turn paragraph spacing into empty lines, as the Default format of a blank project, each paragraph starts on the next line. Such a file reads as changed when you put it in again. Use a format that writes Markdown, such as GitHub. Where the format has a single return between sections, an empty line comes in as an empty paragraph, so the text stays the same. The empty lines inside a list or a quote do not come in, and the command names them.
* The first files of a blank project change its compile format. They then keep the empty lines between their sections, and the project writes no line with a quote's mark alone after a quote. A project is blank while it is as `project new` made it, apart from its custom fields and its metadata. The command says what it changed in the format. The format takes a single return between sections and a line break after each list and quote. It writes curly quotes, dashes and ellipses as the files have them. In each other project, the format stays as it is.

### Classify a folder of Markdown files

Before a program takes a folder of Markdown and MDX files in, `classifyFolder` splits each file into its sections, and gives each section a section type. It gives a style to each paragraph, heading, code block and table, and to each code span, bold and italic text. It is async. It reads one file after another and changes nothing. The same files, format and rules always give the same result.

```
import { classifyFolder, readModel, styleRoles } from 'scriv-tools';
const model = await readModel('Notes.scriv');
const { files } = await classifyFolder(model, 'chapters/', styleRoles(model.project));
```

`chapters/` is the folder, or one Markdown or MDX file. The classification reads each file as the compile would write it with the model's compile format, and takes these steps in order:

1. The rules - the rules that you confirm come first. A rule that gives a file a section type gives it to every section of the file. Where the rules that match give different answers, the file or text gets none, and the result names those rules.
2. The format in reverse - the text steps run back. A paragraph style takes each line that starts with the text that the style writes before its own. The text that the style writes after its own comes off too. A style can write a text once, before the first of the paragraphs that follow each other in it. An example is the `> [!NOTE]` of an alert. Then each later line that starts with the style's paragraph prefix is one more paragraph of the style. Where the same text starts again right after them, an empty paragraph keeps the two apart. Inside one block, such as a quote, the block comes in as raw markup, and the file's problems name the line. Where the two can't stay apart, the compile writes the text once, and `otherwise` names the line. A quote after an empty line is a quote of its own. A list stays a list, unless only the style writes each of its items with the same characters. Where the compile writes a style's bold or italics as marks, the line can hold those marks as well. A run of text inside a paragraph takes a character style where the style's prefix stands before it and its suffix after it (L&L manual 24.5.3, Compile Style Options). The separators split each file into its sections. They are the separators of the layouts that the section types use, and the format's own where a section type has no layout, or a layout without separators of its own. A section can start after a separator that writes text, such as a page break. After a separator of line breaks, a section can start only where the first mark of a layout stands. A section never starts inside a code block. It never starts at a heading in the marks of a paragraph style either, unless a layout writes marks around its titles. The compile writes the separators after the text steps, so the classification finds them in the file as it stands. It finds the layouts' marks in the whole file with the text steps run back. A section fits each section type whose layout can write it, whatever the number of marks. The marks are the fixed text of the section's prefix and suffix, the title's hashes and closing hashes, and the fixed text of the title's prefix and suffix, inside or outside the hashes. A run-in title fits in one paragraph with the text. A section of an item with no title, or with no text, fits as the compile writes it. A section starts at a place where the compile could have started one: the section before it fits a layout, and a heading there is at most one level deeper than that section. The text steps run back over each section's text. Where more than one section type fits a section, they compile to the same text. The section takes the type that a new item in the same place takes, where that one fits. Otherwise it takes the first that fits, in the order of the project's section types. It lists each one that fits too. A step that the order of the model turns off, or that a tool stands in for, does not run back. A section type whose layout did not run counts as one with no layout. A section type that a compiled item takes, whose layout the format lacks, stops the classification, as it stops the compile. One that no item takes is left out.
3. The Markdown - the rest takes the style that its Markdown means, as `item import` gives it.
4. Raw markup - text that a project has no place for, or can hold only in part, and that no rule matches, takes the format's raw markup style. The compile writes it as it stands. Each such construct has the reason in `why`, and `unmatchedConstructs` gives it in words too.

A heading with a line of `=` or `-` under it reads as the heading with hashes of its level, so it starts a section too. Such a heading starts none where its words end in hashes, or where it ends a metadata block. It also starts none where the project itself writes the line, such as a style or a section layout with that line after its text. The text then comes back in that style, or as part of that layout.

A section starts only after a separator of the format. So with a separator of an empty line, a heading right under other text, with no empty line between, starts no section. It stays a heading in the text of the item before it.

A layout whose title takes its number of hashes from the item's level fits a title heading of any depth. The `landsAt` option of `classifyFolder` gives the level where the items of each file land, and `landingLevels` finds it for a place in the project. The classification then names each heading that the compile writes at another level.

Some places read in two ways. Where the text across a start also fits one section, the compile writes the same text both ways. What stands at the start, such as a heading, a separator or a layout's prefix, can be text inside the item before. A start reads in two ways too where the section before fits ways of its layout that give different levels, such as a titled item and an untitled one, and only some of them let the heading at the start follow. A list whose marks a style writes too can be a list, or paragraphs in that style. `unsure` of the file lists each such place, with its ID and line, and with what each reading makes. The rules of the Source step can decide a place. The `answers` option takes a reading for each ID. An ID stays the same while the file and the rules do. See [Say how a place in a file reads](#say-how-a-place-in-a-file-reads) for the places that an ingest asks about.

Front matter is part of the first section where a layout's opening stands at the top of the file, such as a prefix that writes `---` and `title: <$title>`. Other front matter at the top of a file is the file's own. It is in no section, and the `front-matter` rules read it.

The rules are in the `rules` setting of the Source step, which the `order` of the model holds. Its `folder` setting keeps the folder of Markdown files that the rules classify, with `/` between the parts of its path. Each rule has an ID, which cannot be digits alone, since such an ID would change the order of the rules. Each rule is one of four kinds:

* `prefix` - a paragraph whose line starts with the rule's text takes the rule's style, such as `> **Note:**` for a Note style. Where several match, the rule with the longest text wins.
* `shape` - a file whose blocks have the rule's shape takes the rule's section type. A shape is a list of parts: a heading, `h1` to `h6`, a run of text, `text`, or a code fence, `code`. For example, `["h1", "text"]` is an H1 and then text.
* `path` - a file whose path from the folder matches the rule's pattern takes the rule's section type, such as `reference/*.md`. `onlyFilePattern` gives the pattern that matches one file alone, whatever characters its name holds.
* `front-matter` - a file whose metadata block holds the rule's field takes the rule's section type. With a value, the field must hold that value. The metadata block is YAML that is a mapping, between two `---` lines at the top of the file. It can hold empty lines, comments and lists. Lines between them that do not read as a mapping are Markdown, such as a thematic break and a heading.

`classifyRulesSchema` is the schema of the rules, `classifyRuleSchema` the schema of one rule, and `shapePartSchema` the schema of one part of a shape.

The `newFileAs` setting of the Source step says how a new file comes in. With `items`, the default, each section is an item of its own, under the file's item. With `one-item`, each file is one item, with its headings in the text. `newFileAsSchema` is its schema.

The `ignore` setting of the Source step lists the files that the project doesn't own, such as a `README.md` that a person writes, or `_sidebar.md`. Each entry is a pattern over a file's path from the folder, as a `path` rule takes it, such as `drafts/**`. The classification leaves out each file that a pattern matches, and the result lists it in `ignored`, in name order. `ingestMarkdown` takes in no file that `ignored` lists. A folder gets no item where no Markdown file in it comes in. `ingestMarkdown` takes the list with the classification, or alone with the model that read the files. With the list alone, it applies no classification. A file that the model's compile writes is the project's, whatever pattern matches it. With the classification, a change to such a file comes back through the uncompile. With the list alone, the file comes in to its item by the custom field. Without either, `ingestMarkdown` leaves out no file. The uncompile takes in no new file that a pattern matches. With no `ignore` setting, the classification leaves out no file.

Each file of the result has its path from the folder, which is the value of its items' TargetFile. It has its sections, in the file's order. Each section has its place in the file, its section type, how it came to it, and whether its start is ambiguous. It also has the place of its item's own text, without the text that the layout writes around it, and the title and level that the layout writes. The title is the text of the file, also where a replacement could have written it. The layout is the one of the section's section type where it fits the section, or else the first one that fits. Where the section has no section type, it is the layout that its item takes from its place in the binder. Where that does not fit, all of the section is the item's own text. Where the file has front matter of its own, the file has its place, and the first section type whose layout writes it as it stands. The file also has each rule that it or its text matches. Each rule says whether it won, which is whether the section type or a style came by it. When the YAML of its metadata block does not read, the file says why. `otherwise` says what the compile writes otherwise than the file. Each piece of styled text has its kind of Markdown, its place in the file, and its style, with how it came to it.

`ingestMarkdown` takes the classification as its last argument, with the model that read the files for it. It applies the classification to each file that no item holds yet:

* Each paragraph, heading and code block takes the style that a prefix rule or the format gives it. The text that the style writes before its own comes off, since the compile writes it again. A prefix rule's text that the style does not write stays in the text, and the classification's problems name it.
* A run of text in a character style takes that style. The style's prefix and suffix come off, since the compile writes them again. A prefix or suffix that reads as HTML keeps the paragraph's place, since it comes off before the Markdown reads.
* Text that a project has no place for comes in as it stands. Each line is a paragraph, and so is each empty line. It takes the style that a prefix rule gives it, or else the format's raw markup style. Where that style puts space around each paragraph, the space writes the empty lines between the paragraphs. Lines with no empty line between them then have no place in it. The project gets the style where it lacks it. Where the format has no raw markup style that can hold the text, the file can't come in. `ingestByRules` adds such a style to the format first.
* Where the compile does not escape special characters, the text keeps its backslashes and character references as the file has them. With the conversion of rich text on, the compile still escapes a star and an underscore, so those backslashes come off. A paragraph that has such a mark with no backslash comes in as raw markup. Where the compile escapes them, they come off, since the compile writes them again.
* Each section comes in to an item of its own. The item takes the title that the layout writes, and its section type where the classification gives one. An item that the project held before takes only the section type of a rule. Where only a layout gives one, the item keeps its own. The text that the layout writes comes off. The first section goes to the file's item. The item of a later section goes under the item of the last section before it that has a lower level. Where layouts write the titles, a section with no such section before it goes after the file's item. Where the headings stay in the text, each later section goes under the file's item, since the compile writes the same text at any level. Scrivener's Import and Split nests the documents of a Markdown file by heading depth in the same way.
* The file's own front matter comes in to the item of the first section, above its text, in the raw markup style. Where a layout writes the title of that section, the title would stand above the front matter. So the front matter then comes in to an item of its own, before the file's item. That item has no title, and takes the section type whose layout writes the front matter as it stands.
* Each new item takes the file's path in the custom field. A file of more than one section, or with front matter of its own, needs the field.
* Where a replacement runs across the edge of the text that a style or a layout writes, the ingest can't tell that text from the item's own. The classification names it, and the file can't come in.

A file that the project's compile writes now comes in again through the uncompile, with the project now as its base. The compile's own grouping says which files those are. The uncompile matches the file's sections to their items. The ingest makes each change that maps back, as `project uncompile` makes it, with a snapshot of each item's text that new text overwrites. It gives the uncompile only the blocks that come in otherwise than the compiled file's. Where the changes would take out or repeat a word that the file did not change, they stay out, and the result names the words. It returns the change set, and leaves out each change that cannot map back and each tie. It returns the documents of the change set beside its edits, and `withEdits` puts the two together for one save.

The ingest checks every file before it changes the project. Where one file can't come in, the project stays as it was.


## Add, move and delete items

Each command on this page works on one item, which a selector names. `trash empty` takes no selector. Each command saves the project.

### Add an item

To add a text under an item, use `item add`:

```
scriv-tools item add Notes.scriv path:Draft --title 'Chapter 2'
```

The command prints the binder ID of the new item. The new item gets the label and status that the project gives new items. A copy of a template keeps those of the template (see: Set up document templates).

* To add a folder, add `--folder`.
* To put the item at a position among the other items, add `--index`. 0 is the first position.
* To add the item at the top of the binder, above the Draft folder, add `--top` and give no selector.

### Move an item

To move an item under another item, use `item move` with `--to`:

```
scriv-tools item move Notes.scriv 'path:Draft/Chapter 2' --to path:Draft --index 0
```

Without `--index`, the item goes last.

### Trash and delete an item

1. Move the item to the Trash with `item trash`.
2. Delete the item from the Trash with `item delete`. The command deletes the items under it too.

```
scriv-tools item trash Notes.scriv 'path:Draft/Chapter 2'
scriv-tools item delete Notes.scriv 'path:Trash/Chapter 2'
```

To delete all the items in the Trash, use `trash empty`. `item delete` and `trash empty` list the files that they remove. You cannot undo them, so they ask first. To agree without a question, add `--yes`.

### Change an item to a folder or a text

To change the type of an item, use `item convert` with `--to folder` or `--to text`:

```
scriv-tools item convert Notes.scriv 'path:Draft/Chapter 2' --to folder
```

Only the type changes. The text, synopsis, notes and the items under the item stay.

### Change the details of an item

To change the details of an item, use `item set`. Only the options that you give change:

```
scriv-tools item set Notes.scriv 'path:Draft/Chapter 2' --status Done --compile no
```

`item set` changes the title, synopsis, notes, label, status, section type, a custom field, and whether the compile includes the item. For a custom field, give its ID with `--field` and its value with `--value`. Without `--value`, the field becomes empty.

### Set up document templates

* To make a folder outside the Draft folder and the Trash the Templates folder of the project, use `item set --templates-folder yes`. To make it a usual folder again, use `no`.
* To choose the template for the new texts in a folder, or in a text with items under it, use `item set --default-template` with a selector for the template. The folder can also be the Draft or Research folder. To make new texts plain again, give `""`.
* To add a copy of the default template, use `item add` on the folder. To add a plain text there, add `--plain`.
* To add a copy of any template, use `item add --template` with a selector for the template.

The template must be in the Templates folder. When the project has no Templates folder, `--default-template` stops.

### Choose the item that Scrivener opens on

To make Scrivener open the project on an item, use `item show`:

```
scriv-tools item show Notes.scriv 'path:Draft/Chapter 2'
```

Scrivener then shows the item in the editor, and selects it in the binder.


## Copy a section to another project

To copy an item, with all the items under it, into another project, use `item copy`. The project that you copy from does not change.

```
scriv-tools item copy Notes.scriv 'path:Draft/Chapter 2' Book.scriv --to path:Draft
```

Give the target project last. Then give one of these options:

* `--to` - put the copy under the item that this selector names in the target. The copy goes last, or at the position that `--index` gives.
* `--replace` - put the copy in the place of the item that this selector names in the target. The command deletes that item, and the items under it. They do not go to the Trash.
* `--new` - make a new project at the `.scriv` folder that you give. The copy goes in its Draft folder. The new project gets the compile format, the choices for that format, and the section types of the source. It also gets the Options and Replacements of the compile panel. Scrivener opens the new project on the copy.

The command prints the binder ID of the copy. On stderr, it lists the files that it wrote and removed, and each thing that it added or left out.

### What the copy keeps

Each item keeps its title, synopsis, text, notes, snapshots, label, status and keywords. It also keeps its custom field values, icon, targets and Include in Compile. The text keeps its formatting.

* Each item keeps its binder ID. When the target already uses an ID, the copy gets a new ID, and the command tells you.
* Links and bookmarks between the copied items go to the copies.
* With `--replace`, the IDs of the replaced items are free again. Thus a section that you copy out and back in keeps its IDs.

### What the target gets

The command adds to the target what the target does not have:

* Labels, statuses, keywords and list choices.
* Custom fields, with their definitions. A field with the same title as a field of the target, in any case, is the field of the target.
* Styles, section types and section layouts. When the target has one with the same name and the same formatting, the copy uses it. When the target has one with the same name and different formatting, the command adds one with a number in brackets after the name, such as "Note (2)", then "Note (3)". A later copy into that target uses the numbered one again.
* The default section type of a folder for its subdocuments. An item that got its type from a folder above the section gets that type as its own.

The copy can go to a different level of the binder. Then, with `--to` and `--replace`, a layout whose title hashes go by level keeps the old level of the item. Thus its titles stay the same.

With `--new`, the project gets the section types and the layouts of the source as they are, each one time. Thus a title whose hashes go by level takes the hashes of its level in the new project. The command names the first ten titles that take other hashes than in the source, and counts the rest. With `--json`, `titlesRehashed` has all of them.

An item can have a section type that the source does not list. In the new project, it takes the type that its place in the binder gives it, if any. The command names the item and that type.

### What the copy leaves behind

* A bookmark to an item that you did not copy. A link to such an item becomes plain words. The command counts each.
* The Default Template for Subdocuments of a folder, or of a text with items under it.
* The choices of the compile panel and the settings of the compile format. These apply to the whole compile. When the two projects have different values, the command names them, and copies. A filter on a label, status or collection compares by its name, as each project gives its own IDs.
* A meaning of a style in the compile format, such as code span, that the target gives to a different style. The command names the style, and copies.

### When the copy stops

The command writes nothing, and names the item and the cause, in these conditions:

* The target has a custom field with the same title, in any case, but of a different type.
* A style, section type or layout needs a compile format that the target does not have as its own.
* The source and the target are the same project.
* The item, or the item that `--replace` names, is the Draft, Research or Trash folder.

> **Note:** Coming from Scrivener - `item copy` does what Documents > Copy to Project does, and copies more. Each item keeps its binder ID. Scrivener gives each copy a new ID. `item copy` adds each style or section type that the target does not have. Scrivener copies one only to a project that has one of the same name. `item copy` numbers a name that the target has with different formatting in brackets, such as "Note (2)". Add Imported Styles in Import Styles numbers it with no brackets, such as "Note 2". `item copy` also copies the default section type of a folder. Scrivener does not.


## Change the lists and styles

To see the section types, labels, statuses, custom fields and styles of a project as JSON, use `project lists`:

```
scriv-tools project lists Notes.scriv
```

The output also tells how many items use each label, status, field and list choice.

Five commands change these lists, as the Project Settings and the Styles panel of Scrivener do. Each saves the project.

* `section-type` - the section types, and the section type that the binder gives each level.
* `label` - the label list, its title, and the colour of each label.
* `status` - the status list and its title.
* `field` - the custom fields, and the choices of a List field.
* `style` - the stylesheet.

Each of these commands has the subcommands `add`, `set` and `remove`. Some have more subcommands. See [The project's lists](command-reference.md#the-projects-lists).

```
scriv-tools label add Notes.scriv Revised
scriv-tools label set Notes.scriv Revised --color 1,0.5,0
scriv-tools status set Notes.scriv 'First Draft' --default
scriv-tools field add Notes.scriv Source --type List
```

`field add` prints the ID of the new field. Use that ID with `field set`, `field choice` and `field remove`.

A new title of a field does not change your text. A `<$custom:...>` placeholder that names the old title prints nothing. Change it to the new title, in each document and compile format.

### Give each level of the binder a section type

To give a level of the binder a section type, use `section-type level`. Give the kind of item, the level, and the section type:

```
scriv-tools section-type level Notes.scriv folders 0 Heading
```

* The kinds are `folders`, `groups` and `files`. A group is a text with items under it.
* Level 0 is the first row. The last row applies to each deeper level.
* `--add` adds a level under this level. It gets the type of this level, unless you give a type.
* `--remove` removes this level. The levels under it move up.

### What a removal does

* Remove a label or status - the items that had it have no label or status. A compile filter on it stays, and then matches no document. Choose another filter, or turn the filter off.
* Remove a section type - the items that had it by hand get their type from the binder structure again. The levels and layouts that used it lose it.
* Remove a custom field, or give it a new type - its value goes from each item.
* Remove a list choice - the items that had the choice have no choice. A choice that you rename keeps its items.
* Remove a style - the text in the style keeps its formatting. Each document that lists the style, but does not use it, then lists only the styles that it uses. You cannot remove the next style of another style: change that style first. A document can list a style ID that the stylesheet does not have. To take that ID out of each document that lists it, but does not use it, give `id:` and the ID in place of the name.

A new style has no formatting until Scrivener gives it a look.


## Change a compile format

A compile format tells the compile what to write. To list the compile formats of the project, use `format list`:

```
scriv-tools format list Notes.scriv
```

Each line gives the name and the file of one format. A format that shares its ID with another has a third column, `shares its ID`. To get the list as JSON, add `--json`.

scriv-tools reads only the formats of the project, in its `Settings/Compile Formats` folder. A change writes only the lines of the settings that change. Each other line of the format's file keeps its spelling, so git shows the change alone.

A command that takes `--format` takes the name, file name or path of a format. Without `--format`, it uses the format that the project used last.

`format` shows and changes one format. Its subcommands:

* `show` - the design of the format as JSON, with its file, the layout of each section type, and the styles that clash. Two styles clash when their output starts with the same text, so that a reader of the output cannot tell them apart.
* `use` - the format that the project compiles with.
* `new` - make a new format.
* `copy` - a copy of a format, with a new name.
* `delete` - delete a format of the project. It asks first, because you cannot undo a delete.
* `set` - the settings of the format.
* `metadata` - the metadata of the project. A format with a place for it writes it at the top.
* `layout` - the section layouts of the format.
* `assign` - the layout of a section type.
* `style` - the styles of the format.
* `export` - write a format to a `.scrformat` file, for another project to import.
* `import` - take `.scrformat` files into the formats of the project, each under a new ID.
* `fix-ids` - give each format that shares its ID with another a new ID.

### Make a new format

```
scriv-tools format new Notes.scriv Site
```

The format has eight section layouts to start with. Give each section type one of them with `format assign`.

### Copy a format and add a style to it

1. Copy the format that the project compiles with. `format copy` makes the copy the format that the project compiles with.
2. Add a style to the copy, with a prefix.

```
scriv-tools format copy Notes.scriv GitHub 'Notes Markdown'
scriv-tools format style Notes.scriv Aside --format 'Notes Markdown' --add Para --prefix '> '
```

The style of a format tells what the compile writes around text in the project style of the same name. Here, the compile puts `>` and a space before text in the Aside style.

A copy also gets a language style for each language style of the project. Thus the copy also writes the language after the Code Block fence. A copy whose Code Block has no fence for a language to follow gets none of these styles, and the command says why. When the code blocks setting of the copy names a style with a fence, the command turns that setting off and says so. See [Code blocks and their languages](concepts.md#code-blocks-and-their-languages). If the project gives code blocks a style of another name, give its mapping file with `--mapping`, as for `item export`.

### Fix compile formats that share an ID

A copy of a format's file that another tool makes keeps the format's ID, such as a copy from a backup or a sync conflict. The project's compile settings name a format by its ID, so formats that share an ID share the project's choices for them. `format list` marks each of them.

1. Give each format that shares an ID a new ID, with `format fix-ids`.
2. Give the section types their layouts again, with `format assign`. The fix removed the project's choices for the old ID, so the formats lost them.

When the project last used the old ID, it now uses the first of those formats in `format list`, under its new ID. The command says so.

```
scriv-tools format fix-ids Notes.scriv
```

Then give each section type its layout:

```
scriv-tools format assign Notes.scriv Section 'Title and Text' --format GitHub
```

Here, `Section` is a section type of the project, and `Title and Text` is a layout of the format GitHub.

### Choose how links to headings look

A format with MultiMarkdown syntax writes a link to a heading as Scrivener does: `[text][]`. A format with Pandoc syntax writes a link to the anchor that GitHub gives the heading: `[text](#anchor)`. A link to an item of another file names the file too: `[text](page.md#anchor)`. Where the item is at the top of that file, the link names the file alone: `[text](page.md)`. To set a format to Pandoc syntax, use `format set --pandoc yes`:

```
scriv-tools format set Notes.scriv 'Notes Markdown' --pandoc yes
```

### Add a layout

`format layout --add` makes a layout with the plain formatting samples of Scrivener. To start from a different layout, give that layout, and give the name of the new layout with `--copy`:

```
scriv-tools format layout Notes.scriv 'Folder Title' --copy 'Part Title'
```

Then use `format assign` to give a section type that layout. To write the text of the items of a section type with nothing added, give it the layout `As-Is`.

> **Note:** Coming from Scrivener - The + button of the format designer copies the layout that you chose. `format layout --add` makes a new layout from the plain formatting samples.

### Turn paragraph spacing into empty lines

When Convert to plain text is Paragraph spacing, the compile changes the space of each paragraph into empty lines. The space comes from the first of these that applies:

* The formatting of the format style, for text in that style.
* The text formatting of a layout that overrides formatting, for text in no style.
* The formatting in the editor.

The space before a paragraph and the space after it come to empty lines apart. Each count is the space in points, divided by the size of the first text of the paragraph, and rounded. The empty line after a title takes the spacing of the title too. Where no document ID follows the title, the compile warns of these empty lines.

To set this space, use `--space-before` and `--space-after` of `format layout` or `format style`. Give the space in twips: 20 twips are one point. To override the formatting of a layout, use `format layout --override-formatting yes`. To turn the conversion on or off, use `format set --paragraph-spacing`.

The choices of the compile panel apply to all formats. See [Change the choices of the compile panel](#change-the-choices-of-the-compile-panel).


## Make and use project templates

A project template is a `.scrivtemplate` file, as the Save As Template command of Scrivener writes it.

### List the templates in a folder

```
scriv-tools template list ~/Templates
```

The command writes one line for each template: its title, category, file, icon and styles. The icon is a name that `template save --icon` accepts, or `custom image`. Styles is `yes` or `no`, as `--styles` accepts it. To get the list as JSON, add `--json`. In JSON, `styles` is `true` or `false`.

### Save a project as a template

```
scriv-tools template save Notes.scriv -o ~/Templates/Notes.scrivtemplate --title Notes --category NonFiction --icon-image notes.png
```

* `--title` and `--category` are necessary. A category that is not one of the categories of Scrivener stays as you write it.
* Give one icon: an icon of Scrivener by name with `--icon`, or an image file with `--icon-image`. Do not give both. A template must have an icon.
* `--styles yes` makes new projects use the styles of the template. The default is `no`.
* The command prints the path of the template file. It keeps a file that is already there. To replace it, add `--replace`.

### Make a project from a template

To make a project from a template, add `--template` to `project new`:

```
scriv-tools project new Essay --template ~/Templates/Notes.scrivtemplate --author-first-name Ada --author-last-name Lovelace
```

The author options fill the placeholders of the template, such as `<$template_firstName>`. Each placeholder has one option, such as `--author-first-name`. You can also give all the details in a JSON file with `--author-file`.

* `<$template_projectName>` gets the name of the new project.
* Without a full name, scriv-tools makes it from the first name and last name. Without an initial, it uses the first letter of the first name.
* An email address that you do not give, or give empty, becomes "Your e-mail address". Any other detail that you do not give, or give empty, leaves its placeholder as it is. `--keep-placeholders` leaves all the placeholders as they are.

The new project keeps the binder IDs and the snapshots of the template, as Scrivener does. It does not get the backups of the binder. Its project file gets a new identifier.

A template saved with `--styles no` gives the new project the styles of the Blank starter of Scrivener, with new IDs. The styles of the template stay in it, but no text uses them.

The new project names the computer that made it, as a project from Scrivener does. A project from `project new` without a template does too. Scrivener makes the search index and window state again when they are not correct in the template.


## Take and delete snapshots

A snapshot is a saved copy of the text of an item. To list the snapshots of an item, use `snapshot list`:

```
scriv-tools snapshot list Notes.scriv 'path:Draft/Chapter 1'
```

Each line gives the date and the title of one snapshot. To get the list as JSON, add `--json`.

To take a snapshot, give its title after the selector. The command prints the date of the new snapshot:

```
scriv-tools snapshot take Notes.scriv 'path:Draft/Chapter 1' 'Before the edit'
```

To print the RTF of one snapshot, give its date, as the list shows it:

```
scriv-tools snapshot read Notes.scriv 'path:Draft/Chapter 1' '2026-11-12 09:30:00 -0500'
```

To delete a snapshot, give its date after the selector:

```
scriv-tools snapshot delete Notes.scriv 'path:Draft/Chapter 1' '2026-11-12 09:30:00 -0500'
```

The command deletes the RTF file of the snapshot, and its entries in the snapshot indexes of Scrivener. You cannot undo it, so `snapshot delete` asks first. To agree without a question, add `--yes`.

To see the other files of a project as JSON, such as the window state, preferences and favourites, use `project files`.


## Set up git to merge projects

Git merges text files line by line. For the `.scrivx` file, the `docs.checksum` file, the list of styles and the files of each page of a project (its RTF, its style IDs and its comments), that merge can give wrong results. `git setup` makes git merge these files with scriv-tools. It also makes `git diff`, `git log -p` and `git show` print a change to a page or to the `.scrivx` file as text (see [See a change in git](#see-a-change-in-git)).

1. Put `scriv-tools` on your PATH. See [Run scriv-tools by name](getting-started.md#run-scriv-tools-by-name).
2. In the repository, run `git setup`, read what it will write, and agree.
3. Commit `.gitattributes` and `.gitignore`.

```
scriv-tools git setup
git add .gitattributes .gitignore
git commit -m 'Merge Scrivener projects with scriv-tools'
```

`git setup` writes these lines in `.gitattributes`:

```
*.scrivx merge=scrivx
docs.checksum merge=scriv-checksums
**/*.scriv/**/*.rtf merge=scriv-page
**/*.scriv/Files/Data/*/*.styles merge=scriv-page
**/*.scriv/Files/Data/*/*.comments merge=scriv-page
**/*.scriv/Files/styles.xml merge=scriv-styles
**/*.scriv/Files/search.indexes merge=scriv-search-index
*.scrivx diff=scriv
**/*.scriv/**/*.rtf diff=scriv
```

It writes this line in `.gitignore`. It keeps out of commits the temporary files that scriv-tools writes beside a `.scriv` during a save.

```
**/*.scriv.*.scriv-tools-writing
```

It also sets five merge drivers in the git config of the clone. All worktrees of the clone use them. You do not commit them.

* `scrivx` - runs `scriv-tools version merge-scrivx`.
* `scriv-checksums` - runs `scriv-tools version merge-checksums`. When both branches changed the checksum of a page, it writes the checksum of the merged page.
* `scriv-page` - runs `scriv-tools version merge-page`. It merges the text or the notes of a page that both branches changed, by paragraph and by word. It merges the RTF file of the page, its `.styles` list of style IDs and its `.comments` file as one page, so that each file fits the others. It reads the rest of the page from the commits that git merge joins.
* `scriv-styles` - runs `scriv-tools version merge-styles`. It merges the `Files/styles.xml` file of a project style by style. A style that one branch removed stays where a merged page uses it.
* `scriv-search-index` - runs `true`. When both branches changed a search index, git keeps the index of the current branch. Scrivener makes the index again with File > Save and Rebuild Search Indexes.

The four drivers that run scriv-tools need it on the PATH of the app that runs git. Where it is not there, git 2.42 and newer stop the merge, and leave the file as it was. An older git leaves a conflict with no marks, and the file holds the current side alone. Abort that merge, link scriv-tools, then merge again.

GitHub's merge button runs no merge driver, and merges a page that both sides changed as plain text. Merge on your computer, and push the result.

`git setup` asks which rule git gives the files of each project that git tracks. So a line of a `.gitattributes` in a deeper folder counts too. It refuses a repository whose top is a `.scriv` folder, since the rules match no path there. It also refuses a `.gitattributes` or `.gitignore` that is a link, since git follows none.

`git setup` sets a diff driver there too, with two keys:

* `diff.scriv.textconv` - runs `scriv-tools version textconv` for each version of a file that git diffs.
* `diff.scriv.xfuncname` - finds the title above a change in a `.scrivx` file. Git puts that title in the header of the change.

`git setup` also sets two hooks in the git config of the clone. Git runs no merge driver for a list of styles that only one branch changed. Such a list can lack a style that a page of the other branch uses. In a merge that changes a `.scriv` file, each hook runs `scriv-tools git complete-styles`, which puts the style back in the list and stages it. It stages the list into the index that git commits, also for `git commit -a`.

* `scriv-styles` - runs before git commits a merge. Git does not take the list into that commit, so the merge stops before it. To finish it, run `git commit`.
* `scriv-styles-commit` - runs before each commit, such as the one that finishes a merge after a conflict. The commit takes the list in.

The hooks run beside each hook that the repository has, and change none of them. Where scriv-tools is not on PATH, or lacks `git complete-styles`, a hook says so in one line, with how to fix it, and the merge goes on with no check. Where another program still writes one of the projects after 10 seconds, the merge stops before its commit. Once that program is done, run `git commit`. Where the command fails in another way, the hook gives what it said, then that line, and the merge goes on. The hooks need git 2.54 or newer. An older git does not run them. `git setup` and `git status` warn of it, and neither fails for it, since no setup changes the version of git. With such a git, merge with `scriv-tools git merge`. GitHub runs no hook and no merge driver, so a compile warns of a page that uses a style which the list lacks.

Git does not commit the git config, so run `git setup` in each clone. In a clone without the drivers, `.gitattributes` names merges that git does not know. Git then merges those files line by line, and says nothing. `git status` shows the drivers as `absent` there, and `scriv-tools git merge` refuses to merge.

A driver can also name a `scriv-tools` that is not on the computer. Then git says that it did not find the command, and leaves each file that both branches changed as a conflict. The file keeps the version of the current branch, with no conflict marks. `git diff` and `git log -p` stop at the first page or `.scrivx` file, with the same message.

The four merge drivers that run scriv-tools and the diff driver use the `scriv-tools` on your PATH. `git setup` runs each of them, as git does, to make sure that they work. It runs only the lines that it writes. It names a driver with another line, and does not run it.

* When a rule or key already has a different value, `git setup` does not change it. It lists it, and tells you how to correct it.
* To set each driver key that has a different value to the value of scriv-tools, add `--replace`. It also changes each line of a `.gitattributes` file that gives a `.scriv` file a different merge or diff, such as the `merge=binary` of an older scriv-tools. Where that line has another pattern, it adds the rule after the line, so that the rule wins. The command shows the old and new value of each key and line first. A line in `.git/info/attributes` stays: change it by hand.
* When there is no terminal, `git setup` writes only with `--yes`.
* To make sure that `git setup` never waits for an answer, add `--no-input`. Then it writes only with `--yes`.
* When you run `git setup` again, it changes nothing.
* When `git status` shows a rule or driver key as absent or different, such as after you link a newer scriv-tools, run `git setup --replace`. It writes what is absent, and replaces what differs.

To see the setup without a change, use `git status`. It shows each rule and key as `ok`, `absent` or `differs`. It also shows whether each driver and the hooks run, and whether the git of the clone runs the hooks. It exits with status 6 when a part is absent or differs, or when a driver or the hooks do not run. To get the setup as JSON, add `--json`.

### What git keeps of a project

A project is a folder of many files. Some files hold your work. Other files hold what Scrivener keeps for one person or for one sitting. This list gives each file, what it holds, whether git tracks it in the repository of scriv-tools, and what Scrivener does when the file is missing. That repository holds one project, `ScrivTools.scriv`, with the pages of scriv-tools. Your own repository can keep the same files. "Unconfirmed" marks a fact that the Scrivener 3 User Manual and scriv-tools do not show.

The work in the project:

* `<name>.scrivx` - the binder. It holds each item with its place, title and metadata, and the labels, statuses, keywords, collections and section types. Its first element names the device and the author of the last save. Git tracks it. Scrivener opens a project through this file (manual: The Basics of Using Projects). What Scrivener does when it is missing is unconfirmed.
* `Files/version.txt` - the version of the project format. Git tracks it. Missing: unconfirmed.
* `Files/styles.xml` - the styles of the project. Git tracks it. Missing: unconfirmed.
* `Files/Data/docs.checksum` - a checksum for the files of each item. Scrivener writes it again by itself. Git tracks it. Missing: unconfirmed.
* `Files/Data/<ID>/content.rtf` and `content.styles` - the text of an item, and the IDs of its styles. Git tracks them. Missing: unconfirmed.
* `Files/Data/<ID>/notes.rtf` and `notes.styles` - the notes of an item. `ScrivTools.scriv` has none. No rule ignores them. Missing: unconfirmed.
* `Files/Data/<ID>/synopsis.txt` - the synopsis of an item. `ScrivTools.scriv` has none. No rule ignores it. Missing: unconfirmed.
* `Files/Data/<ID>/content.comments` - the comments and footnotes of an item. `ScrivTools.scriv` has none. No rule ignores it. Missing: unconfirmed.
* `Files/Data/<ID>/content.<type>` - an image, a PDF or another file that an item holds. `ScrivTools.scriv` has none. No rule ignores it. Missing: unconfirmed.
* `Snapshots/<ID>.snapshots/<date>.rtf` and `index.xml` - the text of each snapshot of an item, and the title and date of each. `ScrivTools.scriv` has none. No rule ignores them. Missing: unconfirmed.
* `Settings/projectpreferences.xml` - the Project Settings of the project (manual: Adjusting a Project's Settings). Git tracks it. Missing: unconfirmed.
* `Settings/compile.xml` - the choices of the compile panel. Git tracks it. Missing: unconfirmed.
* `Settings/Compile Formats/<name>.scrformat` - each compile format that the project holds. Git tracks them. Missing: unconfirmed.
* `Settings/favorites.xml` - the items that the Move To and Append menus show first, and how often you used each. `ScrivTools.scriv` has none. No rule ignores it. Missing: unconfirmed.
* `Settings/templateinfo.xml` and `Settings/template_compile.plist` - the title, category and icon of a project made as a template, and the compile it starts with. `ScrivTools.scriv` has none. No rule ignores them. Missing: unconfirmed.
* `Settings/pagesetup.plist` - the page setup on the Mac. `ScrivTools.scriv` has none. No rule ignores it. Missing: unconfirmed.
* `Settings/mobile.settings` and `Settings/mobile-outline.states` - what Scrivener for iOS keeps, and the items that it shows expanded. `ScrivTools.scriv` has none. No rule ignores them. Missing: unconfirmed.
* `Icons/` - the custom icons of the project. The manual says to put custom icons in the project, so that each person who opens it sees them (manual: Custom Icons, Removing icons). `ScrivTools.scriv` has none. No rule ignores them. Missing: unconfirmed.

What Scrivener keeps for one person or one sitting:

* `Files/user.lock` - the lock that Scrivener holds while the project is open. scriv-tools warns when it finds the lock. Git ignores it. When it is missing, Scrivener cannot warn you that the project is open twice (manual: Scrivener Everywhere).
* `Files/binder.autosave` and `Files/binder.backup` - zip archives, each with a copy of the `.scrivx` file. Git ignores them. Missing: unconfirmed.
* `Files/search.indexes` - the text of each item, for the search of the project. Git ignores it. When it is missing or wrong, Scrivener makes it again (manual: File Menu, Save and Rebuild Search Indexes).
* `Snapshots/<ID>.snapshots/snapshot.indexes` - the text of the snapshots, for search. Git ignores it. Missing: unconfirmed.
* `Files/writing.history` - the words that you wrote each day (manual: Writing History). Git ignores it. Missing: unconfirmed.
* `QuickLook/Preview.html` - the outline of the Draft folder that Quick Look shows in the Finder (manual: Opening Existing Projects). Git ignores it. Missing: unconfirmed.
* `Settings/recents.txt` - the items that you opened last, newest first. Git ignores it. Missing: unconfirmed.
* `Settings/ui-common.xml` - how Scrivener last showed the window of the project, on each platform: the binder, the editors and their splits, and the inspector. `item show` writes it. Git ignores it. Missing: unconfirmed. `item show` stops when the file is missing.
* `Settings/ui.plist` - the window state on the Mac, and the item that the bookmarks follow. `item show` writes it. Git ignores it. Missing: unconfirmed. `item show` stops when the file is missing.
* `Settings/ui.ini` - the window state on Windows. Git ignores it. Missing: unconfirmed.
* `Settings/User/` - the settings of one person, such as `folder-sync.settings` for Sync with External Folder (manual: Synchronised Folders). Git ignores it. Missing: unconfirmed.

A `.scriv` holds only Scrivener's own files. What tools leave beside a project, in the folder that holds its `.scriv`:

* `<project>.scriv.<ID>.scriv-tools-writing` - a file that a write of scriv-tools left when something cut the write short. `<ID>` is the ID of the write. A save stops while one is there. See [Saves and Scrivener](concepts.md#saves-and-scrivener). Git ignores it.

## Compare and merge versions

These commands work on two or three versions of a project, such as two checkouts of one repository. They read only the compile formats in the projects, never the formats of Scrivener or your formats.

### Compare two versions

```
scriv-tools version compare before/Notes.scriv Notes.scriv
```

`version compare` shows what changed, part by part: the binder, the text and notes of each item, synopses, styles, compile settings and formats, and project settings. In the text of an item, these marks show each paragraph:

* `-` - a paragraph that went.
* `+` - a paragraph that came.
* `~` - a paragraph whose words stayed, and whose look changed.

When the two versions read the same, `version compare` prints nothing. A different save date is not a change. Neither is what Scrivener records of your writing sessions. To see the full comparison as JSON, add `--json`.

A custom field shows as `custom.` and its title, such as `custom.Owner`. When two labels, statuses, keywords, section types or custom fields have one name, each shows its ID after the name. The writing targets are there too: `target` for the target of an item, and `targets` for those of the project.

### See a change in git

`git diff`, `git log -p` and `git show` print a change to a project as text, not as RTF and XML.

1. Set up git. See [Set up git to merge projects](#set-up-git-to-merge-projects).
2. Use the git commands as before.

```
git diff
git log -p Notes.scriv
```

For the text or the notes of a page, git diffs one line for each paragraph. Each footnote, annotation, link and picture has a line of its own under its paragraph. The line of a link gives its words and its target. The line of a picture gives its name and a short checksum of its file. For the `.scrivx` file, git diffs the title of each binder item, then the ID and the fields of the item. The project settings come last. The header of each change names the item above it. The dates that a save writes are not in the text.

* Git gives scriv-tools each committed version of a page as a copy with no path and no project. So the text of a page does not name its item. The path in the diff has the ID of the item.
* A change to only the look of a page shows no lines. To see it, use `version compare`.
* A file that is not whole, such as one with conflict marks or one cut off, shows as it is. A line on stderr names it.
* Git needs a `scriv-tools` on your PATH that has `version textconv`. Without it, git stops at the first page or `.scrivx` file with `fatal: unable to read files to diff`. To see the diff with no scriv-tools, add `--no-textconv`: `git diff --no-textconv`.
* To see the RTF and XML, add `--no-textconv` to the git command.

### Merge a version into yours

`version merge` takes a base and two versions made from it, ours and theirs. It saves into ours what theirs changed after the base.

```
scriv-tools version merge base/Notes.scriv Notes.scriv theirs/Notes.scriv
```

When both versions changed the same thing, the value of ours stays. The command lists the conflict, and exits with status 5. Words that one version adds stay between the words that the person typed them between. That is also true where the other version splits or joins paragraphs near them. Words that one version adds right where the other splits a paragraph are a conflict. So are different words that both versions add at one place. So is a new paragraph between two that the other version joins. Where one version takes words away, and the other splits or joins a paragraph right there, the merge reports a conflict. It also reports one where the changes can be read in two ways that give two texts. For example, one version takes away one of two like words, and the other adds a word between them. A blank paragraph that moves can be read in two ways too. In a table or a note, a split of a paragraph that the other version changed can be a conflict too. A new paragraph that both versions have is there once. Two new paragraphs at one place that share at least half of their words are a conflict. To use one side for each conflict in the text of an item, add `--take ours` or `--take theirs`. A synopsis that theirs changed is a conflict too when the file of either version has bytes that are not UTF-8. The conflict names the file.

A block of lines in one style, such as a code block or a quote, stays one block. A line that theirs adds to it goes in beside its other lines, also where ours adds something at the same place. The same is true for an item of a list. Two blocks side by side stay two. A paragraph that becomes a list item, or is one no more, keeps its font, size and tab stops. The Keep with Next and the header level of a paragraph merge too.

A style that one version removed stays where a merged item uses it. Two styles that have one name after the merge are a conflict, and both stay.

### Merge a git branch

To merge a branch or commit into the current branch with the merge drivers of scriv-tools, use `git merge`:

```
scriv-tools git merge origin/main
```

First, set up git. See [Set up git to merge projects](#set-up-git-to-merge-projects).

The command does not merge, and exits with status 1, in these conditions:

* The ref names no commit.
* HEAD is detached.
* The ref is the current branch.
* A merge is already in progress.
* The working tree has changes that are not committed.
* The merge drivers are not set, or a driver does not run. The command shows what the driver said.
* The `.gitattributes` of the current branch and of the ref do not have the `.scriv` merge rules.

When the `.gitattributes` of the current branch does not have the rules, the command uses the rules of the ref. It never fetches, pushes or aborts.

Two branches that change different items merge without a conflict. So do two branches that change different paragraphs of one item, or different words of one paragraph. The command makes the merge commit itself, with the message that git gives it, so no git hook runs on that commit. When both branches changed the same words of an item, the merge stays in progress, and the command exits with status 5. The command lists the conflicted files in three groups: `.scriv` pages, files that a driver merged, and other files. The working tree has the merged item, with the words of ours where both branches changed them.

Before the commit, the command looks in the merged pages for a style that the merged list of styles lacks, and puts it back in the list. This happens when one branch removed a style, or the whole list, and a page of the other one uses the style. When the style then has the name of another one, the merge stops before its commit, and the command names both. For a `git merge` without scriv-tools, the hook that `git setup` sets does the same work.

The command makes the merge commit with isomorphic-git, which has two limits. It reads only versions 2 and 3 of the git index. In a clone with `index.version=4` or `feature.manyFiles`, the merge stays in progress, and the command says that the commit failed. The merge commit also writes no reflog entry, so `git reflog` does not show it.

To resolve a conflict in an item:

1. Export the item.
2. Put the changes of both branches in the export file.
3. Import the file. The import writes the `docs.checksum` line of the item again.
4. Commit the merge with git.

### Merge one file

`version merge-scrivx` merges one `.scrivx` file, and writes the result over ours. It merges the items by ID and by field. The Draft, Research and Trash folders and the Binder and search results collections merge by kind, since a project has one of each. The dates that a save writes never conflict. `version merge-checksums` merges one `docs.checksum` file, line by line for each file. When both changed the checksum of the RTF file of a page, the line takes the checksum of the page as `version merge-page` merges it. When both changed the checksum of another file, ours stays, and the command lists the conflict.

`version merge-page` merges one file of a page, the text or the notes of an item: its RTF, its `.styles` or its `.comments`. It merges by paragraph and by word, as `version merge` merges the text of an item, and writes each file as the merged page has it. It reads the three versions of the whole page, and the styles of the project, from the commits that git merge joins. When both changed the same words, the words of ours stay, and the command lists the conflict.

`version merge-styles` merges the `Files/styles.xml` file of a project, its list of styles. Each style merges by its ID. A style that one side removed stays in the list where a merged page uses it. When both changed the same style, ours stays, and the command lists the conflict. Two styles that share a name after the merge are a conflict too.

A rebase, cherry-pick or revert gives a merge driver no record of the commit that it applies. So when one of them reaches a page that both sides changed, the page and its `docs.checksum` line stay in conflict. The list of styles stays in conflict too, when both sides changed it and one of them removed a style. Where only one side changed the list, git takes it as it is, and the hooks of `git setup` do not run. So a rebase or cherry-pick can leave a list that lacks a style that a page uses, with no word of it. A compile warns of each such page. Take main into a branch by merge. A merge on a base that git makes itself, when two branches have more than one merge base, stays in conflict in the same way.

A page in conflict has no marks in its file. The file holds one side alone where both sides changed the same place, and `git add` keeps that side. In a merge, a cherry-pick or a stash pop, that is the side of the current branch. In a rebase, it is the side of the branch that you rebase onto, and not of your own commit. Where one side deleted a file that the other changed, git keeps the changed file, on whichever side it is, and says so. The driver names each page that both sides changed by its title, with the side that the file holds. It also gives the git commands for the other side:

* `git show --textconv ':3:PATH'` - prints the text of the other side. `PATH` is the path of the file from the top of the repository.
* `git restore --theirs -- 'FILES'` - takes the other side of each file of the text in conflict. `FILES` is the pattern that the driver gives for the files of the text. A file that the other side deleted goes. Then `git add` resolves the conflict.

The four commands take their files in the order of a git merge driver, with the repository path last. Thus git can run them as merge drivers. `git setup` sets them up. The four commands exit with status 5 when there is a conflict.

### Move a change to a third project

`version edits` prints, as JSON, the edits that turn one version into another. `version apply` makes those edits on a third project, which is the same as the first version, and saves it.

```
scriv-tools version edits before/Notes.scriv after/Notes.scriv
scriv-tools version apply Notes.scriv before/Notes.scriv after/Notes.scriv
```

To undo a change, give the two versions in the opposite order. When an edit names a thing that the project does not have, `version apply` stops and writes nothing.

`version rebase` moves the change that theirs made to one item over the change that ours made, as a merge does. It prints the edits to make on ours, with the conflicts, as JSON. It writes nothing. It exits with status 5 when there is a conflict.

```
scriv-tools version rebase base/Notes.scriv Notes.scriv theirs/Notes.scriv --item ITEM_ID
```

Replace `ITEM_ID` with the binder ID of the item.

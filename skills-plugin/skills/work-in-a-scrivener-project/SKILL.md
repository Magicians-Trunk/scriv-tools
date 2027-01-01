---
name: work-in-a-scrivener-project
description: Read, edit and compile a Scrivener 3 project with the scriv-tools command line, and keep all of its formatting. Use when a task reads or changes a .scriv project, or makes Markdown from one.
---

# Work in a Scrivener project

scriv-tools reads, edits and compiles Scrivener 3 projects, and does not need Scrivener. This skill gives the steps. To see the options of a command, add `--help` to it, such as `scriv-tools item import --help`.

The commands below use these placeholders:

* `PROJECT` - the project: the `.scriv` folder, or the `.scrivx` file in it.
* `SELECTOR` - the items that a command works on, such as `id:12` or `'path:Draft/Chapter 1'`. For `item find`, `item export` and `item import`, add `heading:<text>` after it to name only the text under one heading.
* `ITEM` - a selector that names one item, such as `id:12`, with no `heading:`. A command for one item works on the whole item, and stops on a `heading:`.
* `NAME` - the path of an export, with no extension.

## Rules

* Run `scriv-tools --version` first. If the command is not there, stop. Tell the person to install scriv-tools.
* Change a project only through scriv-tools. Never edit, write or delete a file in a `.scriv` folder. The project holds formatting, styles and settings that Markdown cannot show, and scriv-tools keeps them.
* Check that Scrivener does not have the project open. While it does, the project has the file `Files/user.lock`. If the lock is there, stop. Ask the person to close the project.
* Read the result from stdout, and the messages from stderr. Add `--json` where a command takes it.
* Check the exit status of each command. Each status that is not 0 is a failure.
* Add `--no-input` to each command that can ask a question, so that it never waits for an answer.
* Never add `--yes`, `--force` or `--replace` without the person's yes.
* When a command refuses a change, stop. Tell the person what it said. Never make the change another way.

These exit statuses have the same meaning for each command:

* 2 - the command line is wrong.
* 3 - the project, an item or a file is not there.
* 4 - the system does not let the command use a file.

## Find and read items

1. Print the binder as JSON, with the binder ID, type and title of each item: `scriv-tools binder show PROJECT`.
2. Check which items a selector names, before you read or change them: `scriv-tools item find PROJECT SELECTOR --json`.
3. Print the text of one item, as the compile writes it: `scriv-tools item read PROJECT ITEM`. Add `--notes` to print its notes.

## Edit text

1. Take a snapshot of each item that you change, so that the person can go back to its old text: `scriv-tools snapshot take PROJECT ITEM SNAPSHOT_TITLE`. `SNAPSHOT_TITLE` is the title of the snapshot. A snapshot keeps the text of one item, and an item with no text has none.
2. Export the items to `NAME.md` and `NAME.json`: `scriv-tools item export PROJECT SELECTOR -o NAME`. The export also writes the items under them. With `heading:<text>`, it writes only the items that hold text of that section.
3. Change the text, headings, lists, quotes and code in `NAME.md`. Keep `NAME.json` beside it.
4. Do not change the compiled text after each item. It is the fenced block between two comments, and import refuses an item whose compiled text changed.
5. To change what Markdown cannot show, such as the space around a paragraph, change `NAME.json`. Then import that file in place of `NAME.md`.
6. See what the import would write, with the same selector: `scriv-tools item import PROJECT SELECTOR NAME.md --dry-run --json`.
7. Import the file: `scriv-tools item import PROJECT SELECTOR NAME.md`.

A paragraph whose words you change keeps its style and all of its other formatting. A new paragraph takes the look of the paragraph before it. Import writes nothing when one change cannot go into the project. It does not write an item that changed in the project after the export. Export that item again. Then make the change in the new file.

## Change the binder

Each of these commands works on one item and saves the project.

* Add a text under an item: `scriv-tools item add PROJECT ITEM --title TITLE`. `TITLE` is the title of the new item. Add `--folder` to add a folder. The command prints the binder ID of the new item.
* Move an item under the item that `TARGET` names: `scriv-tools item move PROJECT ITEM --to TARGET`. Add `--index` to give its position.
* Move an item to the Trash: `scriv-tools item trash PROJECT ITEM`.
* Change the status of an item: `scriv-tools item set PROJECT ITEM --status STATUS`. `STATUS` is the name of a status in the project. `item set` also changes the title, synopsis, label and custom fields. Only the options that you give change.

## Compile the project

1. List the compile formats of the project: `scriv-tools format list PROJECT --json`.
2. Compile the project: `scriv-tools project compile PROJECT --format FORMAT -o OUTPUT`. `FORMAT` is the name of a format from the list. Without `--format`, the compile uses the format that the project used last.
3. To compare the compile with the files that git has staged, add `--check`: `scriv-tools project compile PROJECT -o OUTPUT --check`. It writes nothing.

`OUTPUT` is the Markdown file that the compile writes. A project with a Text custom field titled TargetFile compiles to one file for each value of that field, and `OUTPUT` is the folder for them.

`--check` exits with status 6 when a staged file is different, or when git does not track a file that the compile makes. It exits with status 2 when `OUTPUT` is in no git repository.

When the project uses a setting that the compile does not make, the compile warns or stops. A warning names the setting and its pane, and the compile writes its files. A stop names the setting, and the compile writes nothing. Tell the person what it said.

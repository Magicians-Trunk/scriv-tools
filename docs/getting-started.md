# Get started

## Install scriv-tools

scriv-tools needs Node.js 22 or newer. Install scriv-tools from npm:

```
npm install scriv-tools
```

To install it with pnpm, use this command:

```
pnpm add scriv-tools
```

To see the list of commands, run `npx scriv-tools --help`. It shows the commands in groups, with examples. To see the options and examples of one command, put `--help` after the command name.


## Run scriv-tools by name

To run `scriv-tools` by its name from each shell, put a link to it in a bin folder:

```
npx scriv-tools link
```

The command shows the link and its target, and asks you to agree. The default folder is `~/.local/bin`. To use a different folder, add `--dir`. If the folder is not on your PATH, the command tells you the line to add for your shell.

The examples in this guide run `scriv-tools` by name.


## Install the skill for agents

scriv-tools has a skill for agents, `work-in-a-scrivener-project`. The skill gives an agent the steps to read, edit and compile a project. It runs `scriv-tools` by name. See [Run scriv-tools by name](#run-scriv-tools-by-name).

To install the skill in Claude Code, use these commands:

```
claude plugin marketplace add Magicians-Trunk/scriv-tools
claude plugin install scriv-tools@magicians-trunk-scriv-tools
```

To install the skill with APM, use this command:

```
apm install Magicians-Trunk/scriv-tools/skills-plugin
```

## Make a project and compile it

1. Make a blank project, `Notes.scriv`, in the folder `~/Writing`.
2. Write a page of Markdown, `first.md`.
3. Put the page in the Draft folder of the project.
4. Show the binder of the project. Each item in the output has its binder ID.
5. Compile the project to the file `Notes.md`.

The commands for these steps:

```
scriv-tools project new Notes --folder ~/Writing
echo 'These are my first words.' > first.md
scriv-tools item ingest ~/Writing/Notes.scriv path:Draft first.md
scriv-tools binder show ~/Writing/Notes.scriv
scriv-tools project compile ~/Writing/Notes.scriv -o Notes.md
```

`Notes.md` has the text of the page. The ingest adds the binder ID of the new item to the name of `first.md`, so that you can change the file and put it in again.

The new project also has one empty item in its Draft folder, and a set of styles and a compile format of its own. This format makes Markdown for a repository: it writes no metadata block, and it puts code in fences.


## Edit the text

1. Export the Draft folder to two files, `draft.md` and `draft.json`.
2. Open `draft.md`, and change the text of each item. Do not change the compiled text after the text of each item.
3. Import the changed file.

The commands for steps 1 and 3:

```
scriv-tools item export ~/Writing/Notes.scriv path:Draft -o draft
scriv-tools item import ~/Writing/Notes.scriv path:Draft draft.md
```

`path:Draft` is a selector. A selector names the items that a command works on. See [Selectors](concepts.md#selectors) and [Edit text](tasks.md#edit-text).

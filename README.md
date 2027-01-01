# scriv-tools

scriv-tools reads, edits and compiles Scrivener 3 projects. It is a command line tool and a TypeScript library. It builds on top of Scrivener, and works in Scrivener's own format.

> `scriv-tools` is maintained by The Magicians Trunk. `scriv-tools` is an independent tool and is not affiliated with, endorsed by, sponsored by, or officially connected to Literature & Latte Ltd. Scrivener is a trademark/product of Literature & Latte Ltd.
> 
Use scriv-tools for these tasks:

* Compile - make Markdown from a project, with the same text as the MultiMarkdown compile of Scrivener.
* Edit - write the text of items to Markdown, change it, and put it back in the project.
* Change the binder - add, move, copy, trash and delete items.
* Change the settings - change the lists, styles, templates and compile formats of a project.
* Merge - compare and merge two versions of a project, also as a git merge driver.
* Program - do the same work from TypeScript.

scriv-tools runs in continuous integration. GrimSpec, an editor for the documentation of a repository, uses its library.


## Install

scriv-tools needs Node.js 22 or newer. Install it from npm:

```
npm install scriv-tools
```

## Compile your first project

These commands make a blank project, put a page of Markdown in its Draft folder, and compile the project:

```
npx scriv-tools project new Notes
echo 'These are my first words.' > first.md
npx scriv-tools item ingest Notes.scriv path:Draft first.md
npx scriv-tools project compile Notes.scriv -o Notes.md
```

`Notes.md` has the text of the page. The project is `Notes.scriv`, in the current folder.

To see the list of commands, run `npx scriv-tools --help`. To see the options and examples of one command, run `npx scriv-tools <command> --help`.


## Use the library

This program compiles the same project, and prints its text. Save it as `compile.mjs` beside `Notes.scriv`, and run `node compile.mjs`:

```
import { compileModel, readModel } from 'scriv-tools';

console.log(await compileModel(await readModel('Notes.scriv')));
```

## Limits

scriv-tools does not make the other output formats of Scrivener, such as PDF or ePub. But it keeps the settings for them, and all formatting that Markdown does not use. Thus one project can hold a printed manual and the README files of a repository.


## Documentation

* [Get started](docs/getting-started.md) - install scriv-tools, make a project, and edit its text.
* [Concepts](docs/concepts.md) - selectors, arguments, export files and saves.
* [Tasks](docs/tasks.md) - the steps for each task.
* [Command reference](docs/command-reference.md) - each command, with its options and exit status.
* [The library](docs/library.md) - the same work from TypeScript.
* [Develop scriv-tools](docs/development.md) - make a release.

## License

Apache-2.0. See [LICENSE](https://github.com/Magicians-Trunk/scriv-tools/blob/main/LICENSE).

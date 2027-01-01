# Agent Instructions

These are the rules for the documentation of this package.

* The pages of this package are in `ScrivTools.scriv`, its docs project. `vp run docs:sync` writes `README.md`, `AGENTS.md`, `CLAUDE.md` and the pages in `docs/` from it. Never edit these files.
* Change a page only in the docs project, through the scriv-tools CLI. To change text, export the page, edit the export, and import it. To change the binder, use `item add`, `item move`, `item trash`, `item set` and the other binder commands.
* Never edit a file in a `.scriv` folder.
* A larger repository can hold this package as a folder, and make `ScrivTools.scriv` from a docs project of its own. There, change the pages as the `AGENTS.md` at its root says.
* When the CLI cannot make a change, stop and say so.
* An editor tool or the shell can write an escape, such as `\uNNNN`, as the real character. Check the bytes on the disk after you write one.
* To learn a command, run `scriv-tools <command> --help`. `docs/tasks.md` has the tasks, and `docs/command-reference.md` has the full command reference.
* Each document has one typed model. Each other form (RTF, Markdown, JSON, the editor) is a transform at the edge of the model. Only that edge works with strings. A compile format tells what a compile writes. It never tells what an edit can do.
* After each change, look for string operations (regex, slice, trim, replace, split) on a structured format. The parsed model must do that work. Move the work into the model, or tell why Scrivener itself defines that part as text. Put trims with the same cause into one named rule.
* scriv-tools is the Scrivener file format and nothing more. No editor concept goes in it: no session, no panel state and no interface words. What an editor makes from it stays in the editor, as calls to the library.
* GitHub is one compile format, as the formats of Scrivener are. It writes what its settings tell it. A behaviour that only code needs is a named setting of each format, which the GitHub format turns on. No code checks which format it is. There is no GitHub mode, and no switch for the reader of the Markdown.

In a larger repository, the rules of the `AGENTS.md` at its root apply here too.

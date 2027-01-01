# Develop scriv-tools

## Make a release that runs alone

To make a release, run this command in the package folder:

```
vp run release ../releases
```

The release goes in `../releases/<version>-<short sha>`. It has the npm tarball of the package and the `bin` folder. In `bin`, `scriv-tools.mjs` is the command line. The files beside it hold each group of commands and the modules that the groups share, with all their dependencies. The command line loads a group's file only when one of its commands runs. The `bin` folder needs only Node.

The tarball holds the `LICENSE` and `NOTICE` files from the root of the repository, and the `LICENSE-UNICODE` file of the package. If the tarball doesn't hold `LICENSE` and `NOTICE`, the release stops.

* A checkout with changes that are not committed gives `-dirty` after the sha.
* The command never writes over a release that exists.
* A release that fails removes the folder that it made.

To put the release on your PATH, run `bin/scriv-tools.mjs link`. To move the link to a newer release, run `link --replace` from the newer release.


## Check the compiles

A compile is correct only when it is the same as the compile of Scrivener, byte for byte. Each fixture in `test/fixtures/` is a small project that scriv-tools makes. The maintainers hold the compile of Scrivener for each of its formats, and test against it. The public repository leaves out those files, which end with `.md`, and the tests that compare with them, which end with `.recorded.test.ts`. The formats of the fixtures are their own. Each setting is the same as in a built-in format of Scrivener, so the tests run without Scrivener.

Each fixture comes from a description in the repository. No fixture holds a file that Scrivener wrote. One command makes them all, with the projects that a person opens in Scrivener for a check by hand. To make the fixtures, use this command in the package folder:

```
node test/make-fixture.ts FOLDER
```

Replace `FOLDER` with `test/fixtures` to make the fixtures of the repository again. For a new fixture, use a folder outside the repository. Open the project in Scrivener and compile it. Its output is a file that Scrivener wrote, so do not commit it to the public repository. A test makes each fixture again, and compares each file with the one in the repository.

To describe a project that you saved in Scrivener, run this command in the package folder:

```
node test/describe-files.ts PROJECT NAME
```

Replace `PROJECT` with the project's folder, and `NAME` with the name of its fixture. The script writes the description to `test/fixtures/described/`. Add the name to the list in `test/made-fixtures.ts`. Then make the fixture. In place of each picture, PDF and web page, the fixture gets a small one that code makes.

`ScrivTools.scriv` holds no file that Scrivener saved. scriv-tools writes each of its files from what the project says, with `writeAnew` of the library.

The formats, the styles and the preferences of a docs project or a template come from the same code. To make them again, run this command in the package folder:

```
node test/make-again.ts PROJECT
```

Replace `PROJECT` with a `.scriv` folder, a `.scrivtemplate` file or a `.scrformat` file. The script keeps the names and the IDs.

The user manual of Literature & Latte is a large real project. You compare it by hand:

```
scripts/compare_ll_manual.sh WORK_FOLDER
```

Replace `WORK_FOLDER` with a folder outside the repository. The script downloads the source project of the manual into that folder. It waits while you compile the project in Scrivener. Then it compiles the same copy with scriv-tools, and compares the two. The licence of the manual allows no copies, so the repository has no part of it.

The RTF writer and the save have checks by hand too. To check the RTF writer, run this command in the package folder:

```
node scripts/writer-check.ts FOLDER
```

Run it in The Trunk's repository, since it compares with the texts that Scrivener compiled. The public repository has neither those texts nor the script. Replace `FOLDER` with a folder outside the repository. The script copies each fixture project into that folder. It writes the RTF of each document again from its rich text model alone. Open each copy in Scrivener, and compile it. Each compile must be the same as the compile of the fixture, byte for byte.

To check the save, run this command in the package folder:

```
node scripts/save-check.ts FOLDER
```

Replace `FOLDER` with a folder outside the repository. The script saves an edited copy of the basic fixture into that folder, with its own compile of the copy, `basic-saved.md`. Open the copy in Scrivener. It must show each edit, and a search must find the new text. Its compile must be the same as `basic-saved.md`, byte for byte.

To check the save of a compile format too, add a project after `FOLDER`, whose last compile format Scrivener saved. The script then also saves a copy with that format changed, with its own compile of the copy, `format-saved.md`. Compile the copy in Scrivener with the changed format, and compare the two.


## Check against the real git, the real disk and Scrivener

The tests of the `git` commands start no git. They read and write each repository with isomorphic-git, on a disk in memory. Only the merge of `scriv-tools git merge` runs the git CLI, with the merge drivers. The command makes the merge commit with isomorphic-git. The tests put a fake in place of the merge.

The live checks run the real git. They merge a real project with the merge drivers of this package.

Two more live checks use the real disk of the computer, where the tests use a disk in memory. One saves a project, and checks that the disk holds the same files as a save in memory. The other makes the link of `scriv-tools link`, and checks that the system finds the command line through it.

One more live check reads the installed Scrivener. It reads the labels of the compile window out of the app's interface files. It fails on a label that no register entry gives and that is no button or note of the window, and on a label of the register that the window does not show. So it shows what a new version of Scrivener adds, renames or takes away. It also compiles a small project with each compile format that Scrivener ships. It fails where one stops on a setting that the register does not name.

Another live check compares each fixture and the blank project with those that Scrivener saved. It names each difference. It also writes each text of those projects again, and checks that the text stays the same. Those projects are not in the repository. Set `SCRIVENER_ORIGINALS` to the folder that holds them. Without it, the check fails.

To run the live checks of scriv-tools, run this command in the package folder:

```
vp run live:check
```

The checks make their repositories and files in temporary folders, and remove them after.

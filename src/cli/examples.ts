/** The examples that each command's `--help` gives, by its whole command line. */

import type { Example } from '@magicians/command-line/tool';

export const EXAMPLES: Readonly<Record<string, readonly Example[]>> = {
  'scriv-tools': [
    [
      'Print the ID, binder path and title of each item in the Draft folder.',
      'scriv-tools item find Notes.scriv path:Draft',
    ],
    [
      'Write a chapter to chapter.md and chapter.json, to edit.',
      "scriv-tools item export Notes.scriv 'path:Draft/Chapter 1' -o chapter",
    ],
    [
      'Put the edited chapter back into the project.',
      "scriv-tools item import Notes.scriv 'path:Draft/Chapter 1' chapter.md",
    ],
    [
      'Compile the Draft folder to Notes.md.',
      'scriv-tools project compile Notes.scriv -o Notes.md',
    ],
  ],

  'scriv-tools item find': [
    [
      'Print the ID, the binder path and the title of a chapter.',
      "scriv-tools item find Notes.scriv 'path:Draft/Chapter 1'",
    ],
    [
      'Print each item in the Draft folder whose text has the word TODO, as JSON.',
      'scriv-tools item find Notes.scriv path:Draft text:TODO --json',
    ],
  ],
  'scriv-tools item export': [
    [
      'Write a chapter to chapter.md and chapter.json.',
      "scriv-tools item export Notes.scriv 'path:Draft/Chapter 1' -o chapter",
    ],
    [
      'Write only the Setup section of the chapter.',
      "scriv-tools item export Notes.scriv 'path:Draft/Chapter 1' heading:Setup -o setup",
    ],
  ],
  'scriv-tools item import': [
    [
      'Put the edited chapter back into the project.',
      "scriv-tools item import Notes.scriv 'path:Draft/Chapter 1' chapter.md",
    ],
    [
      'Put back only the Setup section.',
      "scriv-tools item import Notes.scriv 'path:Draft/Chapter 1' heading:Setup setup.md",
    ],
  ],
  'scriv-tools item ingest': [
    [
      'Put the Markdown files in docs/ into the Draft folder.',
      'scriv-tools item ingest Notes.scriv path:Draft docs/',
    ],
  ],

  'scriv-tools item add': [
    [
      'Add a text item named Chapter 2 at the end of the Draft folder.',
      "scriv-tools item add Notes.scriv path:Draft --title 'Chapter 2'",
    ],
    [
      'Add a binder folder named Ideas at the top of the binder.',
      'scriv-tools item add Notes.scriv --top --folder --title Ideas',
    ],
  ],
  'scriv-tools item show': [
    [
      'Make the project open on the item with the ID 12.',
      'scriv-tools item show Notes.scriv id:12',
    ],
  ],
  'scriv-tools item move': [
    [
      'Move the item with the ID 12 to the start of the Draft folder.',
      'scriv-tools item move Notes.scriv id:12 --to path:Draft --index 0',
    ],
  ],
  'scriv-tools item trash': [
    ['Move the item with the ID 12 to the Trash.', 'scriv-tools item trash Notes.scriv id:12'],
  ],
  'scriv-tools item delete': [
    [
      'Delete the item with the ID 12, which is in the Trash.',
      'scriv-tools item delete Notes.scriv id:12',
    ],
  ],
  'scriv-tools trash empty': [
    ['Delete all items in the Trash.', 'scriv-tools trash empty Notes.scriv'],
  ],
  'scriv-tools item convert': [
    [
      'Change the item with the ID 12 into a binder folder.',
      'scriv-tools item convert Notes.scriv id:12 --to folder',
    ],
  ],
  'scriv-tools item set': [
    [
      'Change the title and status of the item with the ID 12.',
      "scriv-tools item set Notes.scriv id:12 --title 'Chapter 2' --status Done",
    ],
    [
      'Set the custom field owner of the item to Sam.',
      'scriv-tools item set Notes.scriv id:12 --field owner --value Sam',
    ],
  ],
  'scriv-tools item copy': [
    [
      'Copy the item with the ID 12, and the items under it, into the Draft folder of Book.scriv.',
      'scriv-tools item copy Notes.scriv id:12 Book.scriv --to path:Draft',
    ],
    [
      'Make a new project, Part.scriv, from the item and the items under it.',
      'scriv-tools item copy Notes.scriv id:12 Part.scriv --new',
    ],
  ],

  'scriv-tools project compile': [
    [
      'Compile the Draft folder to Notes.md.',
      'scriv-tools project compile Notes.scriv -o Notes.md',
    ],
    [
      'Write one file for each value of the custom field targetfile, under this folder.',
      'scriv-tools project compile Notes.scriv --field targetfile -o .',
    ],
    [
      'Compile a project with a TargetFile custom field to one file, Notes.md.',
      'scriv-tools project compile Notes.scriv --one-file -o Notes.md',
    ],
    [
      'Compare those files with the files that git has staged, and write nothing.',
      'scriv-tools project compile Notes.scriv --field targetfile -o . --check',
    ],
  ],
  'scriv-tools project uncompile': [
    [
      'Print where each change to Notes.md maps in the project, and change nothing.',
      'scriv-tools project uncompile Notes.scriv -o Notes.md --dry-run',
    ],
    [
      'Bring the changes to the files under this folder back into the project.',
      'scriv-tools project uncompile Notes.scriv -o .',
    ],
  ],
  'scriv-tools binder show': [['Print the binder as JSON.', 'scriv-tools binder show Notes.scriv']],
  'scriv-tools item read': [
    [
      'Print the compiled text of the item first in the Draft folder.',
      'scriv-tools item read Notes.scriv path:Draft/first',
    ],
    ['Print the notes of the item.', 'scriv-tools item read Notes.scriv path:Draft/first --notes'],
  ],
  'scriv-tools project choices': [
    ['Print the compile choices as JSON.', 'scriv-tools project choices Notes.scriv'],
    [
      'Change the choices that choices.json holds, and save the project.',
      'scriv-tools project choices Notes.scriv --set choices.json',
    ],
  ],

  'scriv-tools format show': [
    [
      'Print the design of the compile format GitHub.',
      'scriv-tools format show Notes.scriv GitHub',
    ],
  ],
  'scriv-tools format use': [
    ['Compile with the format GitHub from now on.', 'scriv-tools format use Notes.scriv GitHub'],
  ],
  'scriv-tools format new': [
    ['Make a new format named Site.', 'scriv-tools format new Notes.scriv Site'],
  ],
  'scriv-tools format copy': [
    [
      'Copy the format GitHub into the project as Site.',
      'scriv-tools format copy Notes.scriv GitHub Site',
    ],
  ],
  'scriv-tools format delete': [
    ['Delete the format Site from the project.', 'scriv-tools format delete Notes.scriv Site'],
  ],
  'scriv-tools format export': [
    [
      'Write the format Site to Site.scrformat, for another project to import.',
      'scriv-tools format export Notes.scriv Site -o Site.scrformat',
    ],
  ],
  'scriv-tools format import': [
    [
      'Import Site.scrformat into a project that already has a format Site, as Site 2.',
      "scriv-tools format import Essay.scriv Site.scrformat --name 'Site 2'",
    ],
    [
      'Import Site.scrformat and Print.scrformat in one import, with the format of Print.scrformat as Print 2.',
      "scriv-tools format import Essay.scriv Site.scrformat Print.scrformat --name 'Print.scrformat=Print 2'",
    ],
  ],
  'scriv-tools format fix-ids': [
    [
      'Give the compile formats that share an ID new IDs.',
      'scriv-tools format fix-ids Notes.scriv',
    ],
  ],
  'scriv-tools format set': [
    [
      'Make the format Site write Pandoc syntax.',
      'scriv-tools format set Notes.scriv Site --pandoc yes',
    ],
  ],
  'scriv-tools format metadata': [
    [
      'Set the metadata key title of the project.',
      "scriv-tools format metadata Notes.scriv --key title --value 'My Notes'",
    ],
  ],
  'scriv-tools format layout': [
    [
      'Put the prefix "Chapter " before each title of the layout Folder Title.',
      "scriv-tools format layout Notes.scriv 'Folder Title' --format GitHub --title-prefix 'Chapter '",
    ],
    [
      'Print the layout Folder Title as JSON, with the style of each part.',
      "scriv-tools format layout Notes.scriv 'Folder Title' --format GitHub",
    ],
    [
      'Give the title of the layout Folder Title the paragraph style Heading 1.',
      "scriv-tools format layout Notes.scriv 'Folder Title' --format GitHub --title-style 'Heading 1'",
    ],
  ],
  'scriv-tools format assign': [
    [
      'Give the section type Heading the layout Folder Title.',
      "scriv-tools format assign Notes.scriv Heading 'Folder Title' --format GitHub",
    ],
  ],
  'scriv-tools format style': [
    [
      'Put two asterisks before and after the text in the style Strong.',
      "scriv-tools format style Notes.scriv Strong --format Site --prefix '**' --suffix '**'",
    ],
  ],
  'scriv-tools format list': [
    ['Print the compile formats that the project can use.', 'scriv-tools format list Notes.scriv'],
  ],

  'scriv-tools project lists': [
    ["Print the project's lists as JSON.", 'scriv-tools project lists Notes.scriv'],
  ],
  'scriv-tools section-type add': [
    ['Add the section type Appendix.', 'scriv-tools section-type add Notes.scriv Appendix'],
  ],
  'scriv-tools section-type set': [
    [
      'Change the name of the section type Appendix to Annex.',
      'scriv-tools section-type set Notes.scriv Appendix --name Annex',
    ],
  ],
  'scriv-tools section-type remove': [
    ['Remove the section type Annex.', 'scriv-tools section-type remove Notes.scriv Annex'],
  ],
  'scriv-tools section-type level': [
    [
      'Give the binder folders at the first level the section type Heading.',
      'scriv-tools section-type level Notes.scriv folders 0 Heading',
    ],
  ],
  'scriv-tools label add': [['Add the label Idea.', 'scriv-tools label add Notes.scriv Idea']],
  'scriv-tools label set': [
    ['Make Idea the label that new items get.', 'scriv-tools label set Notes.scriv Idea --default'],
    ['Make the label Idea orange.', 'scriv-tools label set Notes.scriv Idea --color 1,0.5,0'],
  ],
  'scriv-tools label remove': [
    ['Remove the label Idea.', 'scriv-tools label remove Notes.scriv Idea'],
  ],
  'scriv-tools label title': [
    ['Change the title of the label list to Kind.', 'scriv-tools label title Notes.scriv Kind'],
  ],
  'scriv-tools status add': [['Add the status Done.', 'scriv-tools status add Notes.scriv Done']],
  'scriv-tools status set': [
    [
      'Change the name of the status Done to Finished.',
      'scriv-tools status set Notes.scriv Done --name Finished',
    ],
  ],
  'scriv-tools status remove': [
    ['Remove the status Finished.', 'scriv-tools status remove Notes.scriv Finished'],
  ],
  'scriv-tools status title': [
    ['Change the title of the status list to Stage.', 'scriv-tools status title Notes.scriv Stage'],
  ],
  'scriv-tools field add': [
    [
      'Add the List field Owner, and print its ID.',
      'scriv-tools field add Notes.scriv Owner --type List',
    ],
  ],
  'scriv-tools field set': [
    [
      'Change the title of the field with the ID owner.',
      "scriv-tools field set Notes.scriv owner --title 'Written by'",
    ],
  ],
  'scriv-tools field remove': [
    ['Remove the field with the ID owner.', 'scriv-tools field remove Notes.scriv owner'],
  ],
  'scriv-tools field choice': [
    [
      'Add the choice Sam to the List field owner.',
      'scriv-tools field choice Notes.scriv owner Sam --add',
    ],
  ],
  'scriv-tools style add': [
    ['Add the character style Term.', 'scriv-tools style add Notes.scriv Term --type Char'],
  ],
  'scriv-tools style set': [
    [
      'Give the style Term the keyboard shortcut 5.',
      'scriv-tools style set Notes.scriv Term --shortcut 5',
    ],
  ],
  'scriv-tools style remove': [
    ['Delete the style Term.', 'scriv-tools style remove Notes.scriv Term'],
    [
      'Take the style ID 42, which the stylesheet does not have, out of the lists that name it.',
      'scriv-tools style remove Notes.scriv id:42',
    ],
  ],

  'scriv-tools project files': [
    ["Print the project's other files as JSON.", 'scriv-tools project files Notes.scriv'],
  ],
  'scriv-tools snapshot list': [
    [
      'Print the snapshots of the item with the ID 12.',
      'scriv-tools snapshot list Notes.scriv id:12',
    ],
  ],
  'scriv-tools snapshot take': [
    [
      'Take a snapshot of the item with the ID 12, with the title Before edits.',
      "scriv-tools snapshot take Notes.scriv id:12 'Before edits'",
    ],
  ],
  'scriv-tools snapshot read': [
    [
      'Print the RTF text of a snapshot of the item with the ID 12.',
      "scriv-tools snapshot read Notes.scriv id:12 '2026-10-24 22:41:10 -0400'",
    ],
  ],
  'scriv-tools snapshot delete': [
    [
      'Delete a snapshot of the item with the ID 12.',
      "scriv-tools snapshot delete Notes.scriv id:12 '2026-10-24 22:41:10 -0400'",
    ],
  ],

  'scriv-tools project new': [
    ['Make a blank project, Notes.scriv, in this folder.', 'scriv-tools project new Notes'],
    [
      'Make a project from a template.',
      'scriv-tools project new Notes --template Essay.scrivtemplate --author-file author.json',
    ],
  ],
  'scriv-tools project scrub': [
    [
      'Make a copy of the project for a test fixture.',
      'scriv-tools project scrub Notes.scriv test/fixtures/notes.scriv',
    ],
  ],
  'scriv-tools project mac-device': [
    [
      'Remove the name of this computer from the project file.',
      'scriv-tools project mac-device Notes.scriv',
    ],
  ],
  'scriv-tools template list': [
    ['Print the templates in the folder templates.', 'scriv-tools template list templates'],
  ],
  'scriv-tools template save': [
    [
      'Save the project as a template, with its styles.',
      'scriv-tools template save Notes.scriv -o Notes.scrivtemplate --title Notes --category NonFiction --icon-image icon.png --styles yes',
    ],
  ],

  'scriv-tools version compare': [
    [
      'Print what changed between two versions of a project.',
      'scriv-tools version compare old/Notes.scriv Notes.scriv',
    ],
  ],
  'scriv-tools version merge': [
    [
      'Merge the changes in theirs into ours.',
      'scriv-tools version merge base/Notes.scriv Notes.scriv theirs/Notes.scriv',
    ],
  ],
  'scriv-tools version merge-scrivx': [
    [
      'Set this command as the merge driver of .scrivx files in git.',
      "git config merge.scrivx.driver 'scriv-tools version merge-scrivx %O %A %B %P'",
    ],
  ],
  'scriv-tools version merge-checksums': [
    [
      'Set this command as the merge driver of docs.checksum files in git.',
      "git config merge.scriv-checksums.driver 'scriv-tools version merge-checksums %O %A %B %P'",
    ],
  ],
  'scriv-tools version merge-page': [
    [
      "Set this command as the merge driver of the RTF files of a project's pages in git.",
      "git config merge.scriv-page.driver 'scriv-tools version merge-page %O %A %B %P'",
    ],
  ],
  'scriv-tools version merge-styles': [
    [
      'Set this command as the merge driver of the Files/styles.xml files of projects in git.',
      "git config merge.scriv-styles.driver 'scriv-tools version merge-styles %O %A %B %P'",
    ],
  ],
  'scriv-tools version textconv': [
    [
      'Print the .scrivx file of a project as text.',
      'scriv-tools version textconv Notes.scriv/Notes.scrivx',
    ],
    [
      'Set this command as the text of the scriv diff driver in git.',
      "git config diff.scriv.textconv 'scriv-tools version textconv --'",
    ],
  ],
  'scriv-tools version edits': [
    [
      'Print the edits between two versions of a project.',
      'scriv-tools version edits old/Notes.scriv Notes.scriv',
    ],
  ],
  'scriv-tools version apply': [
    [
      'Make the changes between two versions on a third version.',
      'scriv-tools version apply Book.scriv old/Notes.scriv Notes.scriv',
    ],
  ],
  'scriv-tools version rebase': [
    [
      'Print the edits that move the change of theirs to item 12 onto ours.',
      'scriv-tools version rebase base/Notes.scriv Notes.scriv theirs/Notes.scriv --item 12',
    ],
  ],
  'scriv-tools git setup': [
    ['Set up this repository, and ask first.', 'scriv-tools git setup'],
    ['Set up this repository with no question.', 'scriv-tools git setup --yes'],
  ],
  'scriv-tools git status': [
    ['Print the setup of this repository.', 'scriv-tools git status'],
    ['Print the setup as JSON.', 'scriv-tools git status --json'],
  ],
  'scriv-tools git merge': [
    ['Merge origin/main into this branch.', 'scriv-tools git merge origin/main'],
  ],
  'scriv-tools git complete-styles': [
    [
      'Set the event of a hook: git runs it before it commits a merge.',
      'git config hook.scriv-styles.event pre-merge-commit',
    ],
    [
      'Set this command as that hook.',
      "git config hook.scriv-styles.command 'scriv-tools git complete-styles'",
    ],
  ],
  'scriv-tools link': [
    ['Put a link to this scriv-tools in ~/.local/bin.', 'scriv-tools link'],
    ['Remove the link, with no question.', 'scriv-tools link --remove --yes'],
  ],
};

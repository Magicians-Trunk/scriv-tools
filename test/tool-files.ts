/** Files as AI tools write them, all made up: a README, rules for agents, a skill, a plan, a hand-off and a how-to. */

/** Each file, by its name. */
export const TOOL_FILES: Record<string, string> = {
  'readme.md': `# Tidepool

**Tidepool** is a small command line tool that watches a folder and sends each new file to a bucket.

## Features

- **Fast** - only new files go up.
- **Safe** - each upload has a checksum.
- **Small** - one binary, with no runtime.

## Quick start

1. **Install the tool**

   \`\`\`bash
   brew install tidepool
   \`\`\`

2. **Make a config file**

   Tidepool looks for \`tidepool.toml\` in the folder that you watch:

   \`\`\`toml
   [bucket]
   name = "shells"
   region = "eu-west-1"

   [watch]
   every = "30s"
   \`\`\`

3. **Start the watch**

   \`\`\`bash
   tidepool watch ./out
   \`\`\`

   The first run can take a minute.

4. **Look at the log**

   > The log never holds a file's content.

## Options

| Option | Default | What it does |
| ------ | ------- | ------------ |
| \`--every\` | \`30s\` | How often it looks |
| \`--dry-run\` | off | Prints the plan alone |

- Use \`--every\` for a slow disk.
- Use \`--dry-run\` first:

  \`\`\`bash
  tidepool watch ./out --dry-run
  \`\`\`

- Then take it off.

## License

MIT
`,
  'agents.md': `# Agent Guidelines

Rules for agents that work in this repository. Read them **before** you change a file.

## Commands

- Build: \`make build\`
- Test one file:

  \`\`\`sh
  make test FILE=src/shell.test.ts
  \`\`\`

- Lint: \`make lint\`

## Code style

1. **Imports**
   - Group them by origin.
   - Never use a wildcard:

     \`\`\`ts
     // Bad
     import * as shell from './shell';

     // Good
     import { open } from './shell';
     \`\`\`

   - Sort each group.
2. **Errors**
   - Throw an \`Error\` with a message that says what to do.
   - Never swallow one.
3. **Tests**
   1. Write the test first.
   2. See it fail.
   3. Make it pass.

## Boundaries

> Never push to \`main\`. Open a pull request, and wait for a review.

- ✅ **Always** run the tests before a commit
- ⚠️ **Ask first** before you add a package
- 🚫 **Never** commit a secret

## When you get stuck

1. Read the error again.

   Most errors name the file and the line.

2. Search the code:

   \`\`\`sh
   rg "the words of the error" src/
   \`\`\`

3. Ask.
`,
  'skill.md': `---
name: release-notes
description: Write the notes of a release from the commits since the last tag. Use when someone asks for a changelog.
---

# Release notes

Write notes that a user of the tool can read.

## Steps

1. Find the last tag:
   \`\`\`bash
   git describe --tags --abbrev=0
   \`\`\`
2. List the commits since then:
   \`\`\`bash
   git log v1.2.0..HEAD --oneline
   \`\`\`
3. Sort each commit into a group:
   - **Added** - a new feature
   - **Fixed** - a bug that went away
   - **Changed** - all the rest
4. Write the notes in this form:
   \`\`\`markdown
   ## 1.3.0

   ### Added

   - Tidepool can watch two folders.
   \`\`\`
5. Show them to the person, and wait for a yes.

## Examples

**Input**: \`fix: watch no longer stops on a broken link\`

**Output**:

\`\`\`markdown
### Fixed

- The watch goes on past a broken link.
\`\`\`

## Do not

- Copy a commit message as it is.
- Name a person.
- Leave out a breaking change:

  > A breaking change goes first, with what to do about it.
`,
  'plan.md': `# Plan: Two folders in one watch

## Goal

Let one \`tidepool watch\` take more than one folder.

## Phase 1: Config

- [x] Read a list of folders
- [ ] Refuse a folder that is inside another one
- [ ] Test it

## Phase 2: Watch

### Task 2.1: One queue

**Files:**

- Change: \`src/queue.ts\`
- Test: \`test/queue.test.ts\`

**Steps:**

1. Write the test that fails.

   \`\`\`ts
   it('keeps the order of two folders', () => {
     const queue = new Queue(['a', 'b']);

     expect(queue.next()).toBe('a');
   });
   \`\`\`

2. Run it. It fails with \`Queue is not a constructor\`.

3. Write the least code that makes it pass.

   \`\`\`ts
   export class Queue {
     constructor(private readonly folders: string[]) {}

     next() {
       return this.folders.shift();
     }
   }
   \`\`\`

4. Run it again, then commit:

   \`\`\`bash
   git add src/queue.ts test/queue.test.ts
   git commit -m "feat: one queue for all folders"
   \`\`\`

### Task 2.2: One log

1. Give each line its folder.
2. Keep the old form for one folder.

## Risks

| Risk | How likely | What we do |
| --- | --- | --- |
| Two folders on two disks | Low | Compare by path |
| A folder goes away | High | Go on, and say so |

## Open questions

1. Is ten folders enough?
2. What of a folder on a share?
   - It has no events.
   - We could look every minute.
`,
  'hand-off.md': `# Hand-off: the queue work

*Status on Tuesday evening.*

## Where things stand

1. **The queue is done.** All 14 tests pass:

   \`\`\`text
   Test Files  2 passed (2)
        Tests  14 passed (14)
   \`\`\`

2. **The log is half done.** Two things are left:

   - the folder's name on each line
   - the old form for one folder

3. **The docs are not started.**

## What I tried

* A queue for each folder. It lost the order:

  \`\`\`text
  b/1.txt
  a/1.txt
  \`\`\`

  So I went back to one queue.

* A lock around \`next()\`. It made no difference.

## Next steps

3. Finish the log.
4. Write the docs.

> **Note:** \`src/log.ts\` has a change that is not committed.

---

Ask in the channel when something is not clear.
`,
  'how-to.md': `# Set up a new machine

You need about ten minutes.

## Before you start

1. A machine with macOS 14 or later
2. An account with these rights:
   1. Read the packages
   2. Write to the bucket
3. A key, which you make like this:

   \`\`\`bash
   ssh-keygen -t ed25519
   \`\`\`

   Press Return at each question.

   Then copy the public key:

   \`\`\`bash
   pbcopy < ~/.ssh/id_ed25519.pub
   \`\`\`

## Install

1. Get the code.

   \`\`\`bash
   git clone https://example.com/tidepool.git
   cd tidepool
   \`\`\`

2. Install the tools:

   - On macOS:

     \`\`\`bash
     brew bundle
     \`\`\`

   - On Linux:

     \`\`\`bash
     sudo apt install make golang
     \`\`\`

   Each takes a while.

3. Build it: \`make build\`.

## Problems

**The build stops early**

If the message is \`missing go.sum\`, run \`go mod tidy\` and build again.

**The upload stops**

1. Look at the clock. A wrong time breaks the signature.
2. Look at the key:

   > A key works for 90 days.

3. Make a new key.
`,
};

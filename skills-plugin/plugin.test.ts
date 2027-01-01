import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Nodes } from 'mdast';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { beforeAll, describe, expect, it } from 'vite-plus/test';
import { parseAllDocuments } from 'yaml';
import { usageErrorOf } from '@magicians/command-line/run';
import packageJson from '../package.json' with { type: 'json' };
import marketplace from '../.claude-plugin/marketplace.json' with { type: 'json' };
import { tool } from '../src/cli/main.ts';
import plugin from './.claude-plugin/plugin.json' with { type: 'json' };

// The command line loads each group of commands as it first reads one, which no test is to wait for.
beforeAll(async () => {
  await import('../src/cli/whole.ts');
});

const packageFolder = join(import.meta.dirname, '..');
const skillsFolder = join(import.meta.dirname, 'skills');
const skillIds = readdirSync(skillsFolder);

function readSkill(id: string): string {
  return readFileSync(join(skillsFolder, id, 'SKILL.md'), 'utf8');
}

/**
 * A `SKILL.md`'s frontmatter. The Agent Skills format opens the file with it as a YAML document,
 * so it is the first document of the file read as a YAML stream.
 */
function frontmatter(id: string): unknown {
  return parseAllDocuments(readSkill(id))[0]?.toJS();
}

/** The text of each code block and code span under `node`. */
function codeIn(node: Nodes): string[] {
  if (node.type === 'code' || node.type === 'inlineCode') {
    return [node.value];
  }
  return 'children' in node ? node.children.flatMap(codeIn) : [];
}

/** Each scriv-tools command line in a skill's Markdown, one to a line of its code. */
function commandLinesIn(markdown: string): string[] {
  return codeIn(fromMarkdown(markdown))
    .flatMap((code) => code.split('\n'))
    .filter((line) => line.startsWith(`${tool.name} `));
}

/** A command line's words after the tool's name, as a shell splits them: a quoted word is one word. */
function argsOf(line: string): string[] {
  return [...line.matchAll(/'([^']*)'|"([^"]*)"|(\S+)/g)]
    .map(([, single, double, plain]) => single ?? double ?? plain ?? '')
    .slice(1);
}

/** What scriv-tools says when it stops on a command line before its command runs, or nothing. */
function problemWith(line: string): Promise<string | undefined> {
  return usageErrorOf(tool, argsOf(line));
}

describe('the scriv-tools skills plugin', () => {
  it("keeps plugin.json, the marketplace entry and the package's version in step", () => {
    expect(plugin.name).toBe('scriv-tools');
    expect(marketplace.plugins.map((entry) => entry.name)).toEqual([plugin.name]);
    expect(marketplace.plugins.map((entry) => entry.version)).toEqual([plugin.version]);
    expect(plugin.version).toBe(packageJson.version);
  });

  it("finds the plugin from the marketplace at the package's root", () => {
    expect(marketplace.plugins.map((entry) => join(packageFolder, entry.source))).toEqual([
      import.meta.dirname,
    ]);
  });

  it('has at least one skill', () => {
    expect(skillIds.length).toBeGreaterThan(0);
  });

  it.each(skillIds)('gives %s a name matching its folder and a description', (id) => {
    expect(frontmatter(id)).toMatchObject({ name: id, description: expect.stringMatching(/\S/) });
  });

  it.each(skillIds)('names in %s only commands and options that scriv-tools has', async (id) => {
    const lines = commandLinesIn(readSkill(id));
    const problems = await Promise.all(lines.map(problemWith));
    expect(lines.length).toBeGreaterThan(0);
    expect(problems.filter((problem) => problem !== undefined)).toEqual([]);
  });
});

describe('the check of a command line in a skill', () => {
  it.each([
    ['scriv-tools item import Notes.scriv id:12 chapter.md --dry-run --json', undefined],
    ["scriv-tools item export Notes.scriv 'path:Draft/Chapter 1' -o chapter", undefined],
    ['scriv-tools item import --help', undefined],
    ['scriv-tools item frob Notes.scriv', 'scriv-tools item has no command frob.'],
    [
      'scriv-tools item import Notes.scriv id:12 chapter.md --dry-rn',
      'scriv-tools item import has no option --dry-rn. The nearest option is --dry-run.',
    ],
    ['scriv-tools item export Notes.scriv id:12', 'scriv-tools item export needs -o, --output.'],
    ['scriv-tools item read Notes.scriv', 'scriv-tools item read needs SELECTOR.'],
    ['scriv-tools item', 'scriv-tools item needs a command.'],
    ['scriv-tools --version', undefined],
  ])('reads %s', async (line, problem) => {
    expect(await problemWith(line)).toBe(problem);
  });

  it('finds each command line in the code of a skill, and nothing else', () => {
    const markdown = [
      'Run `scriv-tools binder show PROJECT`, not `vp run docs:sync`.',
      '',
      '```',
      'scriv-tools item find PROJECT SELECTOR --json',
      'echo done',
      '```',
      '',
      'scriv-tools item trash in plain text.',
    ].join('\n');
    expect(commandLinesIn(markdown)).toEqual([
      'scriv-tools binder show PROJECT',
      'scriv-tools item find PROJECT SELECTOR --json',
    ]);
  });
});

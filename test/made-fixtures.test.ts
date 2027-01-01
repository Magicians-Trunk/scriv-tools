import { beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { TARGET_FILE_FIELD } from '../src/compile/target-file.ts';
import { flatten, openInMemory } from '../src/project/project.ts';
import { heldFixture, heldFolder } from './held-fixture.ts';
import { committedPart, DESCRIBED, MADE_FIXTURES, sittingFolder } from './made-fixtures.ts';
import type { MakeFixture } from './made-fixtures.ts';
import type { Building } from './sitting-build.ts';
import { buildSteps, SITTING_PROJECTS } from './sitting-projects.ts';
import * as fs from 'node:fs';
import * as path from 'node:path';

/** Files by their paths, in order, each as Latin-1 text, which shows every byte. */
const shown = (files: Iterable<readonly [string, Uint8Array]>) =>
  Object.fromEntries(
    [...files]
      .map(([file, bytes]) => [file, Buffer.from(bytes).toString('latin1')] as const)
      .toSorted(([a], [b]) => (a < b ? -1 : 1)),
  );

/** The files of a committed fixture, by their paths inside it. */
function committed(name: string) {
  const { dir, held } = heldFixture(name);
  const files = [...held().all()].filter(([file]) => !file.endsWith('.md'));
  return shown(files.map(([file, bytes]) => [path.relative(dir, file), bytes]));
}

/** Makes a fixture, or a part of one, on another day, in another zone. */
async function elsewhere<T>(make: () => T): Promise<Awaited<T>> {
  vi.stubEnv('TZ', 'Asia/Kolkata');
  vi.useFakeTimers({ now: new Date('2031-05-06T07:08:09Z'), toFake: ['Date'] });
  try {
    return await make();
  } finally {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  }
}

/** Holds what a fixture is made of to its committed files. */
function holdsCommitted(name: string, madeFiles: () => Map<string, Uint8Array>) {
  const held = committed(name);
  let made: Record<string, string>;
  beforeAll(() => {
    made = shown(madeFiles());
  });

  it('has the files of the committed fixture, and no other', () => {
    expect(Object.keys(made)).toEqual(Object.keys(held));
  });

  it.each(Object.keys(held))('has %s as committed', (file) => {
    expect(made[file]).toBe(held[file]);
  });
}

/** The projects of the sitting that are built in stages, by their folders. */
const STAGED = new Map(
  SITTING_PROJECTS.flatMap((project) =>
    project.stages ? [[sittingFolder(project), { project, stages: project.stages }] as const] : [],
  ),
);

describe.each([...MADE_FIXTURES].filter(([name]) => !STAGED.has(name)))(
  '%s, made again',
  (name, make) => {
    let files: Awaited<ReturnType<MakeFixture>>;
    beforeAll(async () => {
      files = await elsewhere(make);
    });
    holdsCommitted(name, () => files);
  },
);

// Each stage has a hook of its own, since the whole build takes longer than one hook can.
describe.each([...STAGED])('%s, made again in stages', (name, { project, stages }) => {
  const steps = buildSteps(project);
  let building: Building;
  const step = async () => {
    building = (await elsewhere(() => steps.next())).value;
  };
  beforeAll(step);
  for (const _ of stages) {
    beforeAll(step);
  }
  holdsCommitted(name, () => committedPart(building));
});

/** The package's folder. */
const PACKAGE = path.join(import.meta.dirname, '..');
/** The docs project of the package, which makes its pages. */
const DOCS = 'ScrivTools.scriv';

/** What an install, a build or a test run puts in the package, which no copy publishes. */
const NOT_OURS = /^(?:\.git|\.scratch|\.vite|node_modules|dist|coverage)(?:\/|$)/;

/** Each file of the package, by its path there. */
function packageFiles(folder = ''): string[] {
  return fs
    .readdirSync(path.join(PACKAGE, folder), { withFileTypes: true })
    .map((entry) => ({ entry, file: path.posix.join(folder, entry.name) }))
    .filter(({ file }) => !NOT_OURS.test(file))
    .flatMap(({ entry, file }) => (entry.isDirectory() ? packageFiles(file) : [file]));
}

describe('the files of the package', () => {
  const files = packageFiles();
  // The descriptions, what `scripts/mac-dates.ts` asks macOS, a project that `project new` made, and
  // the forms of Scrivener's files, which hold no text of theirs.
  const made = [
    ...[...MADE_FIXTURES.keys()].map((name) => `${name}/`),
    ...DESCRIBED.map((name) => `described/${name}.json`),
    'mac-dates.json',
    'new-project.json',
    'scrivener-forms.json',
  ].map((place) => `test/fixtures/${place}`);
  const isMade = (file: string) => made.some((place) => file.startsWith(place));

  // The copy out keeps each Markdown file there in The Trunk, so every other file needs a maker.
  it('has no fixture that scriv-tools does not make, but Markdown', () => {
    const fixtures = files.filter((file) => file.startsWith('test/fixtures/'));
    expect(fixtures.filter((file) => !isMade(file) && !file.endsWith('.md'))).toEqual([]);
  });

  it('has no file of a kind that Scrivener writes outside the fixtures and the docs project', () => {
    const scrivener = /\.scriv\/|\.(?:scrivx|scrformat|rtfd?|scrivcmt|comments|styles|indexes)$/;
    const others = files.filter(
      (file) => !file.startsWith('test/fixtures/') && !file.startsWith(`${DOCS}/`),
    );
    expect(others.filter((file) => scrivener.test(file))).toEqual([]);
  });

  it('has no page outside the fixtures but those that its docs project and the copy out make', async () => {
    const { dir, held } = heldFolder(path.join(PACKAGE, DOCS));
    const { binder } = await openInMemory(dir, held());
    const pages = new Set(flatten(binder).map((item) => item.metadata?.custom[TARGET_FILE_FIELD]));
    // The Trunk's own docs project makes the skill. Publishing adds the others to each public
    // repository, and TypeDoc writes the reference.
    pages.add('skills-plugin/skills/work-in-a-scrivener-project/SKILL.md');
    const copied =
      /^(?:(?:CONTRIBUTING|SECURITY|DEVELOPING-IN-(?:PRIVATE|PUBLIC))\.md$|\.github\/|docs\/reference\/)/;
    const others = files.filter(
      (file) => file.endsWith('.md') && !file.startsWith('test/fixtures/') && !copied.test(file),
    );
    expect(others.filter((file) => !pages.has(file))).toEqual([]);
  });
});

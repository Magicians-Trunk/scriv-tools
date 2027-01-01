/** Projects on the disk whose compile format has the file types that a test needs. */
import * as path from 'node:path';
import type { CompileXml } from '../src/compile/compile-xml.ts';
import { openProject } from '../src/project/open-project.ts';
import { saveProject } from '../src/project/save.ts';
import { initRepo, outsideRepo, scratchFolder } from './disk-repos.ts';
import { fixtureFiles, separators } from './fixture.ts';
import type { FixtureOptions } from './fixture.ts';
import { onDisk } from './memory-node-fs.ts';

/** Two documents with a page break between them. */
export const TWO_ITEMS = [
  { id: 'A', title: 'Alpha', text: 'one' },
  { id: 'B', title: 'Beta', text: 'two' },
];

/** A project on the disk whose format has these file types, and a page break between documents. */
export async function made(
  types: string[],
  { repository = false, ...options }: { repository?: boolean } & Partial<FixtureOptions> = {},
) {
  const scratch = scratchFolder('scriv-file-type');
  const top = repository ? scratch : outsideRepo(scratch);
  if (repository) {
    await initRepo(top);
  }
  const dir = path.join(top, 'Notes.scriv');
  onDisk(
    fixtureFiles(
      {
        items: TWO_ITEMS,
        ...options,
        format: (format) => {
          format.supportedTypes = types;
          format.mmd!.latexDocumentClass = 'None';
          format.mmd!.usePandocSyntax = false;
          format.separatorSettings.textSeparators = separators('PageBreak');
        },
      },
      dir,
    ),
  );
  return { top, dir };
}

/** Changes the compile settings of a project on the disk. */
export async function settle(dir: string, change: (settings: CompileXml) => void): Promise<void> {
  const project = await openProject(dir);
  change(project.compileSettings!);
  await saveProject(project, {});
}

/** The current file type of a project, and the last format of each type. */
export async function kept(dir: string) {
  const { currentFileType, lastUsedFormats } = (await openProject(dir)).compileSettings!;
  return { currentFileType, lastUsedFormats };
}

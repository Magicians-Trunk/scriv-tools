/** The front and back matter folders that a compile takes, and what stops or warns of one. */
import type { BinderItem } from '../binder/binder-item.ts';
import type { CompileInput } from '../project/model.ts';
import { draftFolder } from '../project/project.ts';
import type { BinderIndex } from '../project/project.ts';
import { UnsupportedError } from '../project/unsupported.ts';
import type { CompileWarning } from './compile-contents.ts';

/** The front and back matter folders of a compile, and what the compile says of them. */
export interface MatterFolders {
  /** The front matter folder, if the compile has one. */
  front: BinderItem | undefined;
  /** The back matter folder, if the compile has one. */
  back: BinderItem | undefined;
  /** The matter folders inside the Draft, whose items compile only as matter. */
  moved: ReadonlySet<BinderItem>;
  /** What the compile says of the folders, in order. The first stop ends the compile. */
  findings: MatterFinding[];
}

/** What the compile says of a matter folder, from the folder's title. */
type MatterFinding = {
  /** The folder. */
  folder: BinderItem;
} & (
  | {
      /** The warning that the compile gives. */
      warning: (title: string) => CompileWarning;
    }
  | {
      /** Why the compile stops. */
      stop: (title: string) => UnsupportedError;
    }
);

/** The matter folders of a compile. A folder inside the Draft moves out of it, so it comes first. */
export function foundMatter(input: CompileInput): MatterFolders {
  const { project, assignment, index } = input;
  const draft = draftFolder(project);
  const moved = new Set<BinderItem>();
  const findings: MatterFinding[] = [];
  const matter = (kind: 'front' | 'back', id = '') => {
    const folder = index.byId.get(id);
    if (!folder) {
      return undefined;
    }
    if (folder === draft) {
      findings.push({ folder, stop: () => draftAsMatter(kind) });
    } else if (kind === 'back' && id === assignment.frontMatter) {
      findings.push({ folder, stop: bothMatters });
    } else if (isInside(index, folder, draft)) {
      findings.push({ folder, warning: (title) => insideDraft(kind, folder, title) });
      moved.add(folder);
    }
    return folder;
  };
  const front = matter('front', assignment.frontMatter);
  const back = matter('back', assignment.backMatter);
  return { front, back, moved, findings };
}

/** Whether an item is in a folder, at any depth. */
function isInside(index: BinderIndex, item: BinderItem, folder: BinderItem): boolean {
  for (let up = index.parents.get(item); up; up = index.parents.get(up)) {
    if (up === folder) {
      return true;
    }
  }
  return false;
}

/** The stop on the Draft folder itself as matter. */
const draftAsMatter = (kind: string) =>
  new UnsupportedError(
    `the Draft folder itself as ${kind} matter`,
    `Choose another folder as the ${kind} matter`,
  );

/** The stop on one folder as both matters. */
const bothMatters = (title: string) =>
  new UnsupportedError(
    `the folder “${title}” as both front and back matter`,
    'Choose another folder as the front matter or the back matter',
  );

/** The warning of a matter folder inside the Draft folder. */
const insideDraft = (kind: string, folder: BinderItem, title: string): CompileWarning => ({
  message: `The ${kind} matter folder "${title}" is inside the Draft folder. Its items move to the ${kind} matter, and do not compile in their place in the Draft.`,
  item: folder.id,
});

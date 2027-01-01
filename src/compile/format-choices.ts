/** The choices that the compile panel keeps for one format: its layouts, and its front and back matter. */
import type { CompileFormat } from './compile-format.ts';
import { backMatterOf, compileFile, frontMatterOf, readAssignment } from './compile-settings.ts';
import type { CompileXml, FormatChoices } from './compile-xml.ts';
import { MULTIMARKDOWN } from './file-type.ts';
import type { FileType } from './file-type.ts';
import type { Project } from '../project/project.ts';
import { keptOf } from '../xml/xml-kept.ts';

/** A format as these choices know it. */
export type NamedFormat = Pick<CompileFormat, 'id' | 'name'>;

/** What the compile panel chooses for one format. */
export interface FormatCompileChoices {
  /** The layout for each section type, both by ID. */
  layouts: Record<string, string>;
  /** The binder ID of the folder compiled before the Draft. */
  frontMatter?: string | undefined;
  /** The binder ID of the folder compiled after the Draft. */
  backMatter?: string | undefined;
  /**
   * Whether the front matter is locked to MultiMarkdown, and so its own, apart from that of the
   * file types without a lock.
   */
  lockFrontMatter?: boolean;
  /** Whether the back matter is locked to MultiMarkdown, in the same way. */
  lockBackMatter?: boolean;
}

/**
 * The choices the project made for a format: none, when it has none of its own.
 *
 * @param project - The project.
 * @param format - The format.
 * @param type - The file type that the format compiles to, which can have matter folders of its own.
 */
export function readFormatChoices(
  project: Project,
  format: NamedFormat,
  type: FileType = MULTIMARKDOWN,
): FormatCompileChoices {
  const { layouts, frontMatter, backMatter } = readAssignment(project, format, type);
  const own = compileFile(project).formats.find(({ id }) => id === format.id);
  const locks = own?.frontAndBackMatter?.perFileType?.[type];
  return {
    layouts: Object.fromEntries(layouts),
    ...(frontMatter === undefined ? {} : { frontMatter }),
    ...(backMatter === undefined ? {} : { backMatter }),
    ...(locks?.front?.lock ? { lockFrontMatter: true } : {}),
    ...(locks?.back?.lock ? { lockBackMatter: true } : {}),
  };
}

/**
 * A format's own choices, which start empty the first time it has any. What it does not set stays
 * unassigned.
 */
function ownChoices(file: CompileXml, format: NamedFormat): FormatChoices {
  const own = file.formats.find(({ id }) => id === format.id);
  if (own) {
    return own;
  }
  const made = { id: format.id, sectionLayouts: [] };
  file.formats.push(made);
  return made;
}

/** Where a format's choices keep the matter that the file types without a lock share. */
const SHARED = { front: 'defaultFront', back: 'defaultBack' } as const;

/** The front matter or the back matter. */
type MatterSide = keyof typeof SHARED;

/** The matter that a file type compiles with, by its side. */
const MATTER_OF = { front: frontMatterOf, back: backMatterOf } as const;

/** The folder of one side, where the format's choices keep that of the file type. */
function setMatter(
  choices: FormatChoices,
  side: MatterSide,
  folderId: string | undefined,
  type: FileType,
) {
  const held = MATTER_OF[side](choices, type);
  if (held) {
    held.add = folderId !== undefined;
    if (folderId !== undefined) {
      held.folderId = folderId;
    }
  } else if (folderId !== undefined) {
    choices.frontAndBackMatter = {
      ...choices.frontAndBackMatter,
      [SHARED[side]]: { add: true, folderId },
    };
  }
}

/**
 * Locks one side to a file type, which gives it a matter folder of its own, the same as the shared
 * one at first. Without the lock, it takes the shared one again.
 */
function setLock(choices: FormatChoices, side: MatterSide, lock: boolean, type: FileType) {
  const matter = choices.frontAndBackMatter;
  const { [type]: own, ...others } = matter?.perFileType ?? {};
  if (lock) {
    const { add = false, folderId } = matter?.[SHARED[side]] ?? { folderId: '' };
    // An unlocked folder of the file type is one that the compile does not take.
    const locked = own?.[side]?.lock ? own[side] : { add, folderId, lock };
    choices.frontAndBackMatter = {
      [SHARED[side]]: { folderId },
      ...matter,
      perFileType: { ...others, [type]: { ...own, [side]: locked } },
    };
  } else if (own !== undefined) {
    const left = { ...own };
    delete left[side];
    const { perFileType: _perFileType, ...rest } = matter!;
    const isEmpty = left.front === undefined && left.back === undefined;
    const types = { ...others, ...(isEmpty ? {} : { [type]: left }) };
    choices.frontAndBackMatter = {
      ...rest,
      ...(Object.keys(types).length === 0 ? {} : { perFileType: types }),
    };
  }
}

/** Changes a format's choices, and makes it the format last used for the file type. */
export function setFormatChoices(
  project: Project,
  format: NamedFormat,
  changed: Partial<FormatCompileChoices> = {},
  type: FileType = MULTIMARKDOWN,
): void {
  compileFile(project).lastUsedFormats[type] = format.id;
  changeFormatChoices(project, format, changed, type);
}

/**
 * Changes a format's choices, of which the matter folders can be the file type's own. The format last
 * used for the file type stays.
 *
 * @param project - The project, changed in place.
 * @param format - The format.
 * @param changed - What changed.
 * @param type - The file type.
 */
export function changeFormatChoices(
  project: Project,
  format: NamedFormat,
  changed: Partial<FormatCompileChoices>,
  type: FileType,
): void {
  const { layouts, lockFrontMatter: lockFront, lockBackMatter: lockBack } = changed;
  const setsMatter = 'frontMatter' in changed || 'backMatter' in changed;
  if (!layouts && !setsMatter && lockFront === undefined && lockBack === undefined) {
    return;
  }
  const choices = ownChoices(compileFile(project), format);
  if (layouts) {
    choices.sectionLayouts = Object.entries(layouts).map(([typeId, layoutId]) => ({
      typeId,
      layoutId,
      ...keptOf(choices.sectionLayouts.find((held) => held.typeId === typeId)),
    }));
  }
  if (lockFront !== undefined) {
    setLock(choices, 'front', lockFront, type);
  }
  if (lockBack !== undefined) {
    setLock(choices, 'back', lockBack, type);
  }
  if ('frontMatter' in changed) {
    setMatter(choices, 'front', changed.frontMatter, type);
  }
  if ('backMatter' in changed) {
    setMatter(choices, 'back', changed.backMatter, type);
  }
}

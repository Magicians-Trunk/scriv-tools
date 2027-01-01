/** The section type that the rules of an ingest give the item of each file. */
import { setItem } from '../binder/binder-edit.ts';
import type { BinderItem } from '../binder/binder-item.ts';
import { sectionTypeName } from '../project/project.ts';
import type { Project } from '../project/project.ts';
import type { ClassifiedFile } from './classify-folder.ts';
import { outsideTrash } from './items-by-path.ts';

/**
 * The section type that the rules give a file, if they give one. They give each section of it the
 * same.
 */
function typeByRules({ sections: [first] }: ClassifiedFile): string | undefined {
  return first?.sectionType.by === 'rules' ? first.sectionType.sectionType : undefined;
}

/**
 * Gives the item of a file the section type that the rules give the file. A layout that fits the
 * file changes nothing here, so a section type that a person gave the item stays. Where items share
 * a file's path, it is the one that the ingest took the file into: the first outside the Trash.
 */
export function typeItems(project: Project, files: readonly ClassifiedFile[], field: string): void {
  const byFile = new Map<string, BinderItem>();
  for (const item of outsideTrash(project)) {
    const value = item.metadata?.custom[field];
    if (value !== undefined && !byFile.has(value)) {
      byFile.set(value, item);
    }
  }
  for (const file of files) {
    const section = typeByRules(file);
    const item = byFile.get(file.file);
    if (section !== undefined && item !== undefined) {
      setItem(project, item, { section: sectionTypeName(project, section)! });
    }
  }
}

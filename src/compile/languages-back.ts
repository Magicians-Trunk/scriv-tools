/**
 * The styles of the code languages that the uncompile's change set brings into items and new
 * documents, for the project's compile formats, as an import gives them.
 */
import type { DocumentText } from '../document/document.ts';
import { readParagraphs } from '../edit/edit-pieces.ts';
import { compiledWith } from '../markdown/checking-model.ts';
import { newLanguageStyles } from '../markdown/code-languages.ts';
import { withLikes } from '../markdown/held-formats.ts';
import { heldStyle } from '../markdown/held-styles.ts';
import { isRawName } from '../markdown/raw-names.ts';
import { usedStyles } from '../markdown/code-styles.ts';
import { isFenceLine } from '../markdown/fence-words.ts';
import { languageFormats } from '../markdown/language-imports.ts';
import type { ScrivenerModel } from '../project/model.ts';
import type { Project } from '../project/project.ts';
import type { ProjectStyle } from '../project/project-styles.ts';
import type { TieFix } from './apply-change-set.ts';
import type { ChangeSet, ItemBack } from './change-set.ts';
import type { FoundFormat } from './compile-format.ts';
import { rolesOf } from './recompile.ts';

/** What the languages of a change set do to the project's compile formats. */
export interface LanguagesBack {
  /** The project's own compile formats that get a language's style, to save with the edit. */
  formats: FoundFormat[];
  /** What to know of each compile format that cannot take a new language's style, in words. */
  passedOver: string[];
  /** The styles of the languages that are new to the project, as the edit gives them to it. */
  styles: ProjectStyle[];
}

/** The names of the styles in a document. */
const stylesIn = (project: Parameters<typeof readParagraphs>[0], document: DocumentText) =>
  readParagraphs(project, document).flatMap(({ style, text }) =>
    [style, ...text.map((piece) => piece.style)].filter((name) => name !== undefined),
  );

/** The styles that a change to an item gives its text or its notes, and that it lacks. */
async function gained(
  { project, documents }: ScrivenerModel,
  committed: Pick<Project, 'styles' | 'files'>,
  { item, text, notes }: ItemBack,
): Promise<string[]> {
  const sides = [
    { change: text, now: () => documents.promises.text(item) },
    { change: notes, now: () => documents.promises.text(item, 'notes') },
  ];
  const names: string[] = [];
  for (const { change, now } of sides) {
    if (change !== undefined) {
      const held = new Set(stylesIn(project, await now()));
      names.push(...stylesIn(committed, change.document).filter((name) => !held.has(name)));
    }
  }
  return names;
}

/**
 * What the code languages of a change set do to the project's compile formats: each format that can
 * take the style of a language gets it, and each other one keeps what it has. It changes nothing. Call
 * it before `applyChangeSet`, which gives the project the styles.
 *
 * @param model - The project now, with its compile format, as the uncompile read it.
 * @param set - The change set.
 * @param committed - The project as committed, as the uncompile read it, whose stylesheet holds the
 *   styles that the import added.
 * @param fixes - The fix that the person picked for each tie, by the tie's place in `ties`.
 */
export async function languagesBack(
  model: ScrivenerModel,
  set: ChangeSet,
  committed: Pick<Project, 'styles' | 'files'>,
  fixes: ReadonlyMap<number, TieFix> = new Map(),
): Promise<LanguagesBack> {
  const picked = [...fixes].map(([tie, fix]) => ({ fix, ...set.ties[tie]! }));
  const items = picked.flatMap(({ fix, rename }) => (fix === 'rename' ? [rename] : []));
  const replaced = picked.flatMap(({ fix, replace }) =>
    fix === 'replace' ? [replace.document] : [],
  );
  const gaining = [...set.documents, ...replaced].flatMap(({ text }) => stylesIn(committed, text));
  for (const back of [...set.items, ...items]) {
    gaining.push(...(await gained(model, committed, back)));
  }
  const names = withLikes(gaining);
  const { project } = model;
  const isNew = ({ name }: ProjectStyle) => !project.styles.some((style) => style.name === name);
  const styles = committed.styles.filter((style) => names.includes(style.name) && isNew(style));
  const styled = { ...project, styles: [...project.styles, ...styles] };
  const roles = rolesOf({ ...model, project: styled });
  const used = usedStyles(names, roles, project.styles);
  const made = newLanguageStyles(project, used, roles);
  const { formats = [], passedOver = [] } = await languageFormats(
    styled,
    used,
    made,
    roles,
    compiledWith(model),
  );
  return {
    formats,
    passedOver,
    styles: styles.filter(
      ({ name }) =>
        isFenceLine(name) ||
        (used.includes(name) &&
          (made.includes(name) || heldStyle(name) !== undefined || isRawName(name))),
    ),
  };
}

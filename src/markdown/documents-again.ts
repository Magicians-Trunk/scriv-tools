/** The documents of a second ingest: the changes of the files, and raw markup that has a form now. */
import { applyChangeSet } from '../compile/apply-change-set.ts';
import type { ChangeSet } from '../compile/change-set.ts';
import { joinedFormats } from '../compile/joined-formats.ts';
import { languagesBack } from '../compile/languages-back.ts';
import type { LanguagesBack } from '../compile/languages-back.ts';
import type { EditingModel } from '../edit/editable.ts';
import type { ItemDocumentsChange } from '../project/save-types.ts';
import type { ClassifiedSource } from './classified-source.ts';
import type { Intake } from './intake-files.ts';
import type { AlertReader } from './file-alerts.ts';
import type { Ingested } from './ingested.ts';
import { formatsWith } from './raw-style.ts';
import type { FormEdits } from './item-forms.ts';
import { rawAgain } from './raw-again.ts';
import type { RawAgain, RawAgainSource } from './raw-again.ts';
import type { StyleRoles } from './style-mapping.ts';

/** The documents of the files' changes with those of the raw markup that has a form now, and its styles. */
function withFormed(
  { project }: EditingModel,
  documents: ReadonlyMap<string, ItemDocumentsChange> = new Map(),
  formed: RawAgain,
): Map<string, ItemDocumentsChange> {
  const missing = formed.styles.filter(
    ({ name }) => !project.styles.some((style) => style.name === name),
  );
  project.styles.push(...missing);
  const all = new Map(documents);
  for (const [item, change] of formed.documents) {
    all.set(item, { ...all.get(item), ...change });
  }
  return all;
}

/** What the files that items already hold come to. */
interface DocumentsAgain {
  documents?: Map<string, ItemDocumentsChange>;
  /** The raw markup that has a form now. */
  formed?: RawAgain;
  /** The compile formats that get the style of a code language that the changes bring. */
  languages?: Omit<LanguagesBack, 'styles'>;
}

/** The documents of the files that items already hold: their changes, and raw markup with a form now. */
export async function documentsAgain(
  { model, root, field }: Pick<Intake, 'model' | 'root' | 'field'>,
  classified: ClassifiedSource | undefined,
  taken: { again: RawAgainSource['again']; set?: ChangeSet | undefined } | undefined,
  roles: StyleRoles,
): Promise<DocumentsAgain> {
  if (classified === undefined || taken === undefined) {
    return {};
  }
  const { again, set } = taken;
  const { classification, model: compiling } = classified;
  // The formats go by the styles that the project lacks, so this comes before the change gives it them.
  const languages =
    set && (await languagesBack({ ...compiling, project: model.project }, set, compiling.project));
  const documents = set && applyChangeSet(model, set, compiling.project);
  const { files } = classification;
  const formed = await rawAgain({
    model: compiling,
    set,
    again,
    files,
    root,
    field: field!,
    roles,
    made: classified.made,
  });
  return {
    ...(languages ? { languages } : {}),
    ...(formed
      ? { documents: withFormed(model, documents, formed), formed }
      : documents
        ? { documents }
        : {}),
  };
}

/** The formats of an intake's edits, with those that the files that items already hold change. */
export function withFormats(
  { formats = [] }: Pick<FormEdits, 'formats'>,
  { formed, languages }: Pick<DocumentsAgain, 'formed' | 'languages'>,
): Pick<FormEdits, 'formats'> {
  const all = joinedFormats([
    ...formats,
    ...(languages?.formats ?? []),
    ...(formed?.formats ?? []),
  ]);
  return all.length === 0 ? {} : { formats: all };
}

/** What to know of each format that takes no style of a new code language, from the edits and the changes. */
export function passedOverOf(
  { passedOver = [] }: Pick<FormEdits, 'passedOver'>,
  { languages }: Pick<DocumentsAgain, 'languages'>,
): Pick<FormEdits, 'passedOver'> {
  const all = new Set([...passedOver, ...(languages?.passedOver ?? [])]);
  return all.size === 0 ? {} : { passedOver: [...all] };
}

/** The formats that an intake changes, with the raw markup style that an alert needs, if any. */
export function changedFormats(
  { formats }: Pick<FormEdits, 'formats'>,
  { needed }: AlertReader,
): Pick<Ingested, 'formats' | 'rawStyle'> {
  if (needed === undefined) {
    return formats ? { formats } : {};
  }
  const { added, format } = needed;
  return { formats: formatsWith(formats ?? [], format, added.style), rawStyle: added };
}

/**
 * The placeholders a project made from a template fills: the author's details, the project's name
 * and the default phrase of a detail left out.
 */
import { z } from 'zod';
import { projectDocuments } from '../document/document.ts';
import type { MarkupNode } from '../rtf/markup.ts';
import { flatten, projectName } from './project.ts';
import type { Project } from './project.ts';
import type { ItemDocumentsChange } from './save-types.ts';
import { mappedDocument } from './relink.ts';
import { noKey } from '../compile/schema-refusals.ts';

/**
 * The schema of whose details fill a template's placeholders, to match L&L manual 5.4.3, Template
 * Placeholders. `projectName` is the new project's name. One left out, or empty, takes its default
 * phrase where it has one, and leaves its placeholder as written where it has none. A detail with
 * any other name stops the schema.
 */
export const templateAuthorSchema = z.strictObject(
  {
    /** Fills `<$template_firstName>`. */
    firstName: z.string().optional(),
    /** Fills `<$template_lastName>`. */
    lastName: z.string().optional(),
    /** Fills `<$template_fullName>`. */
    fullName: z.string().optional(),
    /** Fills `<$template_initial>`. */
    initial: z.string().optional(),
    /** Fills `<$template_street>`. */
    street: z.string().optional(),
    /** Fills `<$template_city>`. */
    city: z.string().optional(),
    /** Fills `<$template_ZIP>`. */
    ZIP: z.string().optional(),
    /** Fills `<$template_state>`. */
    state: z.string().optional(),
    /** Fills `<$template_country>`. */
    country: z.string().optional(),
    /** Fills `<$template_phoneNumber>`. */
    phoneNumber: z.string().optional(),
    /** Fills `<$template_email>`. */
    email: z.string().optional(),
  },
  { error: noKey('an author') },
);

/** The details a template's placeholders take, in the order of {@link templateAuthorSchema}. */
export const TEMPLATE_AUTHOR_FIELDS = templateAuthorSchema.keyof().options;

/** Whose details fill a template's placeholders. See `templateAuthorSchema`. */
export type TemplateAuthor = z.infer<typeof templateAuthorSchema>;

/**
 * The schema of which name comes first in a full name: the given name, as in English, or the family
 * name, as in Japanese. Scrivener takes it from the system's language.
 */
export const nameOrderSchema = z.literal(['given-first', 'family-first']);

/** Which name comes first in a full name. See `nameOrderSchema`. */
export type NameOrder = z.infer<typeof nameOrderSchema>;

/** The first character of a name as a person reads it: perhaps more than one code unit or point. */
const firstLetter = (name: string) => [...new Intl.Segmenter().segment(name)][0]!.segment;

/**
 * A full name made from the first and last names, as Scrivener fills `<$template_fullName>`: in
 * the order given, the given name first by default. It leaves out a name that is not given or is
 * empty, and is empty with neither.
 */
export function fullNameOf(
  { firstName, lastName }: Pick<TemplateAuthor, 'firstName' | 'lastName'>,
  order: NameOrder = 'given-first',
): string {
  const given = [firstName, lastName];
  const parts = order === 'family-first' ? given.toReversed() : given;
  return parts.filter((part) => part !== undefined && part !== '').join(' ');
}

/**
 * What fills an author placeholder whose detail is left out or empty, by the detail's name: the
 * phrase Scrivener writes there.
 */
const DEFAULT_AUTHOR_PHRASES: TemplateAuthor = { email: 'Your e-mail address' };

/** What fills each placeholder, by its name. */
function placeholderValues(
  name: string,
  author: TemplateAuthor,
  order: NameOrder,
): Map<string, string> {
  const { firstName } = author;
  const fullName = fullNameOf(author, order);
  const values = {
    ...DEFAULT_AUTHOR_PHRASES,
    ...(fullName === '' ? {} : { fullName }),
    ...(firstName ? { initial: firstLetter(firstName) } : {}),
    ...Object.fromEntries(Object.entries(author).filter(([, detail]) => detail !== '')),
    projectName: name,
  };
  return new Map(Object.entries(values).map(([field, value]) => [`template_${field}`, value]));
}

/**
 * Each item's text with its placeholders filled from `author` and the project's name, in the
 * formatting they have: the documents that changed. A placeholder with no value stays as written.
 */
export async function filledDocuments(
  project: Project,
  author: TemplateAuthor,
  order: NameOrder,
): Promise<Map<string, ItemDocumentsChange>> {
  const values = placeholderValues(projectName(project), author, order);
  const documents = projectDocuments(project.dir, project.files).promises;
  const changes = new Map<string, ItemDocumentsChange>();
  const fill = (node: MarkupNode): MarkupNode | undefined => {
    if (node.kind !== 'placeholder') {
      return undefined;
    }
    const value = values.get(node.name);
    return value === undefined ? undefined : { kind: 'text', text: value, format: node.format };
  };
  for (const { id } of flatten(project.binder)) {
    const content = mappedDocument(await documents.text(id), fill, () => undefined);
    if (content) {
      changes.set(id, { content });
    }
  }
  return changes;
}

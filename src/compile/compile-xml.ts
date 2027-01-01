/**
 * The project's compile settings file, `Settings/compile.xml`: what to compile, the options, the
 * project's metadata, each format's section layout assignments, and the formats last used.
 */
import type { ProjectUnsupported } from '../project/project.ts';
import { replacements } from './replacements.ts';
import type { HeldReplacement } from './replacements.ts';
import { refuseUnknown } from '../project/unsupported.ts';
import { noKey } from './schema-refusals.ts';
import { z } from 'zod';
import { projectOptions } from './project-options.ts';
import type { ProjectOptions } from './project-options.ts';
import {
  attribute,
  child,
  element,
  closedWhenEmpty,
  list,
  optionalAttribute,
  optionalChild,
  optionalList,
  optionalTextChild,
  string,
  text,
  textChild,
  textElement,
  yesNo,
} from '../xml/xml-codec.ts';
import { namedChildren } from '../xml/named-children.ts';
import { refuseUnwritable } from '../xml/xml-characters.ts';
import { writeXml } from '../xml/xml-write.ts';
import type { Codec } from '../xml/xml-codec.ts';
import { keptField } from '../xml/xml-kept.ts';
import type { Keeps } from '../xml/xml-kept.ts';

/** The contents filter: items it keeps or leaves out, by label, status, collection or value. */
export interface ContentFilter extends Keeps {
  /** `On` while the filter is in use. */
  state: string;
  /** Whether the filter leaves out the items that match, rather than keeps them. */
  exclude: boolean;
  /** What it matches on: `Label`, `Status`, `Collection` or `Custom`. */
  type: string;
  /** The custom field a filter on a value reads. */
  metadataFilterId?: string;
  /** The collection a filter on a collection keeps or leaves out the items of. */
  collectionId?: string;
  /** The label's ID a filter on a label matches. */
  label?: string;
  /** The status's ID a filter on a status matches. */
  status?: string;
  /** The value a filter on a custom field matches: for a list field, the option's ID. */
  metadataId?: string;
}

/** What to compile. */
export interface Content extends Keeps {
  /** `Included`, `Excluded` or `All`. When it is missing, the items included in the compile. */
  scope?: string;
  /** Whether a compiled part of the Draft counts as the whole manuscript, its counters from 1. */
  treatAsComplete?: boolean;
  /** Whether the compiled folder's own text comes first. */
  includeGroupText?: boolean;
  /** Whether a compile of a selection takes everything beneath the selected items. */
  includeSelectionDescendants?: boolean;
  /** The compile group that the window showed last. The Draft folder has none. */
  group?: KeptGroup;
  /** The contents filter. */
  filter: ContentFilter;
}

/** The compile group that a project keeps. */
export interface KeptGroup extends Keeps {
  /** `BinderItem` for a container, `Collection`, or `Selection` for the current selection. */
  type: string;
  /** The ID of the container or of the collection. Empty for the selection. */
  id: string;
}

/** An author named in the project's metadata. */
export interface Author extends Keeps {
  /** The author's role, as an ebook writes it (`aut`). */
  role?: string;
  /** The author's name. */
  name: string;
}

/**
 * The schema of a metadata key and its value, as the Metadata tab of the compile panel lists them.
 * A format's own metadata keys hold them so too. It is strict, since `project choices --set` and
 * `format set --design` read it from a file.
 */
export const metadataValueSchema = z.strictObject(
  {
    /** The key, such as `Title`. */
    key: z.string(),
    /** Its value, such as `<$projecttitle>`, which may hold placeholders. */
    value: z.string(),
  },
  { error: noKey('a metadata value') },
);

/** A metadata key and its value. See `metadataValueSchema`. */
export type MetadataValue = z.infer<typeof metadataValueSchema> & Keeps;

/** The project's metadata, from the compile panel's metadata tab. */
export interface ProjectMetadata extends Keeps {
  /** The project's title, for `<$projecttitle>`. */
  projectTitle: string;
  /** The project's short title, for `<$abbr_projecttitle>`. */
  abbreviatedTitle: string;
  /** The project's authors. */
  authors?: Author[];
  /** The author's surname, for `<$surname>`. */
  surname?: string;
  /** The author's forename, for `<$forename>`. */
  forename?: string;
  /** The language an ebook declares. */
  ebookLanguage: string;
  /** The entries of a Fountain script's title page. */
  fountainTitlePage: MetadataValue[];
  /** The MultiMarkdown metadata block. */
  mmd: MetadataValue[];
}

/** A folder a format adds as front or back matter, by binder ID. */
export interface FrontMatter extends Keeps {
  /** Whether the format adds the folder. */
  add?: boolean;
  /** Whether the choice is locked for the format, as Scrivener writes it. */
  lock?: boolean;
  /** The folder's binder ID. */
  folderId: string;
}

/** The front and back matter of a file type. Each counts only where it is locked to the type. */
export interface TypeMatter extends Keeps {
  /** The file type's front matter. */
  front?: FrontMatter;
  /** The file type's back matter. */
  back?: FrontMatter;
}

/** The project's choices for one compile format. */
export interface FormatChoices extends Keeps {
  /** The format's ID, or `DEFAULT` for the choices of a format with none of its own. */
  id: string;
  /** The layout for each section type, by section type ID. */
  sectionLayouts: (Keeps & {
    /** The section type's ID. */
    typeId: string;
    /** The ID of the layout it takes. */
    layoutId: string;
  })[];
  /** The folders the format adds before and after the Draft. */
  frontAndBackMatter?: Keeps & {
    /** The front matter for any file type without its own. */
    defaultFront?: FrontMatter;
    /** The back matter, the folder added after the Draft, when the format has one. */
    defaultBack?: FrontMatter;
    /** Front and back matter for a file type, in place of the default, by file type. */
    perFileType?: Record<string, TypeMatter>;
  };
}

/** The project's own compile settings: what to compile, replacements, options and metadata. */
export interface ProjectCompileSettings extends Keeps {
  /**
   * What to compile, and its contents filter. It is missing where a template leaves it out, and
   * the compile then reads Scrivener's defaults.
   */
  content?: Content;
  /** The project's own replacements. */
  replacements: HeldReplacement[];
  /** The compile panel's options. */
  options: ProjectOptions;
  /**
   * The project's title, authors and metadata block. It is missing where a template leaves it
   * out.
   */
  metadata?: ProjectMetadata;
}

/** Everything in `Settings/compile.xml`. */
export interface CompileXml extends Keeps {
  /**
   * Scrivener's mark on the settings of a project made from a template, such as `Yes`. It changes
   * nothing a compile writes, and a save keeps it as written.
   */
  template?: string;
  /** The settings the project keeps whichever format runs. */
  projectSettings: ProjectCompileSettings;
  /** The file type last compiled to, such as `mmd`. */
  currentFileType: string;
  /** The project's choices for each format it has set up. */
  formats: FormatChoices[];
  /** The format last used for each file type, by file type. */
  lastUsedFormats: Record<string, string>;
}

const filter = element<ContentFilter>('Filter', {
  state: attribute('State', string),
  exclude: attribute('Exclude', yesNo),
  type: attribute('Type', string),
  metadataFilterId: optionalAttribute('MetaDataFilterID', string),
  collectionId: optionalTextChild('CollectionID', string),
  label: optionalTextChild('Label', string),
  status: optionalTextChild('Status', string),
  metadataId: optionalTextChild('MetaDataID', string),
  kept: keptField(),
});

const content = element<Content>('Content', {
  scope: optionalAttribute('Scope', string),
  treatAsComplete: optionalAttribute('TreatAsComplete', yesNo),
  includeGroupText: optionalAttribute('IncludeGroupText', yesNo),
  includeSelectionDescendants: optionalAttribute('IncludeSelectionDescendants', yesNo),
  group: optionalChild(
    element<KeptGroup>('CompileGroup', {
      type: attribute('Type', string),
      id: closedWhenEmpty(string),
      kept: keptField({ text: true }),
    }),
  ),
  filter: child(filter),
  kept: keptField(),
});

/** A metadata value, which the file holds as CDATA, to keep placeholders as typed. */
const metadataValue = element<MetadataValue>('Value', {
  key: attribute('Key', string),
  value: text(string, true),
  kept: keptField({ text: true }),
});

const metadata = element<ProjectMetadata>('MetaData', {
  projectTitle: textChild('ProjectTitle', string),
  abbreviatedTitle: textChild('ProjectAbbreviatedTitle', string),
  authors: optionalList(
    'Authors',
    element<Author>('Author', {
      role: optionalAttribute('Role', string),
      name: text(string),
      kept: keptField({ text: true }),
    }),
  ),
  surname: optionalTextChild('Surname', string),
  forename: optionalTextChild('Forename', string),
  ebookLanguage: textChild('EbookLanguage', string),
  fountainTitlePage: list('FountainTitlePageMetaData', metadataValue),
  mmd: list('MMDMetaData', metadataValue),
  kept: keptField(),
});

const projectSettings = element<ProjectCompileSettings>('ProjectSettings', {
  content: optionalChild(content),
  replacements,
  options: child(projectOptions),
  metadata: optionalChild(metadata),
  kept: keptField(),
});

/** A matter folder, as `DefaultFrontMatter`, `DefaultBackMatter` or a file type's `Front`. */
const frontMatter = (name: string) =>
  element<FrontMatter>(name, {
    add: optionalAttribute('Add', yesNo),
    lock: optionalAttribute('Lock', yesNo),
    folderId: closedWhenEmpty(string),
    kept: keptField({ text: true }),
  });

const formatChoices = element<FormatChoices>('Format', {
  id: attribute('ID', string),
  sectionLayouts: list(
    'SectionLayouts',
    element<FormatChoices['sectionLayouts'][number]>('Type', {
      typeId: attribute('ID', string),
      layoutId: text(string),
      kept: keptField({ text: true }),
    }),
  ),
  frontAndBackMatter: optionalChild(
    element<NonNullable<FormatChoices['frontAndBackMatter']>>('FrontAndBackMatter', {
      defaultFront: optionalChild(frontMatter('DefaultFrontMatter')),
      defaultBack: optionalChild(frontMatter('DefaultBackMatter')),
      perFileType: optionalChild(
        namedChildren('PerFileTypeSettings', (type) =>
          element<TypeMatter>(type, {
            front: optionalChild(frontMatter('Front')),
            back: optionalChild(frontMatter('Back')),
            kept: keptField(),
          }),
        ),
      ),
      kept: keptField(),
    }),
  ),
  kept: keptField(),
});

export const compileXml: Codec<CompileXml> = element<CompileXml>('CompileSettings', {
  template: optionalAttribute('Template', string),
  projectSettings: child(projectSettings),
  currentFileType: textChild('CurrentFileType', string),
  formats: list('FormatSettings', formatChoices),
  lastUsedFormats: child(namedChildren('LastUsedFormats', (type) => textElement(type, string))),
  kept: keptField(),
});

/**
 * The project's compile settings as their file, as Scrivener writes it, whatever its read found that
 * the library does not know. A save compares it with the file first.
 *
 * @throws {@link EditError} On a character that XML forbids.
 */
export function compileSettingsXml(settings: CompileXml): string {
  const node = compileXml.write(settings);
  refuseUnwritable(node);
  return writeXml(node);
}

/**
 * The project's compile settings as their file, as Scrivener writes it. It refuses settings whose
 * file held anything the library does not know.
 */
export function writeCompileXml(
  settings: CompileXml,
  unsupported: Pick<ProjectUnsupported, 'compileSettings'>,
): string {
  refuseUnknown('the compile settings', unsupported.compileSettings);
  return compileSettingsXml(settings);
}

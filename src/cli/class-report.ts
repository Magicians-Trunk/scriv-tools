/**
 * What `item ingest --dry-run` says of a folder that it classifies by the Source step's rules: each
 * file with its section type and what gave it, the text that no rule matches, and the files that
 * more than one section type fits. The lines and the JSON say the same.
 */
import type { FolderClassification } from '../markdown/classify-folder.ts';
import type { SectionTypeChoice } from '../markdown/rule-matches.ts';
import type { ClassifyRules, FileRule } from '../markdown/classify-rules.ts';
import type { IngestedByRules } from '../markdown/ingest-by-rules.ts';
import type { ChangedKind } from '../markdown/changed-kinds.ts';
import type { UnmatchedConstruct } from '../markdown/unmatched-constructs.ts';
import type { AddedRawStyle } from '../markdown/raw-style.ts';
import type { MarkdownStyle } from '../document/markdown-style.ts';
import { styleOptions } from './markdown-style-args.ts';
import { indexBinder, sectionTypeName } from '../project/project.ts';
import type { Project } from '../project/project.ts';

/** A section type of the project, by its ID and name. */
interface TypeName {
  id: string;
  /** Its name, or its ID where the project has no such section type. */
  name: string;
}

/** A rule that gives a file its section type, with its ID. */
type NamedRule = { id: string } & FileRule;

/** The section type of one section, and what gave it. */
interface SectionClass {
  /** What gave the section type, or why there is none, as `classifyFolder` says it. */
  by: SectionTypeChoice['by'];
  /** The section type, where one won. */
  sectionType?: TypeName;
  /**
   * Whether the project has the section's item already, which keeps its own section type, since only
   * a layout gives this one.
   */
  keepsItsOwn?: true;
  /** The rules that gave it, or that give different ones, each by its ID. */
  rules?: NamedRule[];
  /** The section types that fit alike. */
  fits?: TypeName[];
}

/** How a folder classifies, for a person or a program to read. */
export interface ClassReport {
  files: {
    file: string;
    sections: SectionClass[];
    problems: string[];
    /** What the compile writes otherwise than the file. */
    otherwise?: readonly string[];
  }[];
  /** Each piece of text that no rule matches and the project has no place for, with the reason. */
  unmatched: UnmatchedConstruct[];
  /** Each file that more than one section type fits, with the types. */
  severalFit: { file: string; fits: TypeName[] }[];
  /** The files that the Source step's `ignore` setting leaves out. */
  ignored: readonly string[];
  /** The raw markup style that the ingest adds to the compile format, where it adds one. */
  rawStyle?: AddedRawStyle;
  /** The style for the HTML tags in a sentence that the ingest adds to the compile format, if any. */
  tagStyle?: AddedRawStyle;
  /** Each kind of change that the compile makes to files that nobody edits. */
  changedKinds: readonly ChangedKind[];
  /** How lists and tables are written: as the most files have them, and as the compile writes them. */
  markdownStyle?: Record<'files' | 'compile', Required<MarkdownStyle>>;
}

/** The section type of a section, with the names and the rules in place of their IDs. */
function sectionClass(
  choice: SectionTypeChoice,
  nameOf: (id: string) => TypeName,
  rules: ReadonlyMap<string, NamedRule>,
  isHeld: boolean,
): SectionClass {
  return {
    by: choice.by,
    ...('sectionType' in choice ? { sectionType: nameOf(choice.sectionType) } : {}),
    ...(isHeld && choice.by === 'format' ? { keepsItsOwn: true } : {}),
    ...('rules' in choice ? { rules: choice.rules.map((id) => rules.get(id)!) } : {}),
    ...('sectionTypes' in choice ? { fits: choice.sectionTypes.map(nameOf) } : {}),
  };
}

/** A file with the section types that fit a section of it alike, each once. None where no two do. */
function fitsOf({ file, sections }: ClassReport['files'][number]): ClassReport['severalFit'] {
  const fits = new Map(
    sections.flatMap((each) => (each.fits ?? []).map((type) => [type.id, type])),
  );
  return fits.size === 0 ? [] : [{ file, fits: [...fits.values()] }];
}

/** The report of a classification, with the rules that it ran by. */
export function classReport(
  project: Project,
  rules: ClassifyRules,
  { files, ignored = [] }: FolderClassification,
  unmatched: UnmatchedConstruct[],
  {
    heldSections,
    rawStyle,
    tagStyle,
  }: Pick<IngestedByRules, 'heldSections' | 'rawStyle' | 'tagStyle'>,
  kinds: readonly ChangedKind[] = [],
  markdownStyle?: ClassReport['markdownStyle'],
): ClassReport {
  const nameOf = (id: string): TypeName => ({ id, name: sectionTypeName(project, id) ?? id });
  const named = new Map(
    Object.entries(rules).flatMap(([id, rule]) =>
      rule.match === 'prefix' ? [] : [[id, { id, ...rule }] as const],
    ),
  );
  const classes = files.map(({ file, sections, problems, otherwise }) => ({
    file,
    sections: sections.map(({ sectionType }, at) =>
      sectionClass(sectionType, nameOf, named, at < (heldSections[file] ?? 0)),
    ),
    problems,
    ...(otherwise ? { otherwise } : {}),
  }));
  const severalFit = classes.flatMap(fitsOf);
  return {
    files: classes,
    unmatched,
    severalFit,
    ignored,
    changedKinds: kinds,
    ...(markdownStyle ? { markdownStyle } : {}),
    ...(rawStyle ? { rawStyle } : {}),
    ...(tagStyle ? { tagStyle } : {}),
  };
}

/** A rule in a few words: its ID, and what it matches. */
function ruleWords({ id, ...rule }: NamedRule): string {
  switch (rule.match) {
    case 'shape': {
      return `${id} (shape ${rule.shape.join(', ')})`;
    }
    case 'path': {
      return `${id} (path ${rule.pattern})`;
    }
  }
  const value = rule.value === undefined ? '' : `: ${rule.value}`;
  return `${id} (front matter ${rule.field}${value})`;
}

/** Names in a line, with commas. */
const listed = (types: readonly TypeName[]) => types.map(({ name }) => name).join(', ');

/** What gave a section its section type, or why it has none, in a line of words. */
function sectionWords({
  by,
  sectionType,
  keepsItsOwn,
  rules = [],
  fits = [],
}: SectionClass): string {
  const given = rules.map(ruleWords).join(', ');
  switch (by) {
    case 'rules': {
      return `${sectionType!.name}, by ${rules.length === 1 ? 'the rule' : 'the rules'} ${given}`;
    }
    case 'format': {
      return keepsItsOwn
        ? `its item keeps its section type, since only the layout of ${sectionType!.name} gives one`
        : `${sectionType!.name}, by its layout`;
    }
    case 'rules-disagree': {
      return `no section type, because its rules give different ones: ${given}`;
    }
    case 'layouts-alike': {
      return `${sectionType!.name}, the first of the section types that fit alike: ${listed(fits)}`;
    }
  }
  return 'no section type, because no rule matches and no layout fits';
}

/** The line above what the compile writes otherwise than the files. */
const OTHERWISE = 'What the compile writes otherwise:';

/** A list under its heading, or nothing for an empty one. */
const under = (heading: string, lines: readonly string[]) =>
  lines.length === 0 ? [] : [heading, ...lines.map((line) => `  ${line}`)];

/** A file's lines: one for each section, or one where they all came to the same, and its problems. */
function fileLines({ file, sections, problems }: ClassReport['files'][number]): string[] {
  const words = sections.map(sectionWords);
  const lines =
    new Set(words).size === 1
      ? [`${file}: ${words[0]!}`]
      : words.map((each, at) => `${file}, section ${at + 1}: ${each}`);
  return [...lines, ...problems.map((problem) => `${file}: ${problem}`)];
}

/** What an ingest says of the raw markup style that it adds. */
export const rawStyleLine = ({ style, format }: AddedRawStyle) =>
  `The ingest adds the style "${style}" to the compile format "${format}", which writes its text as it stands.`;

/** What an ingest says of each style that it adds to the compile format. */
export const addedStyleLines = ({
  rawStyle,
  tagStyle,
}: Pick<IngestedByRules, 'rawStyle' | 'tagStyle'>): string[] =>
  [rawStyle, tagStyle].flatMap((added) => (added ? [rawStyleLine(added)] : []));

/** What an ingest says of the items that it makes and changes. */
export const changeLines = ({
  newItems,
  changedItems,
}: Pick<IngestedByRules, 'newItems' | 'changedItems'>): string[] => [
  `The ingest makes ${newItems} new ${newItems === 1 ? 'item' : 'items'}, and changes ${changedItems}.`,
];

/**
 * What an ingest says of each item that it changes, where nothing keeps what the files held before, so
 * that the change can take the place of an edit in the project.
 */
export function untoldLines(
  { binder }: Pick<Project, 'binder'>,
  { updated }: Pick<IngestedByRules, 'updated'>,
): string[] {
  const { byId } = indexBinder(binder);
  return under(
    'No record says whether the project changed these items too. A snapshot keeps each text from before:',
    updated.flatMap(({ file, items }) =>
      items.map((id) => `${file}: "${byId.get(id)?.title ?? ''}" [${id}]`),
    ),
  );
}

/** What an ingest says of each title that it changes, which no snapshot keeps. */
export const titleLines = ({ titles }: Pick<IngestedByRules, 'titles'>): string[] =>
  titles.map(({ item, was, now }) => `The title of [${item}] changes from "${was}" to "${now}".`);

/** What an ingest says of what stands between the folder and the project, under a line of its own. */
export const standingLines = ({ standing }: Pick<IngestedByRules, 'standing'>): string[] =>
  under('These are no failure:', standing);

/** What an ingest says of each link and comment that went out, under a line of its own. */
export const linksOutLines = ({ linksOut }: Pick<IngestedByRules, 'linksOut'>): string[] =>
  under('These links and comments go out of the project, and are no failure:', linksOut);

/** What an ingest says of each link that stays an address, under a line of its own. */
export const linksPlainLines = ({ linksPlain }: Pick<IngestedByRules, 'linksPlain'>): string[] =>
  under('These links to files are not links to items, and are no failure:', linksPlain);

/** What an ingest says of each comment that went to another item, under a line of its own. */
export const commentsMovedLines = ({
  commentsMoved,
}: Pick<IngestedByRules, 'commentsMoved'>): string[] =>
  under('These comments go with their words, and are no failure:', commentsMoved);

/** What an ingest says of the files with headings that the compile writes at another level, or wrapped lines. */
export const otherwiseLines = ({
  writtenOtherwise,
}: Pick<IngestedByRules, 'writtenOtherwise'>): string[] => under(OTHERWISE, writtenOtherwise);

/** The lines of a text, each after a mark. */
const marked = (text: string, mark: string) => text.split('\n').map((line) => `${mark} ${line}`);

/** A kind of change in lines: how many files have it, what it does, and a place of it before and after. */
function kindLines({ says, keepsMeaning, files, example }: ChangedKind): string[] {
  const meaning = keepsMeaning ? ' The meaning stays the same.' : '';
  return [
    `${files.length} ${files.length === 1 ? 'file' : 'files'}: ${says}${meaning}`,
    ...(example
      ? [`  In ${example.file}:`, ...marked(example.was, '  -'), ...marked(example.now, '  +')]
      : []),
  ];
}

/** What the report says of the marks of lists and tables in the files, and in the compile. */
function styleLines({ files, compile }: NonNullable<ClassReport['markdownStyle']>): string[] {
  const own = styleOptions(files);
  const given = styleOptions(compile);
  if (own === given) {
    return own === '' ? [] : [`The compile writes lists and tables as the files have them: ${own}`];
  }
  return [
    `The compile writes lists and tables otherwise than most files. To write them as the files have them, give the compile these options: ${own === '' ? 'none' : own}`,
  ];
}

/** What an ingest says that the compile writes otherwise, and that the classification does not say. */
export function otherwiseMore(
  { files }: FolderClassification,
  { writtenOtherwise }: Pick<IngestedByRules, 'writtenOtherwise'>,
): string[] {
  const said = new Set(
    files.flatMap(({ file, otherwise = [], writtenOtherwise: whole }) =>
      [...otherwise, whole].map((each) => `${file}: ${each}`),
    ),
  );
  return writtenOtherwise.filter((line) => !said.has(line));
}

/**
 * The report in lines.
 *
 * @param more - What the ingest says that the compile writes otherwise, beside what the report has.
 */
export function classLines(report: ClassReport, more: readonly string[] = []): string[] {
  const { files, unmatched, severalFit, ignored, changedKinds, markdownStyle } = report;
  return [
    ...files.flatMap(fileLines),
    ...(markdownStyle ? styleLines(markdownStyle) : []),
    ...under(
      'Text that no rule matches:',
      unmatched.map(
        ({ file, kind, text, says }) => `${file}: ${kind}: ${JSON.stringify(text)} - ${says}`,
      ),
    ),
    ...under(
      'Files that more than one section type fits:',
      severalFit.map(({ file, fits }) => `${file}: ${listed(fits)}`),
    ),
    ...under(
      'How files change when they come in and the compile writes them again, with no edit:',
      changedKinds.flatMap(kindLines),
    ),
    ...under(OTHERWISE, [
      ...files.flatMap(({ file, otherwise = [] }) => otherwise.map((each) => `${file}: ${each}`)),
      ...more,
    ]),
    ...addedStyleLines(report),
    ...under("Files that the Source step's ignore setting leaves out:", ignored),
  ];
}

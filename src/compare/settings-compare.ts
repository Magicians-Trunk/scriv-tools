/**
 * Two versions of a project's settings compared through the typed designs the windows edit: its
 * styles, the compile's choices, its own compile formats with their layouts and styles, and the
 * Project Settings lists. It keeps what has no design, by its key, under other settings.
 */
import { readCompileChoices } from '../compile/compile-choices.ts';
import { readFormatChoices } from '../compile/format-choices.ts';
import type { FoundFormat } from '../compile/compile-format.ts';
import { compileFile } from '../compile/compile-settings.ts';
import { readFormatDesign } from '../compile/format-design.ts';
import type { Project } from '../project/project.ts';
import { styleFormat } from '../project/project-styles.ts';
import type { ProjectStyle } from '../project/project-styles.ts';
import { styleDetails } from '../project/style-details.ts';
import type { LevelTypes } from '../project/scrivx.ts';
import {
  PROJECT_SETTINGS,
  projectSettings,
  readComparedFormats,
  styleFace,
} from './project-compare.ts';
import type { ComparedFormats } from './project-compare.ts';
import {
  fieldChanges,
  otherChanges,
  paired,
  present,
  PROJECT_SETTINGS_TABS,
  thingChange,
} from './setting-change.ts';
import type {
  FormatSettingsGroup,
  OtherSettingChange,
  ProjectSettingsGroup,
  SettingField,
  SettingsComparison,
  StyleSettingChange,
  StyleSettings,
} from './setting-change.ts';

/** The format's design keys that are lists of their own things, compared one by one. */
const FORMAT_PARTS = ['name', 'layouts', 'styles'] as const;

/** The format design's keys that name one of its styles by ID. */
const FORMAT_STYLE_KEYS = ['blockQuoteStyle', 'codeBlockStyle', 'codeSpanStyle', 'captionStyle'];

/** The Project Settings keys a tab shows. */
const DESIGNED_SETTINGS = new Set([
  'sectionTypes',
  'labelSettings',
  'statusSettings',
  'customFields',
]);

/** A style's look, tab stops and adornments, with the next style by name. */
function namedFormat(style: ProjectStyle, names: Map<string, string>): StyleSettings {
  const format = styleFormat(style);
  return {
    ...format,
    ...styleDetails(style),
    next: format.next === undefined ? undefined : (names.get(format.next) ?? format.next),
  };
}

function compareStyles(was: Project, now: Project) {
  const names = new Map([...was.styles, ...now.styles].map(({ id, name }) => [id, name]));
  const changes: StyleSettingChange[] = [];
  const others: OtherSettingChange[] = [];
  for (const pair of paired(was.styles, now.styles)) {
    const looks = {
      was: pair.was && namedFormat(pair.was, names),
      now: pair.now && namedFormat(pair.now, names),
    };
    const change = thingChange('style', { was: pair.was?.name, now: pair.now?.name }, looks, () =>
      fieldChanges(looks.was!, looks.now!),
    );
    if (change) {
      changes.push(change);
    } else {
      others.push(
        ...otherChanges(
          `styles/${pair.now!.name}`,
          styleFace(was, pair.was!),
          styleFace(now, pair.now!),
        ),
      );
    }
  }
  return { changes, others };
}

const layoutName = (id: string | undefined, layouts: Map<string, string>) =>
  id === undefined ? undefined : (layouts.get(id) ?? id);

/** A format's assignments, as fields: each section type's layout, by name. */
function assignmentFields(
  types: Map<string, string>,
  [was, now]: [Map<string, string>, Map<string, string>],
  [wasChoices, nowChoices]: [Record<string, string>, Record<string, string>],
): SettingField[] {
  const typeIds = new Set([...Object.keys(wasChoices), ...Object.keys(nowChoices)]);
  return [...typeIds].flatMap((typeId) => {
    const before = wasChoices[typeId];
    const after = nowChoices[typeId];
    if (before === after) {
      return [];
    }
    return [
      {
        field: 'layouts',
        part: types.get(typeId) ?? typeId,
        was: layoutName(before, was),
        now: layoutName(after, now),
      },
    ];
  });
}

/** A format's design and the project's choices for it, read from one version. */
function formatSide(project: Project, found: FoundFormat | undefined) {
  if (!found) {
    return undefined;
  }
  const design = readFormatDesign(found);
  const choices = project.compileSettings ? readFormatChoices(project, found) : { layouts: {} };
  const styleNames = new Map(design.styles.map(({ id, name }) => [id, name]));
  const named = Object.fromEntries(
    FORMAT_STYLE_KEYS.map((key) => {
      const id = String(Reflect.get(design, key));
      return [key, styleNames.get(id) ?? id];
    }),
  );
  return {
    design: { ...design, ...named },
    choices,
    layoutNames: new Map(design.layouts.map(({ id, name }) => [id, name])),
  };
}

/** A format's changes from one version to another, or none where its design and choices are the same. */
export function compareFormat(
  was: Project,
  now: Project,
  types: Map<string, string>,
  pair: { was?: FoundFormat | undefined; now?: FoundFormat | undefined },
): FormatSettingsGroup | undefined {
  const before = formatSide(was, pair.was);
  const after = formatSide(now, pair.now);
  const own = thingChange(
    'format',
    { was: before?.design.name, now: after?.design.name },
    { was: before?.design, now: after?.design },
    () => [
      ...fieldChanges(before!.design, after!.design, FORMAT_PARTS),
      ...fieldChanges(
        { frontMatter: before!.choices.frontMatter, backMatter: before!.choices.backMatter },
        { frontMatter: after!.choices.frontMatter, backMatter: after!.choices.backMatter },
      ),
      ...assignmentFields(
        types,
        [before!.layoutNames, after!.layoutNames],
        [before!.choices.layouts, after!.choices.layouts],
      ),
    ],
  );
  const inner = before && after;
  const usedBy = (choices: Record<string, string>, layoutId: string) =>
    Object.entries(choices)
      .filter(([, id]) => id === layoutId)
      .map(([typeId]) => types.get(typeId) ?? typeId);
  const layouts = inner
    ? paired(before.design.layouts, after.design.layouts)
        .map((side) => {
          const change = thingChange(
            'layout',
            { was: side.was?.name, now: side.now?.name },
            side,
            () => fieldChanges(side.was!, side.now!, ['id', 'name']),
          );
          return (
            change && {
              ...change,
              usedBy: usedBy(inner.choices.layouts, (side.now ?? side.was).id),
            }
          );
        })
        .filter(present)
    : [];
  const styles = inner
    ? paired(before.design.styles, after.design.styles)
        .map((side) =>
          thingChange('format-style', { was: side.was?.name, now: side.now?.name }, side, () =>
            fieldChanges(side.was!, side.now!, ['id', 'name']),
          ),
        )
        .filter(present)
    : [];
  const changes = [...(own ? [own] : []), ...layouts, ...styles];
  if (changes.length === 0) {
    return undefined;
  }
  return { name: (after ?? before)!.design.name, changes };
}

function compareFormats(
  [was, now]: [Project, Project],
  formats: ComparedFormats,
  types: Map<string, string>,
) {
  const groups: FormatSettingsGroup[] = [];
  const others: OtherSettingChange[] = [];
  for (const pair of paired(...formats)) {
    const group = compareFormat(was, now, types, pair);
    if (group) {
      groups.push(group);
    } else {
      others.push(...otherChanges(`formats/${pair.now!.name}`, pair.was!.model, pair.now!.model));
    }
  }
  return { groups, others };
}

/**
 * The compile file but the other formats' choices, and what only records the window's place: the
 * current file type and the last-used formats change when it opens on another format.
 */
function compileRest(project: Project, owned: Set<string>) {
  const {
    formats,
    currentFileType: _type,
    lastUsedFormats: _formats,
    ...rest
  } = compileFile(project);
  return { ...rest, formats: formats.filter(({ id }) => !owned.has(id)) };
}

function compareCompile([was, now]: [Project, Project], formats: ComparedFormats) {
  if (!was.compileSettings || !now.compileSettings) {
    return {
      changes: [],
      others: otherChanges('compile', was.compileSettings, now.compileSettings),
    };
  }
  const before = readCompileChoices(was);
  const after = readCompileChoices(now);
  const change = thingChange(
    'compile',
    { was: 'compile', now: 'compile' },
    { was: before, now: after },
    () => fieldChanges(before, after),
  );
  if (change) {
    return { changes: [change], others: [] };
  }
  const owned = new Set(formats.flat().map(({ id }) => id));
  const rest = otherChanges('compile', compileRest(was, owned), compileRest(now, owned));
  return { changes: [], others: rest };
}

/** An ID list's entries as the names the app shows. */
const namesOf = (ids: string[], names: Map<string, string>) => ids.map((id) => names.get(id) ?? id);

function compareSectionTypes(was: Project, now: Project, types: Map<string, string>) {
  const definitions = paired(was.sectionTypes.definitions, now.sectionTypes.definitions)
    .map((side) =>
      thingChange('section-type', { was: side.was?.name, now: side.now?.name }, side, () => []),
    )
    .filter(present);
  const levels = (project: Project): LevelTypes => {
    const { folders, containers, files } = project.sectionTypes.levels;
    return {
      folders: namesOf(folders, types),
      containers: namesOf(containers, types),
      files: namesOf(files, types),
    };
  };
  const before = levels(was);
  const after = levels(now);
  const assigned = thingChange(
    'section-levels',
    { was: '', now: '' },
    { was: before, now: after },
    () => fieldChanges(before, after),
  );
  return [...definitions, ...(assigned ? [assigned] : [])];
}

/** A list's own settings, its default by name, beside each entry of it. */
function compareList<
  const ListKind extends string,
  const EntryKind extends string,
  Entry extends { id: string; name: string },
  List extends { title: string; defaultId: string },
>(
  kinds: { list: ListKind; entry: EntryKind },
  [was, now]: [List, List],
  entries: (list: List) => Entry[],
) {
  const names = new Map([...entries(was), ...entries(now)].map(({ id, name }) => [id, name]));
  const own = (list: List) => ({
    title: list.title,
    default: names.get(list.defaultId) ?? list.defaultId,
  });
  const list = thingChange(kinds.list, { was: now.title, now: now.title }, { was, now }, () =>
    fieldChanges(own(was), own(now)),
  );
  const each = paired(entries(was), entries(now))
    .map((side) =>
      thingChange(kinds.entry, { was: side.was?.name, now: side.now?.name }, side, () =>
        fieldChanges(side.was!, side.now!, ['id', 'name']),
      ),
    )
    .filter(present);
  return [...(list ? [list] : []), ...each];
}

function compareProjectSettings(was: Project, now: Project, types: Map<string, string>) {
  const fields = paired(was.customFields, now.customFields)
    .map((side) =>
      thingChange('custom-field', { was: side.was?.title, now: side.now?.title }, side, () =>
        fieldChanges(side.was!, side.now!, ['id', 'title']),
      ),
    )
    .filter(present);
  const lists = [
    ...compareList(
      { list: 'label-list', entry: 'label' },
      [was.labelSettings, now.labelSettings],
      (list) => list.labels,
    ),
    ...compareList(
      { list: 'status-list', entry: 'status' },
      [was.statusSettings, now.statusSettings],
      (list) => list.statuses,
    ),
  ];
  const tabs: Record<ProjectSettingsGroup['tab'], ProjectSettingsGroup['changes']> = {
    'custom-fields': fields,
    lists,
    'section-types': compareSectionTypes(was, now, types),
  };
  return PROJECT_SETTINGS_TABS.map((tab) => ({ tab, changes: tabs[tab] })).filter(
    ({ changes }) => changes.length > 0,
  );
}

/**
 * Compares two versions of a project's settings through the designs the windows edit, never their
 * files. It matches layouts, styles, section types, labels, statuses and fields by ID, so a new
 * name is a rename, and a format's section types by type, never by their place in a list. It
 * leaves out the compile's current file type and last-used formats: they change when the Compile
 * window only opens on another format. It reads each compile format of each version once, or
 * none when the caller gives them.
 *
 * @param was - The old version.
 * @param now - The new version.
 * @param formats - The compile formats of both versions, as the caller read them. It reads them
 *   when the caller gives none.
 * @returns Only what changed, under the Diff's headings in their order, with each thing's values
 *   before and after, IDs as the names the app shows.
 *
 * @example
 * ```ts
 * const { styles } = await compareSettings(before, after);
 * for (const style of styles) console.log(style.name, style.change);
 * ```
 */
export async function compareSettings(
  was: Project,
  now: Project,
  formats?: ComparedFormats,
): Promise<SettingsComparison> {
  const read = formats ?? (await readComparedFormats(was, now));
  const types = new Map(
    [...was.sectionTypes.definitions, ...now.sectionTypes.definitions].map(({ id, name }) => [
      id,
      name,
    ]),
  );
  const styles = compareStyles(was, now);
  const compile = compareCompile([was, now], read);
  const compared = compareFormats([was, now], read, types);
  const [before, after] = [projectSettings(was), projectSettings(now)];
  const undesigned = PROJECT_SETTINGS.filter((key) => !DESIGNED_SETTINGS.has(key)).flatMap((key) =>
    otherChanges(key, before[key], after[key]),
  );
  return {
    styles: styles.changes,
    compile: compile.changes,
    formats: compared.groups,
    project: compareProjectSettings(was, now, types),
    other: [...styles.others, ...compile.others, ...compared.others, ...undesigned],
  };
}

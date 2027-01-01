/** The placeholders of the project and of the compile as a whole, which need no item. */
import { writtenCount } from './counts.ts';
import { dateLanguage } from './date-language.ts';
import type { CompileInput } from '../project/model.ts';
import { draftFolder, findItem } from '../project/project.ts';
import { styledDate, TODAY_PATTERNS, TODAY_STYLES } from '../xml/dates.ts';
import { DRAFT_GROUP } from './compile-group.ts';
import type { CompileGroup } from './compile-group.ts';
import { compiledTitle } from './compiled-synopsis.ts';
import { patternDate, WHOLE_COMPILE } from './item-placeholders.ts';
import { unsupported } from './placeholder-value.ts';
import type { Value } from './placeholder-value.ts';
import type { CompileContext, ProjectNames } from './compile-context.ts';

/** What the value of a placeholder of the project or the compile reads. */
export interface ValueContext {
  input: CompileInput;
  compile: CompileContext | undefined;
}

/** What the Contents tab calls a compile group of the items that are selected. */
const SELECTION = 'Current Selection';

/** The name of a compile group, as the Contents tab shows it. */
async function groupName(input: CompileInput, group: CompileGroup): Promise<string> {
  const { project, index } = input;
  if (group.kind === 'selection') {
    return SELECTION;
  }
  if (group.kind === 'collection') {
    return project.collections.find(({ id }) => id === group.id)!.title;
  }
  const folder = group.kind === 'container' ? findItem(index, group.id) : draftFolder(project);
  return await compiledTitle(input, folder);
}

/**
 * The value of a placeholder of the project: its title, or a name of its author.
 *
 * @param name - The placeholder's name, in small letters.
 * @param names - The project's names.
 * @param context - What it reads.
 * @returns Its value, or `undefined` when it is no placeholder of the project.
 */
export async function projectValue(
  name: string,
  names: ProjectNames,
  { input, compile }: ValueContext,
): Promise<string | undefined> {
  const { projectTitle, abbreviatedTitle, author, forename, surname } = names;
  switch (name) {
    case 'forename':
    case 'firstname':
      return forename;
    case 'surname':
    case 'lastname':
      return surname;
    case 'initial':
      // With no forename, Scrivener's initial is `?`.
      return forename.charAt(0) || '?';
    case 'compilegroup':
      return await groupName(input, compile?.group ?? DRAFT_GROUP);
    case 'draftname':
    case 'drafttitle':
      return await compiledTitle(input, draftFolder(input.project));
    case 'projecttitle':
    case 'projectname':
      return projectTitle;
    case 'abbr_projecttitle':
    case 'abbr_projectname':
    case 'abbr_title':
    case 'abbreviated_projecttitle':
    case 'abbreviated_projectname':
    case 'abbreviated_title':
      return abbreviatedTitle;
    case 'author':
    case 'name':
    case 'fullname':
    case 'username':
      return author;
    default:
      return undefined;
  }
}

/**
 * The value of a placeholder of the compile, which needs no item: today's date, the count of the
 * compiled documents, or a target of the project.
 *
 * @param name - The placeholder's name.
 * @param argument - What follows its name, such as a date pattern.
 * @param context - What it reads.
 * @returns Its value, or `undefined` when it is no placeholder of the compile.
 */
export function compileValue(name: string, argument: string, context: ValueContext): Value {
  const { input, compile } = context;
  const { targets } = input.project;
  if (name === 'draftTarget') {
    return writtenCount(targets.draft.count, dateLanguage(input));
  }
  if (name === 'sessionTarget') {
    return writtenCount(targets.session.count, dateLanguage(input));
  }
  const dated = name === 'date' && argument !== '';
  const pattern = dated ? argument : TODAY_PATTERNS.get(name);
  const style = TODAY_STYLES.get(name);
  if (name !== 'doccount' && pattern === undefined && style === undefined) {
    return undefined;
  }
  if (!compile) {
    return unsupported(`<$${name}> outside a whole compile`, WHOLE_COMPILE);
  }
  if (name === 'doccount') {
    return writtenCount(compile.documents, dateLanguage(input));
  }
  compile.onClockRead?.();
  const now = { at: compile.now };
  const language = dateLanguage(input);
  return pattern === undefined
    ? styledDate(now, style!, language)
    : patternDate(now, pattern, language, 'placeholders-project/today-pattern');
}

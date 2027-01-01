/**
 * The forms of items, read back: the edits an edited form comes to, and the items it refuses,
 * so that an import never quietly writes other text than its file says.
 */
import { z } from 'zod';
import type { BinderItem } from '../binder/binder-item.ts';
import type { DocumentText } from '../document/document.ts';
import { typedByPerson } from '../edit/editable.ts';
import type { EditingModel, ItemEdit } from '../edit/editable.ts';
import type { Project } from '../project/project.ts';
import { addHeldFormats, addHeldStyles, withLikes } from './held-formats.ts';
import { usedStyles } from './code-styles.ts';
import { addMissingStyles } from '../compile/format-manage.ts';
import { addLanguageStyles, newLanguageStyles, stockCodeStyle } from './code-languages.ts';
import {
  addLanguageFormats,
  formatsWithout,
  isLastUsed,
  languageStyles,
  noLanguages,
  readFormats,
  writableFormats,
} from './fence-languages.ts';
import type { IsUsed } from './fence-languages.ts';
import { isSealedMarkdown, readItemsMarkdown } from './items-markdown.ts';
import type { CompileWriting } from './compile-writing.ts';
import { markdownParagraphs } from './markdown-form.ts';
import type { GivesSpace } from './markdown-form.ts';
import { writtenItemsSchema } from './written-paragraphs-schema.ts';
import { emptiesHeld, withFileSpaces } from './item-spaces.ts';
import { pointsIn } from '../edit/paragraph-spacing.ts';
import { orStop } from './markdown-tree.ts';
import type { Block } from './markdown-tree.ts';
import { paragraphEdits } from '../edit/paragraph-edits.ts';
import type { Restyled, WrittenParagraph } from '../edit/paragraph-edits.ts';
import { setParagraphStyle } from '../edit/edit.ts';
import { textSizes } from '../edit/text-sizes.ts';
import type { TextSizes } from '../edit/text-sizes.ts';
import { EditError, readParagraphs } from '../edit/edit-pieces.ts';
import { holdsFormatting } from '../edit/note-formatting.ts';
import { PlainLooks } from '../rtf/plain-look.ts';
import type { PlainLook } from '../rtf/plain-look.ts';
import type { StyleRoles } from './style-mapping.ts';
import { blocksOf, readItems, shownOf, shownParagraphs } from './item-forms.ts';
import type {
  FormEdits,
  ImportEdits,
  ItemParagraphs,
  ItemsForm,
  ItemsModel,
  ReadItem,
  Refusal,
} from './item-forms.ts';
import { levelOf, orRefuse, unwritten } from './import-check.ts';
import { sortedForms, taken } from './import-refusals.ts';
import { alertsParted } from './parted-alerts.ts';
import { inTheirStyles } from './styled-form.ts';
import type { ImportOptions } from './import-refusals.ts';

/**
 * The styles paragraphs name, their characters' too. The style that one for a block in a list item is
 * like comes before it.
 */
const stylesNamed = (paragraphs: WrittenParagraph[]) =>
  withLikes(
    paragraphs.flatMap(({ style, text }) => [
      ...(style === undefined ? [] : [style]),
      ...text.flatMap((piece) => (piece.style === undefined ? [] : [piece.style])),
    ]),
  );

/**
 * How a paragraph of an item's text reads once in another's style, list and level, as Scrivener puts
 * it. `plain` is the look of plain text in the item.
 */
function restyledText(
  project: EditingModel['project'],
  text: DocumentText,
  plain: PlainLook | undefined,
): Restyled {
  return (before, { style, list, level }) => {
    const document = structuredClone(text);
    setParagraphStyle(project, document, before.paragraph, style, list ?? null, level, plain);
    const read = readParagraphs(project, document, { placeholders: true });
    return read.find(({ paragraph }) => paragraph === before.paragraph)!.text;
  };
}

/**
 * The edits that give each item the paragraphs a form now holds for it, in place of the stretch
 * it showed, and adds any style a role needs. An item the form does not name stays as it is. The
 * CLI refuses an item that its edits would not give those paragraphs, or whose edits would move a
 * note they cannot keep whole, and makes nothing for it. The project's stylesheet and `roles` change
 * only once every read ends, so a read that fails leaves them as they were. A caller that
 * runs it many times on one project gives the `looks` of plain text that the runs share.
 */
export async function itemEdits(
  model: ItemsModel,
  items: ReadItem[],
  changed: { item: string; paragraphs: WrittenParagraph[] }[],
  roles: StyleRoles,
  looks: PlainLooks = new PlainLooks(model.project, model.documents.promises),
): Promise<ImportEdits> {
  const byId = new Map(items.map((each) => [each.item, each]));
  const unknown = changed.filter(({ item }) => !byId.has(item)).map(({ item }) => item);
  if (unknown.length > 0) {
    return {
      edits: [],
      problems: [`The file names items that were not read: ${unknown.join(', ')}`],
      refused: [],
    };
  }
  const asked = changed.map(({ item, paragraphs }) => {
    const { read, first, count } = byId.get(item)!;
    const whole = [
      ...shownParagraphs(read.slice(0, first), roles),
      ...paragraphs,
      ...shownParagraphs(read.slice(first + count), roles),
    ];
    return { item, paragraphs: whole };
  });
  const isUsed = model.isUsed ?? isLastUsed(model.project);
  const languageRefused = await languageRefusals(model.project, asked, roles, isUsed);
  const moved = [...languageRefused];
  const { styles } = model.project;
  // The styles change in a project of the import's own, until nothing more is to read.
  const project = { ...model.project, styles: [...styles] };
  const trial = { ...model, project };
  const trialRoles = { ...roles };
  const named = stylesNamed(changed.flatMap(({ paragraphs }) => paragraphs));
  const stock = stockCodeStyle(model.project, named, roles);
  const addStyles = (list: typeof changed) => {
    project.styles.splice(0, project.styles.length, ...styles);
    const names = stylesNamed(list.flatMap(({ paragraphs }) => paragraphs));
    // A language's style goes in first: one makes the style for code blocks, with its stock look.
    addLanguageStyles(project, names, trialRoles, stock);
    addMissingStyles(project, names, trialRoles);
    addHeldStyles(project, names);
    // A language's style the import makes keeps code from here on, in this run too.
    trialRoles.languages = languageStyles(project.styles, trialRoles);
  };
  // The styles go in first, so that the CLI knows what a paragraph's text reads in its new one.
  addStyles(taken(changed, moved));
  const styled = asked.map(({ item, paragraphs }) => {
    const held = shownParagraphs(byId.get(item)!.read, roles);
    return { item, paragraphs: inTheirStyles(project, paragraphs, held) };
  });
  const { promises } = model.documents;
  const edits: ItemEdit[] = [];
  for (const { item, paragraphs } of taken(styled, moved)) {
    const text = await promises.text(item);
    const plain = await looks.of(item);
    const made = await orRefuse(
      () =>
        paragraphEdits(item, byId.get(item)!.read, paragraphs, trialRoles, {
          formatted: (paragraph, piece) => holdsFormatting(text, paragraph, piece),
          restyled: restyledText(project, text, plain),
          styleLevel: levelOf(project),
        }),
      (reason) => {
        moved.push({ item, reason });
        return [];
      },
    );
    edits.push(...made);
  }
  if (edits.length === 0) {
    return { edits, problems: [], refused: moved };
  }
  const unmade = await unwritten(trial, edits, taken(styled, moved), trialRoles, looks);
  const refused = [...moved, ...unmade];
  if (refused.length > languageRefused.length) {
    addStyles(taken(changed, refused));
  }
  const written = stylesNamed(taken(changed, refused).flatMap(({ paragraphs }) => paragraphs));
  const used = usedStyles(written, trialRoles, styles);
  const made = newLanguageStyles(model.project, used, trialRoles);
  const changedFormats = await languageFormats(project, used, made, trialRoles, isUsed);
  styles.splice(0, styles.length, ...project.styles);
  roles.languages = trialRoles.languages;
  return { edits: taken(edits, refused), problems: [], refused, ...changedFormats };
}

/**
 * Gives the project's formats the styles of the languages that an import uses, and of the blocks in
 * list items.
 *
 * @returns The formats that changed, and what to know of each format that can take no style of a
 *   language that is new to the project. Each only where there are some.
 */
export async function languageFormats(
  project: Project,
  used: string[],
  made: string[],
  roles: StyleRoles,
  isUsed: IsUsed,
): Promise<Pick<FormEdits, 'formats' | 'passedOver'>> {
  const read = used.length === 0 ? [] : (await readFormats(project, isUsed)).read;
  const coded = addLanguageFormats(writableFormats(read, roles, used), used, roles);
  const held = addHeldFormats(read, used);
  const formats = read.filter((found) => coded.includes(found) || held.includes(found));
  const passedOver = made.length === 0 ? [] : await formatsWithout(project, roles, made, isUsed);
  return {
    ...(formats.length > 0 ? { formats } : {}),
    ...(passedOver.length > 0 ? { passedOver } : {}),
  };
}

/**
 * The items whose paragraphs name a language's style the project does not have yet, which the CLI
 * refuses when it cannot make such a style.
 */
async function languageRefusals(
  project: Project,
  asked: { item: string; paragraphs: WrittenParagraph[] }[],
  roles: StyleRoles,
  isUsed: IsUsed,
): Promise<Refusal[]> {
  const wanted = asked.map(({ item, paragraphs }) => ({
    item,
    names: newLanguageStyles(project, stylesNamed(paragraphs), roles),
  }));
  const needing = wanted.filter(({ names }) => names.length > 0);
  if (needing.length === 0) {
    return [];
  }
  const names = needing.flatMap((each) => each.names);
  const refused = await noLanguages(project, roles, names, isUsed);
  const reason = refused?.refusal;
  if (reason === undefined) {
    return [];
  }
  return needing.map(({ item }) => ({ item, reason }));
}

/** The paragraphs that a form now holds for an item. */
type ItemWritten = Pick<ItemParagraphs, 'item' | 'paragraphs'>;

/** An item's Markdown, read as blocks. */
export interface ItemBlocks {
  item: string;
  blocks: Block[];
}

/** The blocks of a form that are paragraphs. */
const textBlocks = (blocks: readonly Block[]) =>
  blocks.flatMap((block) => (block.kind === 'text' ? [block] : []));

/**
 * What gives an item the empty lines of its file, as `withFileSpaces` does. It adds each place where
 * the compile writes more of them to `left`.
 */
async function fileSpaces(
  { documents }: ItemsModel,
  item: string,
  {
    writing,
    look,
    sizes,
    left,
  }: {
    writing: CompileWriting;
    look?: PlainLook | undefined;
    sizes: TextSizes;
    left: Refusal[];
  },
): Promise<GivesSpace> {
  const { paragraphs } = await documents.promises.text(item);
  const endsInBreak = paragraphs.at(-1)?.end.kind === 'paragraph';
  const reading = { writing, plain: pointsIn(look?.format), sizes, endsInBreak };
  return (each) => {
    const made = withFileSpaces(each, reading);
    left.push(...made.left.map((reason) => ({ item, reason })));
    return made.paragraphs;
  };
}

/** What the edits of some Markdown go by, beside its blocks and the styles' roles. */
interface BlockReading {
  /** The look that each item's plain text takes. */
  looks?: PlainLooks | undefined;
  /** How the compile writes text. An item that the project had takes the empty lines of its file. */
  writing?: CompileWriting | undefined;
  /** The spaces at the end of each line stay as the project has them. */
  keepsLineEnds?: boolean;
}

/**
 * The edits each item's Markdown comes to, as `itemEdits` gives them. With `writing`, `left` has
 * each place where the compile writes more empty lines than the file has, in words, by its item.
 */
export async function blockEdits(
  model: ItemsModel,
  items: ReadItem[],
  groups: ItemBlocks[],
  roles: StyleRoles,
  { looks, writing, keepsLineEnds }: BlockReading = {},
): Promise<ImportEdits & { left: Refusal[] }> {
  const byId = new Map(items.map((each) => [each.item, each]));
  const refused: Refusal[] = [];
  const left: Refusal[] = [];
  const changed: ItemWritten[] = [];
  for (const { item, blocks } of groups) {
    const read = byId.get(item);
    const look = await looks?.of(item);
    const sizes = textSizes(model.project.styles, look?.character.size);
    const before = read ? shownOf(read, roles) : [];
    const isHeld = before.length > 0;
    const spaced =
      writing && isHeld ? await fileSpaces(model, item, { writing, look, sizes, left }) : undefined;
    if (!isHeld) {
      const said = textBlocks(blocks).flatMap(({ inFile }) => inFile?.gaps?.said ?? []);
      left.push(...said.map((reason) => ({ item, reason })));
    }
    const now = isHeld ? emptiesHeld(textBlocks(blocks)) : blocks;
    const written = await orRefuse<ItemWritten[]>(
      () => [
        {
          item,
          paragraphs: markdownParagraphs(now, before, roles, undefined, undefined, {
            spaced:
              read && keepsLineEnds ? (each) => alertsParted(each, before, read, roles) : spaced,
            sizes,
            keepsLineEnds,
          }),
        },
      ],
      (reason) => {
        refused.push({ item, reason });
        return [];
      },
    );
    changed.push(...written);
  }
  const made = await itemEdits(model, items, changed, roles, looks);
  return { ...made, refused: [...refused, ...made.refused], left };
}

/**
 * The stretches of an item that can hold the words of a form: the one that the form shows now, and, for
 * a part, each longer one around it with as many paragraphs of text as the form has. An edit of the
 * form that is in the project can leave the selector with fewer of its paragraphs.
 */
function stretchesFor(now: ReadItem, size: number): ReadItem[] {
  const stretches = [now];
  if (!now.placeCount) {
    return stretches;
  }
  for (let first = now.first; first >= 0; first -= 1) {
    let end = first;
    for (let left = size; left > 0 && end < now.read.length; end += 1) {
      left -= now.read[end]!.text.length > 0 ? 1 : 0;
    }
    if (end < now.first + now.count) {
      break;
    }
    stretches.push({ ...now, first, count: end - first });
  }
  return stretches;
}

/**
 * Whether the project has what a form holds for an item, so that its edits are none. It makes them in
 * a copy of the styles, which an edit can add to.
 *
 * @param now - The item as it is now.
 * @param size - How many paragraphs of text the form has.
 * @param editsOf - Gives the edits of the form over a stretch of the item.
 */
async function isInPlace(
  model: ItemsModel,
  roles: StyleRoles,
  now: ReadItem,
  size: number,
  editsOf: (trial: ItemsModel, over: ReadItem[], trialRoles: StyleRoles) => Promise<ImportEdits>,
): Promise<boolean> {
  for (const stretch of stretchesFor(now, size)) {
    const project = { ...model.project, styles: [...model.project.styles] };
    const { edits, refused } = await editsOf({ ...model, project }, [stretch], { ...roles });
    if (edits.length + refused.length === 0) {
      return true;
    }
  }
  return false;
}

/**
 * The edits a structured form exported with compiled text comes to, item by item. It refuses any
 * item whose compiled text changed or, unless `options` force it, that changed after the export. See
 * `sortedForms` for the rest.
 */
export async function structuredEdits(
  model: ItemsModel,
  items: ReadItem[],
  structured: ItemParagraphs[],
  roles: StyleRoles,
  options: ImportOptions = {},
): Promise<ImportEdits> {
  const { toTake, refused } = await sortedForms(structured, {
    ...options,
    items,
    shown: (each) => shownOf(each, roles),
    isAsExported: false,
    isHeld: (form, now) => {
      const size = form.paragraphs.filter(({ text }) => text.length > 0).length;
      return isInPlace(model, roles, now, size, (trial, over, trialRoles) =>
        itemEdits(trial, over, [form], trialRoles),
      );
    },
  });
  const made = await itemEdits(model, items, toTake, roles);
  return {
    ...made,
    edits: await typedByPerson(model.documents.promises, made.edits),
    refused: [...refused, ...made.refused],
  };
}

/**
 * The edits a Markdown form exported with compiled text comes to, item by item. It refuses any
 * item whose compiled block changed or, unless `options` force it, that changed after the export. See
 * `sortedForms` for the rest.
 */
export async function markdownEdits(
  model: ItemsModel,
  items: ReadItem[],
  markdown: string,
  roles: StyleRoles,
  options: ImportOptions = {},
): Promise<ImportEdits> {
  let read: ReturnType<typeof readItemsMarkdown> = [];
  const problems: string[] = [];
  orStop(
    () => {
      read = readItemsMarkdown(markdown, roles);
    },
    (problem) => problems.push(problem),
  );
  if (problems.length > 0) {
    return { edits: [], problems, refused: [] };
  }
  const reading = { keepsLineEnds: true };
  const { toTake: groups, refused } = await sortedForms(read, {
    ...options,
    items,
    shown: (each) => blocksOf(each, roles),
    isAsExported: isSealedMarkdown(markdown),
    isHeld: (form, now) => {
      const size = form.blocks.filter(({ atoms }) => atoms.length > 0).length;
      return isInPlace(model, roles, now, size, (trial, over, trialRoles) =>
        blockEdits(trial, over, [form], trialRoles, reading),
      );
    },
  });
  const { left: _left, ...made } = await blockEdits(model, items, groups, roles, reading);
  const changed = new Set(made.edits.map(({ item }) => item));
  const renumbered = groups
    .filter(({ item }) => changed.has(item))
    .flatMap((each) => each.renumbered);
  return {
    ...made,
    refused: [...refused, ...made.refused],
    ...(renumbered.length > 0 ? { renumbered } : {}),
  };
}

/** The structured form a `.json` file holds. A file that is not JSON, or not of an export, stops. */
function structuredForm(file: string, content: string): ItemParagraphs[] {
  let held;
  try {
    held = JSON.parse(content);
  } catch {
    throw new EditError(`${file} is not JSON.`);
  }
  const read = writtenItemsSchema.safeParse(held);
  if (!read.success) {
    throw new EditError(
      `${file} does not hold the items of an export. Correct each place below:\n${z.prettifyError(read.error)}`,
    );
  }
  return held;
}

/**
 * The edits an edited form of items comes to: the structured form for a `.json` file, and
 * Markdown for any other. The CLI reads the items again first. It refuses an item with no seal,
 * or one that changed after the export, unless `options` force it.
 */
export async function importItems(
  model: ItemsModel,
  items: BinderItem[],
  { file, content }: { file: string; content: string },
  { places, roles }: ItemsForm,
  options: ImportOptions = {},
): Promise<ImportEdits> {
  const read = await readItems(model, items, places);
  if (!file.endsWith('.json')) {
    return await markdownEdits(model, read, content, roles, options);
  }
  return await structuredEdits(model, read, structuredForm(file, content), roles, options);
}

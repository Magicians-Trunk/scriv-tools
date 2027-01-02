/** The edits that give items the paragraphs that a form holds for them. */
import type { DocumentText } from '../document/document.ts';
import type { EditingModel, ItemEdit } from '../edit/editable.ts';
import { addHeldStyles } from './held-formats.ts';
import { usedStyles } from './code-styles.ts';
import { addMissingStyles } from '../compile/format-manage.ts';
import { addLanguageStyles, newLanguageStyles, stockCodeStyle } from './code-languages.ts';
import { isLastUsed, languageStyles } from './fence-languages.ts';
import { paragraphEdits } from '../edit/paragraph-edits.ts';
import type { Restyled, WrittenParagraph } from '../edit/paragraph-edits.ts';
import { setParagraphStyle } from '../edit/edit.ts';
import { readParagraphs } from '../edit/edit-pieces.ts';
import { holdsFormatting } from '../edit/note-formatting.ts';
import { PlainLooks } from '../rtf/plain-look.ts';
import type { PlainLook } from '../rtf/plain-look.ts';
import type { StyleRoles } from './style-mapping.ts';
import { shownParagraphs } from './item-forms.ts';
import type { ImportEdits, ItemsModel, ReadItem } from './item-forms.ts';
import { levelOf, orRefuse, unwritten } from './import-check.ts';
import { taken } from './import-refusals.ts';
import { inTheirStyles } from './styled-form.ts';
import { languageFormats, languageRefusals, stylesNamed } from './language-imports.ts';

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

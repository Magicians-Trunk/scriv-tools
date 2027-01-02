/** What of a project file tells a compile's caller that the project changed. */
import { newUnread } from '../xml/xml-codec.ts';
import { parseXml, wellFormed } from '../xml/xml.ts';
import { flatten } from './project.ts';
import { scrivxFile, writeScrivx } from './scrivx.ts';

/**
 * A `.scrivx` file's text with only what a compile can go by. It leaves out the time and the ID of the
 * last save, and the view that each container opens in, such as Scrivenings. So the texts from before
 * and after a save differ only where a compile can write something else.
 *
 * @param text - The project file.
 * @returns None for a text that holds no project, such as an empty one, or one with the marks of a merge.
 */
export function scrivxState(text: string): string | undefined {
  if (!wellFormed(text, scrivxFile.name)) {
    return undefined;
  }
  const scrivx = scrivxFile.read(parseXml(text, scrivxFile.name)!, newUnread());
  for (const item of flatten(scrivx.binder)) {
    delete item.groupMode;
  }
  return writeScrivx({ ...scrivx, modified: '', modId: '' });
}

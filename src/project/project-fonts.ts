/** The fonts that a save gives to the text of a project that has none. */
import { formattingIn, preferencesPath } from '../rtf/plain-look.ts';
import { newTextFont } from '../rtf/text-font.ts';
import type { FontOf } from '../rtf/text-font.ts';
import { xmlOf } from '../xml/xml.ts';
import { preferencesFile } from './project-settings.ts';

/**
 * The font of a project's own formatting, which its styles and its text take where they have none:
 * the one that its settings store, else the one of a new project.
 *
 * @param dir - The project's folder.
 * @param bytes - The bytes of its settings, or none where there is no file.
 * @returns Gives the font. It reads the settings only when a text needs it.
 */
export const projectFont =
  (dir: string, bytes: Uint8Array | undefined): FontOf =>
  () => {
    const { font, size } = newTextFont();
    const own = bytes && formattingIn(xmlOf(preferencesPath(dir), bytes, preferencesFile.name));
    const { font: ownFont = font, size: ownSize = size } = own?.look.character ?? {};
    return { font: ownFont, size: ownSize };
  };

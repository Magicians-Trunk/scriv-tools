/** A text in the resolved nodes of a document, and the nodes of the texts that the compile makes. */
import { placeholderText } from '../compile/placeholder-syntax.ts';
import type { Placeholder } from '../compile/placeholder-syntax.ts';
import type { CompiledImage } from './compiled-images.ts';
import type { CharacterFormat } from '../rtf/rich-text.ts';
import type { DirectLook } from './direct-look.ts';

export interface TextNode {
  kind: 'text';
  text: string;
  /** The compile wrote it, as a link's address: it is no text of the document's. */
  written?: true;
  /** The compile wrote it, as a reference to the image of this name. */
  image?: CompiledImage;
  /** The image whose file the text names. */
  imageFile?: CompiledImage;
  /** The image whose file the text gives the address of. */
  imageAddress?: CompiledImage;
  /** It is a placeholder, which the compile may fill in. */
  placeholder?: true;
  /** It is struck through, in a format that writes the marks for it. */
  struck?: true;
  /** Its direct formatting, where the marks of a look go around code. */
  own?: Pick<CharacterFormat, 'bold' | 'italic' | 'strike'>;
  /** Typed text, as the conversion of rich text to MultiMarkdown gives it, when that is on. */
  look?: DirectLook;
}

export const text = (value: string): TextNode => ({ kind: 'text', text: value });
export const written = (value: string): TextNode => ({ ...text(value), written: true });

/** A placeholder, as the document has it. */
export const placeholder = (node: Placeholder): TextNode => ({
  ...text(placeholderText(node)),
  placeholder: true,
});

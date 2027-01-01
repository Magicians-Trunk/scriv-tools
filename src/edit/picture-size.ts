/** A picture's size in pixels, as an edit asks for one and an image link writes it. */
export interface Size {
  /** Its width, in pixels. */
  width: number;
  /** Its height, in pixels. */
  height: number;
}

/** A linked image as Scrivener writes one: its file, and the size it shows at. */
export const imageLink = (file: string, { width, height }: Size) =>
  `{$SCRImageLink[w:${width};h:${height}]=${file}}`;

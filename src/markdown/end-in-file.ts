/** How a block of a file that comes in over an item of the project ends there. */

/** The end of a block in its file. */
export interface EndInFile {
  /** The line that it is on. */
  line: number;
  /** How many empty lines the file has after it, where the project can hold them. */
  lines: number | undefined;
  /** Whether it comes in as raw markup, whose text holds the line breaks after it. */
  isRaw: boolean;
  /** The empty lines inside it that only empty paragraphs of the item can hold, if it is a list. */
  gaps?: ListGapsInFile;
}

/** The empty lines between the items of a list in its file, where the compile writes none there. */
export interface ListGapsInFile {
  /** How many items have one after them. */
  count: number;
  /** What the ingest says where one of them does not come in. */
  said: string;
}

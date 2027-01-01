/** One change a save makes to a file or folder, in the order it makes them. */
export type FileStep =
  | {
      /** It writes a file. */
      kind: 'write';
      /** The path of the file that it writes. */
      file: string;
      /** All that the file holds after it. */
      bytes: Uint8Array;
    }
  | {
      /** It removes a file. */
      kind: 'remove';
      /** The path of the file that it removes. */
      file: string;
    }
  | {
      /** It removes a folder. */
      kind: 'removeFolder';
      /** The path of the folder that it removes. */
      folder: string;
    };

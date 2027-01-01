/** The names of Unicode's characters, as the build plugin of `character-names-plugin.ts` writes them. */
declare module 'virtual:scriv-tools/character-names' {
  /** Every name, front-coded as the Names table of `@unicode/unicode-17.0.0` codes it. */
  const frontCodedNames: string;
  export default frontCodedNames;
}

/** The URL of the file of names, as the build plugin of `character-names-plugin.ts` gives it. */
declare module 'virtual:scriv-tools/character-names-url' {
  /** Where the worker's bundle finds the file, from the worker's own URL. */
  const namesUrl: string;
  export default namesUrl;
}

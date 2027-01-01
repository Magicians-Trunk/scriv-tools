/** The number words of Unicode's CLDR, as the build plugin of `number-words-plugin.ts` writes them. */
declare module 'virtual:scriv-tools/number-word-rules' {
  /** What loads the rules of each language, by the ID that CLDR keeps it under. */
  const languages: Readonly<Record<string, (() => Promise<{ default: string }>) | undefined>>;
  export default languages;
}

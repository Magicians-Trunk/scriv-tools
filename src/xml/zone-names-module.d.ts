/** The short names of the time zones, as the build plugin of `zone-names-plugin.ts` writes them. */
declare module 'virtual:scriv-tools/zone-short-names' {
  /** The short name of each time zone, by each of its full names. */
  const names: Readonly<Record<string, string>>;
  export default names;
}

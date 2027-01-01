/** The shell's quoting of one argument. */
export const quoted = (argument: string) => `'${argument.replaceAll("'", `'\\''`)}'`;

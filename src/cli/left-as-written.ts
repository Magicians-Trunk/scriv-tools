/** The placeholders that a compile leaves as written: the option that hides them, and what a command says of each. */

/** The option `--quiet-placeholders`. */
export const quiet = {
  type: 'boolean',
  description:
    'Do not list the <$…> codes that the compile writes as they are. These are placeholders that it does not replace, and style ends with no open style. The command still warns of each missing image.',
} as const;

/** Says each `<$…>` the compile left as written, unless told to keep quiet. */
export const leftAsWritten =
  (silent: boolean | undefined) => (placeholder: string, title?: string) => {
    if (silent) {
      return;
    }
    const where = title === undefined ? '' : ` in "${title}"`;
    process.stderr.write(`The compile wrote ${placeholder}${where} as it is.\n`);
  };

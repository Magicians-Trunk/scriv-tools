/**
 * `scriv-tools --version`: the version of the scriv-tools that runs. A release's bundled command
 * line says the commit that its build came from too.
 */
import { tellVersionOf } from '@magicians/command-line/version';

/** Prints the version of this scriv-tools, and gives back the exit code. */
export const tellVersion = () => tellVersionOf('scriv-tools', import.meta.dirname);

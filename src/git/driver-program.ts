/** The program that the merge drivers and the hooks run, and what installs it. */

/** The command the drivers run: `scriv-tools`, as PATH finds it. */
export const driverProgram = 'scriv-tools';

/** What puts `scriv-tools` on PATH, also where another tool that uses scriv-tools set the drivers. */
export const INSTALL_DRIVER = 'run npm install scriv-tools, then npx scriv-tools link';

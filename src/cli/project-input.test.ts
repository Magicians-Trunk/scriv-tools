import { describe, expect, it } from 'vite-plus/test';
import { told } from '../../test/cli-streams.ts';
import { tool } from './main.ts';

/** The usage line of the project argument, as each command's error shows it. */
const PROJECT = '  PROJECT  The project: its .scriv folder, or the .scrivx file in the .scriv.\n';

/** The line that ends each usage error of `words`. */
const helpLine = (words: string) =>
  `Run scriv-tools ${words} --help to see its arguments and options.\n`;

describe('the project, binder and trash commands', () => {
  it.each(['trash empty', 'project files', 'project lists'])(
    '%s needs its project, as its schema says, and exits 2',
    async (words) => {
      expect(await told(tool, words.split(' '))).toBe(
        `scriv-tools ${words} needs PROJECT.\n\n${PROJECT}\n${helpLine(words)}`,
      );
    },
  );

  it('project new needs the name of the project, and exits 2', async () => {
    expect(await told(tool, ['project', 'new'])).toBe(
      'scriv-tools project new needs NAME.\n\n' +
        '  NAME  The name of the project, with or without .scriv at its end.\n\n' +
        helpLine('project new'),
    );
  });

  it('project scrub needs the project and the folder of the copy, and exits 2', async () => {
    expect(await told(tool, ['project', 'scrub'])).toBe(
      'scriv-tools project scrub needs PROJECT and DESTINATION.\n\n' +
        PROJECT +
        '  DESTINATION  The .scriv folder to write the copy to. It must not exist yet.\n\n' +
        helpLine('project scrub'),
    );
  });

  it('project mac-device needs a project, and exits 2', async () => {
    expect(await told(tool, ['project', 'mac-device'])).toBe(
      'scriv-tools project mac-device needs PROJECTS.\n\n' +
        '  PROJECTS  The projects: each a .scriv folder, or the .scrivx file in the .scriv.\n\n' +
        helpLine('project mac-device'),
    );
  });
});

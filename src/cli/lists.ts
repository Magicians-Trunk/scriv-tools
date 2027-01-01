/**
 * The project's lists: what the Section Types, Label List, Status List and Custom Metadata panes of
 * Project Settings do, and the stylesheet. Each group of commands is in a file of its own.
 */
import { printJson } from '@magicians/command-line/json';
import { z } from 'zod';
import { projectAt } from './opened.ts';
import { projectLists } from '../project/project-lists.ts';
import { project } from './args.ts';
import { alwaysJson, alwaysJsonInput } from './saving.ts';
import { sectionTypeCommand } from './list-section-types.ts';
import { labelCommand, statusCommand } from './list-entries.ts';
import { fieldCommand } from './list-fields.ts';
import { styleCommand } from './styles.ts';
import { defineInputCommand } from './input-command.ts';

/** The whole input of `project lists`. */
const projectListsInput = z.object({ project: z.string(), ...alwaysJsonInput });

const lists = defineInputCommand({
  name: 'scriv-tools project lists',
  meta: {
    description:
      'Print the section types, labels, statuses, custom fields and styles of the project as JSON. For each label, status, field and list choice, it gives the number of items that use it.',
  },
  args: { project, ...alwaysJson },
  input: projectListsInput,
  run: async (_context, args) => printJson(projectLists(await projectAt(args.project))),
});

export const listCommands = {
  lists,
  'section-type': sectionTypeCommand,
  label: labelCommand,
  status: statusCommand,
  field: fieldCommand,
  style: styleCommand,
};

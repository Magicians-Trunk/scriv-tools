/** scriv-tools' own errors, which its command line loads only when a command stops on an error. */
import { EXIT } from '@magicians/command-line/exit-codes';
import type { ToolError } from '@magicians/command-line/tool';
import { NoMatchError, SelectorError } from '../binder/selector.ts';
import { NotFoundError } from '../edit/edit-pieces.ts';
import { StepScriptOutputError } from '../compile/step-state.ts';
import { NoLastFormatError } from '../compile/no-last-format.ts';
import { FileTypeError } from '../compile/file-type.ts';
import { DifferentFencesError } from '../markdown/language-fences.ts';
import { AlreadyDifferentError, AlreadyThereError } from '../project/already-there.ts';
import { LeavingLinkError } from '../project/leaving-link.ts';
import { ProjectBusyError } from '../project/project-busy.ts';
import { ProjectNotFoundError } from '../project/project-path.ts';
import { LeftoverWritesError } from '../project/sitting-files.ts';

/** Each error of scriv-tools' own, with its exit code and the arguments it is about. */
export const toolErrors: readonly ToolError[] = [
  { type: NoMatchError, exit: EXIT.notFound, about: ['selector'] },
  { type: SelectorError, exit: EXIT.usage, about: ['selector'] },
  { type: ProjectNotFoundError, exit: EXIT.notFound },
  { type: NoLastFormatError, exit: EXIT.notFound, about: ['format'] },
  { type: NotFoundError, exit: EXIT.notFound },
  { type: AlreadyThereError, exit: EXIT.alreadyThere },
  { type: AlreadyDifferentError, exit: EXIT.alreadyThere },
  { type: StepScriptOutputError, exit: EXIT.failed },
  { type: FileTypeError, exit: EXIT.usage, about: ['file-type'] },
  { type: DifferentFencesError, exit: EXIT.usage, about: ['prefix', 'suffix'] },
  { type: LeavingLinkError, exit: EXIT.failed },
  { type: ProjectBusyError, exit: EXIT.failed },
  { type: LeftoverWritesError, exit: EXIT.failed, about: ['remove-leftovers'] },
];

#!/usr/bin/env node
/** The command line, run: `cli/` defines its commands. Only this bin sets the exit code. */
import { runCli } from './cli/main.ts';

process.exitCode = await runCli(process.argv.slice(2));

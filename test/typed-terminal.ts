/** A terminal whose person types the answers that a test gives, for the commands that ask. */
import { PassThrough } from 'node:stream';

/** Whether stdin and stderr are a terminal, before a test makes them one. */
const TTY = { stdin: process.stdin.isTTY, stderr: process.stderr.isTTY };

/** How the process gives its stdin, which `terminalBack` puts back. */
const STDIN = Object.getOwnPropertyDescriptor(process, 'stdin')!;

/** Puts back the terminal that the process had. A test file calls it after each test. */
export function terminalBack(): void {
  Object.defineProperty(process, 'stdin', STDIN);
  process.stdin.isTTY = TTY.stdin;
  process.stderr.isTTY = TTY.stderr;
}

/** Makes stdin a stream of what a person types, at a terminal or at none. */
export function typed(tty: boolean): PassThrough {
  const stdin = new PassThrough();
  Object.defineProperty(process, 'stdin', { value: stdin, configurable: true });
  process.stdin.isTTY = tty;
  process.stderr.isTTY = tty;
  return stdin;
}

/** A terminal whose person makes a change while the first question waits, then types these lines. */
export function whileAsked(change: () => Promise<unknown>, ...lines: string[]): void {
  const stdin = typed(true);
  stdin.once('resume', () => {
    void change().then(() => stdin.end(lines.map((line) => `${line}\n`).join('')));
  });
}

/** A terminal whose person typed these lines ahead, then Ctrl+D, or that is none. */
export function atTerminal(tty: boolean, ...lines: string[]): void {
  typed(tty).end(lines.map((line) => `${line}\n`).join(''));
}

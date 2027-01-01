import { describe, expect, it } from 'vite-plus/test';
import { newUnread } from '../xml/xml-codec.ts';
import { NO_WAY_PAST, refuseUnknown, stopOnUnknown, UnsupportedError } from './unsupported.ts';

/** What reading found, with this many things it does not know. */
function unread(count: number) {
  const found = newUnread();
  for (let at = 1; at <= count; at += 1) {
    found.unknown.add(`a missing E${at} element`);
  }
  return found;
}

describe('a refusal to write a file read with what the library does not know', () => {
  it('names up to five things the file holds', () => {
    expect(() => refuseUnknown('the project file', unread(0))).not.toThrow();
    const five = [1, 2, 3, 4, 5].map((at) => `a missing E${at} element`).join(', ');
    expect(() => refuseUnknown('the project file', unread(5))).toThrow(
      new UnsupportedError(`a write of the project file, which holds ${five}`, NO_WAY_PAST),
    );
  });

  it('counts the rest, as a damaged file holds too many to read', () => {
    const five = [1, 2, 3, 4, 5].map((at) => `a missing E${at} element`).join(', ');
    expect(() => refuseUnknown('the project file', unread(6))).toThrow(
      new UnsupportedError(
        `a write of the project file, which holds ${five} and 1 more`,
        NO_WAY_PAST,
      ),
    );
    expect(() => refuseUnknown('the project file', unread(140))).toThrow(
      new UnsupportedError(
        `a write of the project file, which holds ${five} and 135 more`,
        NO_WAY_PAST,
      ),
    );
  });
});

describe("a stop's message", () => {
  it('ends with the change that gets past the stop, or says that no change does', () => {
    const unknown = { ...newUnread(), unknown: new Set(['a Pages element']) };
    expect(() => stopOnUnknown('compile format "Web"', unknown)).toThrow(
      'Unsupported: compile format "Web" with a Pages element. No change to the project or its settings gets past this stop',
    );
    const stop = new UnsupportedError('nested tables', 'Take the inner table out of its cell');
    stop.placeIn('in "Notes"');
    expect(stop.message).toBe(
      'Unsupported: nested tables in "Notes". Take the inner table out of its cell',
    );
  });
});

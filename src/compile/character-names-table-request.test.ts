/**
 * The worker's table that asks for the file of names, with the file's URL and the browser's
 * request stood in for. Whether a build fills in the URL is the build's to show.
 */
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { characterNamesTable as askedTable } from './character-names-table-request.ts';
import { characterNamesTable } from './character-names-table.ts';
import { frontCodedNames } from './front-coded-names.ts';

vi.mock('virtual:scriv-tools/character-names-url', () => ({ default: '/assets/names.txt' }));

afterEach(() => vi.unstubAllGlobals());

/** A browser's synchronous request, answered with `status` and `text`. */
function requestsAnswering(status: number, text: string) {
  const asked: { method: string; url: string; async: boolean }[] = [];
  vi.stubGlobal(
    'XMLHttpRequest',
    class {
      status = 0;
      responseText = '';
      open(method: string, url: string, async: boolean) {
        asked.push({ method, url, async });
      }
      send() {
        this.status = status;
        this.responseText = text;
      }
    },
  );
  return asked;
}

describe('the table that asks for the file of names', () => {
  it("asks for the file by its URL, at once, and reads the names as Node's table holds them", () => {
    const asked = requestsAnswering(200, frontCodedNames(characterNamesTable()));
    expect(askedTable()).toEqual(characterNamesTable());
    expect(asked).toEqual([{ method: 'GET', url: '/assets/names.txt', async: false }]);
  });

  it('stops with why when the file does not load', () => {
    requestsAnswering(404, '');
    expect(askedTable).toThrow("Unicode's character names did not load: 404.");
  });
});

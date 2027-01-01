import { describe, expect, it, vi } from 'vite-plus/test';
import { fixtureProject } from '../../test/fixture.ts';
import { compileProject } from '../../test/compile-project.ts';

/** Compiles a page of `text`, and counts each time the compile tells of a read of the clock. */
async function clockReads(text: string) {
  const onClockRead = vi.fn<() => void>();
  const project = await fixtureProject({ items: [{ id: 'P', title: 'Page', text }] });
  const output = await compileProject(project, { now: new Date(2026, 9, 31, 12, 5), onClockRead });
  return { output, reads: onClockRead.mock.calls.length };
}

describe('a compile that reads the clock', () => {
  it.each(['<$date:HH:mm>', '<$longdate>', '<$year>'])(
    'tells of the read for %s',
    async (placeholder) => {
      expect((await clockReads(`at ${placeholder}`)).reads).toBeGreaterThan(0);
    },
  );

  it('writes the time it was given', async () => {
    expect((await clockReads('at <$date:HH:mm>')).output).toContain('at 12:05');
  });

  it.each(['plain words', '<$doccount> pages', '\\\\<$longdate>'])(
    'tells of no read for %s',
    async (text) => {
      expect((await clockReads(text)).reads).toBe(0);
    },
  );
});

/** The text of a page whose compile runs on 2 January 2026 at 15:04:05. */
async function written(text: string, language?: string): Promise<string> {
  const project = await fixtureProject({ items: [{ id: 'P', title: 'Page', text }] });
  return await compileProject(project, { now: new Date(2026, 0, 2, 15, 4, 5), language });
}

describe('the dates and times of a compile', () => {
  it('writes the date and each size of the time', async () => {
    const text = await written('<$date>|<$time>|<$shorttime>|<$mediumtime>|');
    expect(text).toContain('1/2/26|3:04\u202FPM|3:04\u202FPM|3:04:05\u202FPM|');
    expect(await written('<$longtime>|<$fulltime>|')).toMatch(
      /3:04:05\u202FPM \S+\|3:04:05\u202FPM \S.*\|/,
    );
  });

  it('writes them in the language that the compile is given', async () => {
    const text = '<$longdate>|<$weekday>|<$month>|<$date:EEEE d MMMM>|<$shorttime>';
    expect(await written(text, 'fr-FR')).toContain(
      '2 janvier 2026|vendredi|janvier|vendredi 2 janvier|15:04',
    );
  });

  it('writes the dates of a document in the language too', async () => {
    expect(await written('<$longCreatedDate>', 'de-DE')).toContain('31. Oktober 2026');
  });
});

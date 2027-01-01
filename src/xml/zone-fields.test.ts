import { describe, expect, it, vi } from 'vite-plus/test';
import { formatDate } from './date-patterns.ts';

// `Intl` calls each time zone by another name here, as another version of Node can.
vi.mock(import('./date-fields.ts'), async (real) => {
  const fields = await real();
  return {
    ...fields,
    datePart: (given, options, type) =>
      type === 'timeZoneName' ? 'Other' : fields.datePart(given, options, type),
  };
});

/** The long name of the time zone of Istanbul on a day, in the Portuguese of France. */
const nameOn = (day: string) =>
  formatDate({ at: new Date(day), timeZone: 'Europe/Istanbul' }, 'zzzz', 'pt-FR');

describe('a name of a time zone that macOS has and Intl does not', () => {
  it('goes by the zone and its offset, whatever name Intl has', () => {
    expect(nameOn('2026-01-15')).toBe('Hora Padrão da Turquia');
  });

  it('is that of Intl on a day when the zone had another offset', () => {
    expect(nameOn('2010-01-15')).toBe('Other');
  });
});

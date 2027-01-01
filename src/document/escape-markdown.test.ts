import { expect, it } from 'vite-plus/test';
import { writtenTitle } from './escape-markdown.ts';

it('escapes a title but not the placeholders in it', () => {
  expect(writtenTitle('R & a_b <$custom:x_y>', 'all')).toBe(String.raw`R &amp; a\_b <$custom:x_y>`);
  expect(writtenTitle('R & a_b <$custom:x_y>', 'emphasis')).toBe(
    String.raw`R & a\_b <$custom:x_y>`,
  );
  expect(writtenTitle('R & a_b')).toBe('R & a_b');
});

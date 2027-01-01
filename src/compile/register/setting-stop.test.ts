import { describe, expect, it } from 'vite-plus/test';
import { UnsupportedError } from '../../project/unsupported.ts';
import { settingLabel, stopOnSetting } from './setting-stop.ts';

describe('a stop on a setting', () => {
  it('names the setting and its pane before a stop that a part of the compile threw', () => {
    const stop = stopOnSetting('placeholders-numbers/l', new UnsupportedError('past z', 'Stop'));
    expect(stop).toEqual(
      new UnsupportedError(`${settingLabel('placeholders-numbers/l')}: past z`, 'Stop'),
    );
  });

  it('keeps any other error as it is', () => {
    const error = new Error('A read failed.');
    expect(stopOnSetting('placeholders-numbers/l', error)).toBe(error);
  });
});

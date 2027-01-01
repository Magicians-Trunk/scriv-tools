import { describe, expect, it } from 'vite-plus/test';
import type { XmlNode } from '../../xml/xml-codec.ts';
import type { ElementShape } from '../../xml/xml-shape.ts';
import { stopOnUnreadSettings } from './unread-settings.ts';

/** The schema of a made-up format: a Statistics element that reads nothing. */
const SHAPE: ElementShape = {
  name: 'CompileFormat',
  attributes: [],
  children: [{ name: 'Statistics', attributes: [], children: [] }],
};

/** A made-up format whose Statistics element holds `held`. */
const holding = (...held: XmlNode[]): XmlNode => ({
  name: 'CompileFormat',
  attributes: [],
  content: [{ name: 'Statistics', attributes: [], content: held }],
});

describe('the settings that a schema keeps and does not read', () => {
  it('stops on one that the register does not hold, whatever it holds', () => {
    const file = holding({ name: 'Mystery', attributes: [] });
    expect(() => stopOnUnreadSettings('the format', file, SHAPE)).toThrow(
      'Unsupported: the format with a Mystery element in Statistics. No change to the project or its settings gets past this stop',
    );
  });
});

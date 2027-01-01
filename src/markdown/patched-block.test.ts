import { describe, expect, it } from 'vite-plus/test';
import { patched } from './patched-block.ts';

describe('patched', () => {
  it.each([
    ['* a *b* c', '- a _d_ c', '* a *d* c'],
    ['* a *b* c', '- a _b_ d c', '* a *b* d c'],
    ['* a b c', '- a c', '* a c'],
    ['* a b', '- a', '* a'],
    ['* a *[b](c)*', '- a [*b*](c)\n- d', '* a *[b](c)*\n- d'],
    ['* a *[b](c)*\n* d', '- a [*b*](c)', '* a *[b](c)*'],
    ['* a b', '- a b c\n- d', '* a b c\n- d'],
    ['* a\n* *[b](c)*', '- a\n- d\n- [*b*](c)', '* a\n- d\n* *[b](c)*'],
    ['* a\n* d\n* *[b](c)*', '- a\n- [*b*](c)', '* a\n* *[b](c)*'],
    ['* *[b](c)*\n\n* a', '- d\n\n- [*b*](c)\n\n- a', '- d\n\n* *[b](c)*\n\n* a'],
    ['* d\n* *[b](c)*', '- [*b*](c)', '* *[b](c)*'],
    ['1. a *b*.\n2. c', '1. a _b_. d e.\n2. c', '1. a *b*. d e.\n2. c'],
    ['1. a *b*. d e.\n2. c', '1. a _b_.\n2. c', '1. a *b*.\n2. c'],
    ['a *b*\nc', 'a _b_ d\nc', 'a *b* d\nc'],
    ['one', '…', '…'],
    ['one', 'one two', 'one two'],
  ])('writes %j with the words of %j in it', (compiled, file, text) => {
    expect(patched(compiled, file)).toEqual({ compiled: text, written: text });
  });
});

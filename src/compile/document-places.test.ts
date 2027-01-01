import { describe, expect, it } from 'vite-plus/test';
import { fixtureProject } from '../../test/fixture.ts';
import { newBinderItem } from '../binder/binder-item.ts';
import { readModel } from '../project/model.ts';
import { withDocuments } from './document-places.ts';

describe('withDocuments', () => {
  it('throws for a new document beside an item the binder does not hold, and never drops it', async () => {
    const model = await readModel(
      await fixtureProject({ items: [{ id: 'A', title: 'Alpha', text: 'Text' }] }),
    );
    const item = newBinderItem('Text', 'New');
    const placed = { place: { after: 'GONE' }, item, collections: [] };
    expect(() => withDocuments(model, [placed], new Map())).toThrow(
      'The binder holds no item GONE to place a new document by.',
    );
  });
});

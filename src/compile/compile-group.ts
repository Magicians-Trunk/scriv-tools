import { z } from 'zod';

/**
 * The schema of the compile group: the part of the project a compile takes, as the Compile menu at
 * the top of the Contents tab picks it. It is one of these:
 *
 * - `draft` - the Draft folder, which a compile takes when it names no other group.
 * - `container` - a container in the Draft folder, by its binder ID: a folder, or a document with
 *   others in it.
 * - `collection` - a collection, by its ID: a list of chosen items, or the search results.
 * - `selection` - the current selection: the items, by their binder IDs.
 */
export const compileGroupSchema = z.discriminatedUnion('kind', [
  z.object({
    /** Always `draft`. */
    kind: z.literal('draft'),
  }),
  z.object({
    /** Always `container`. */
    kind: z.literal('container'),
    /** The container's binder ID. */
    id: z.string(),
  }),
  z.object({
    /** Always `collection`. */
    kind: z.literal('collection'),
    /** The collection's ID. */
    id: z.string(),
  }),
  z.object({
    /** Always `selection`. */
    kind: z.literal('selection'),
    /** The binder IDs of the items. */
    ids: z.array(z.string()),
  }),
]);

/** The compile group: the part of the project a compile takes. See `compileGroupSchema`. */
export type CompileGroup = z.infer<typeof compileGroupSchema>;

/** The compile group a compile takes when it names none. */
export const DRAFT_GROUP: CompileGroup = { kind: 'draft' };
